import Fastify, { type FastifyRequest } from "fastify";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import files from "@fastify/static";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { DB } from "./db.ts";
import { matches, passwordHash } from "./provision.ts";
import { confirmed } from "./chain.ts";
import { makeReport } from "./report.ts";
import { plan, witnessed } from "./payment.ts";
import {
  options,
  ratings,
  type CaseView,
  type Identity,
} from "../shared/model.ts";
const sha = (v: string | Buffer) =>
  createHash("sha256").update(v).digest("hex");
function stop(code: number, message: string): never {
  throw Object.assign(new Error(message), { statusCode: code });
}
const revision = z.number().int().nonnegative();
const answer = z.object({
  choice: z.enum(["", ...options]),
  note: z.string().max(2000),
  marked: z.boolean(),
  evidence: z
    .object({
      name: z.string().trim().min(1).max(128),
      text: z.string().trim().min(1).max(8000),
    })
    .nullable(),
});
const review = z.object({
  rating: z.enum(ratings as ["Erfüllt", "Teilweise erfüllt", "Offen"]),
  finding: z.string().trim().min(1).max(1500),
  recommendation: z.string().trim().min(1).max(1000),
});
type Actor = Identity & { tenant: string };
export async function appFor(db: DB, secure = false) {
  const app = Fastify({ bodyLimit: 80000 });
  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  const dummy = await passwordHash(randomBytes(24).toString("hex"));
  app.addHook("onRequest", async (req, reply) => {
    reply
      .header("X-Content-Type-Options", "nosniff")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Frame-Options", "DENY");
    if (req.url.startsWith("/api/"))
      reply.header("Cache-Control", "private, no-store");
    if (req.method !== "GET" && req.headers.origin) {
      let host;
      try {
        host = new URL(req.headers.origin).host;
      } catch {
        stop(403, "Ungültiger Ursprung.");
      }
      if (host !== req.headers.host) stop(403, "Ungültiger Ursprung.");
    }
  });
  app.setErrorHandler((err, req, reply) => {
    const e = err as Error & { statusCode?: number };
    const code = e instanceof z.ZodError ? 400 : e.statusCode || 500;
    if (code >= 500) req.log.error({ err: e });
    reply
      .code(code)
      .send({
        error:
          code >= 500
            ? "Anfrage fehlgeschlagen."
            : code === 400
              ? "Bitte prüfen Sie Ihre Eingaben."
              : e.message,
      });
  });
  async function actor(req: FastifyRequest) {
    const [user] = await db.rows<Actor>(
      "SELECT u.id,u.tenant,u.role,u.name FROM portal_sessions s JOIN portal_users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()",
      [sha(req.cookies.session || "")],
    );
    return user || stop(401, "Bitte anmelden.");
  }
  async function load(req: FastifyRequest, role?: Actor["role"]) {
    const user = await actor(req);
    if (role && role !== user.role) stop(403, "Für Ihre Rolle gesperrt.");
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const [c] = await db.rows<CaseView>(
      `SELECT c.id,c.name,c.status,c.revision,c.profile,c.answers,c.reviews,u.name AS senior,c.reference,c.chain,c.digest,c.released,(SELECT hash FROM portal_payment p WHERE p.case_id=c.id AND p.signed IS NOT NULL) AS "paymentHash" FROM portal_cases c JOIN portal_users u ON u.id=c.senior WHERE c.id=$1 AND c.tenant=$2 AND (c.customer=$3 OR c.senior=$3)`,
      [id, user.tenant, user.id],
    );
    if (!c) stop(404, "Fall nicht gefunden.");
    return c;
  }
  async function change(
    c: CaseView,
    rev: number,
    set: string,
    args: unknown[],
  ) {
    if (c.revision !== rev)
      stop(409, "Der Fall wurde zwischenzeitlich geändert. Bitte neu laden.");
    const rows = await db.rows(
      "UPDATE portal_cases SET " +
        set +
        ",revision=revision+1 WHERE id=$1 AND revision=$2 RETURNING id",
      [c.id, rev, ...args],
    );
    if (!rows.length)
      stop(409, "Der Fall wurde zwischenzeitlich geändert. Bitte neu laden.");
  }
  app.post(
    "/api/login",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const { email, password } = z
        .object({ email: z.email().max(200), password: z.string().max(250) })
        .parse(req.body);
      const [u] = await db.rows<{ id: string; secret: string }>(
        "SELECT id,secret FROM portal_users WHERE email=$1",
        [email.toLowerCase().trim()],
      );
      if (!(await matches(password, u?.secret || dummy)) || !u)
        stop(401, "E-Mail oder Passwort ist falsch.");
      const token = randomBytes(32).toString("hex");
      await db.rows(
        "INSERT INTO portal_sessions VALUES ($1,$2,now()+interval '8 hours')",
        [sha(token), u.id],
      );
      reply.setCookie("session", token, {
        httpOnly: true,
        sameSite: "strict",
        secure,
        path: "/",
        maxAge: 28800,
      });
      return { ok: true };
    },
  );
  app.post("/api/logout", async (req, reply) => {
    await db.rows("DELETE FROM portal_sessions WHERE token=$1", [
      sha(req.cookies.session || ""),
    ]);
    reply.clearCookie("session", { path: "/" });
    return { ok: true };
  });
  app.get("/api/me", async (req) => {
    const u = await actor(req);
    return { id: u.id, name: u.name, role: u.role };
  });
  app.get("/api/cases", async (req) => {
    const u = await actor(req);
    return db.rows(
      "SELECT id,name,status FROM portal_cases WHERE tenant=$1 AND (customer=$2 OR senior=$2) ORDER BY name,id",
      [u.tenant, u.id],
    );
  });
  app.get("/api/cases/:id", (req) => load(req));
  app.post("/api/cases/:id/payment/plan", async (req) => {
    const c = await load(req, "customer");
    try {
      return await plan(db, c);
    } catch (e) {
      stop(409, e instanceof Error ? e.message : "Auszahlung nicht verfügbar.");
    }
  });
  app.post("/api/cases/:id/payment/witness", async (req) => {
    const c = await load(req, "customer");
    const v = z
      .object({
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        witness: z
          .string()
          .regex(/^[0-9a-f]+$/)
          .max(8192),
      })
      .parse(req.body);
    try {
      return await witnessed(db, c, v.hash, v.witness);
    } catch {
      stop(409, "Signatur oder Auszahlungsentwurf stimmt nicht.");
    }
  });
  app.post("/api/cases/:id/payment/confirm", async (req) => {
    const c = await load(req, "customer"),
      v = z
        .object({ hash: z.string().regex(/^[0-9a-f]{64}$/) })
        .parse(req.body);
    if (c.chain.settlement === v.hash) return c;
    let chain;
    try {
      chain = await confirmed(c, "settlement", v.hash);
    } catch {
      stop(409, "Auszahlung noch nicht bestätigt.");
    }
    await change(c, c.revision, "chain=$3", [JSON.stringify(chain)]);
    return load(req);
  });
  app.put("/api/cases/:id/answer", async (req) => {
    const c = await load(req, "customer");
    const v = z.object({ revision, key: z.string(), answer }).parse(req.body);
    if (c.status !== "draft") stop(409, "Der Fragebogen ist eingereicht.");
    if (c.chain.customerKey && !c.chain.funding)
      stop(409, "Die Einzahlung ist noch offen.");
    if (!c.profile.questions.some((q) => q.id === v.key))
      stop(400, "Unbekannte Frage.");
    await change(c, v.revision, "answers=$3", [
      JSON.stringify({ ...c.answers, [v.key]: v.answer }),
    ]);
    return load(req);
  });
  app.post("/api/cases/:id/submit", async (req) => {
    const c = await load(req, "customer");
    const v = z.object({ revision }).parse(req.body);
    if (
      c.status !== "draft" ||
      c.profile.questions.some((q) => !c.answers[q.id]?.choice)
    )
      stop(409, "Bitte alle Fragen beantworten.");
    await change(c, v.revision, "status='submitted'", []);
    return load(req);
  });
  app.post("/api/cases/:id/release", async (req) => {
    const c = await load(req, "senior");
    const v = z
      .object({ revision, reviews: z.record(z.string(), review) })
      .parse(req.body);
    if (
      c.status !== "submitted" ||
      Object.keys(v.reviews).length !== c.profile.questions.length ||
      c.profile.questions.some((q) => !v.reviews[q.id])
    )
      stop(
        409,
        "Für jede eingereichte Antwort ist eine Bewertung erforderlich.",
      );
    const released = new Date().toISOString(),
      pdf = await makeReport(c, v.reviews, released);
    await change(
      c,
      v.revision,
      "status='released',reviews=$3,pdf=$4,digest=$5,released=$6",
      [JSON.stringify(v.reviews), pdf, sha(pdf), released],
    );
    return load(req);
  });
  app.get("/api/cases/:id/report.pdf", async (req, reply) => {
    const c = await load(req);
    if (c.status !== "released") stop(409, "Bericht noch nicht freigegeben.");
    const [r] = await db.rows<{ pdf: Uint8Array }>(
      "SELECT pdf FROM portal_cases WHERE id=$1",
      [c.id],
    );
    return reply
      .type("application/pdf")
      .header(
        "Content-Disposition",
        'attachment; filename="Preassessment-' + c.id + '-v1.pdf"',
      )
      .send(Buffer.from(r.pdf));
  });
  app.post("/api/cases/:id/chain", async (req) => {
    const c = await load(req, "senior");
    const v = z
      .object({
        stage: z.enum(["funding", "delivery", "settlement"]),
        hash: z.string().regex(/^[0-9a-f]{64}$/),
        revision,
      })
      .parse(req.body);
    if (v.stage !== "funding" && c.status !== "released")
      stop(409, "Bericht noch nicht freigegeben.");
    let chain;
    try {
      chain = await confirmed(c, v.stage, v.hash);
    } catch (e) {
      stop(
        422,
        e instanceof Error ? e.message : "Preprod-Beleg nicht bestätigt.",
      );
    }
    await change(c, v.revision, "chain=$3", [JSON.stringify(chain)]);
    return load(req);
  });
  await app.register(files, {
    root: fileURLToPath(new URL("../dist/", import.meta.url)),
  });
  return app;
}
