import {
  existingCaseRoutes,
  sameLogin,
  usesExistingCases,
  xportalCookieName,
} from "./existing.ts";
import { entryRoutes } from "./entry.ts";
import {
  beginSession,
  pinSession,
  sessionHash,
  migrateTabs,
} from "./session.ts";
import { randomUUID } from "node:crypto";
import { profile } from "../shared/model.ts";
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
import { reportLanguage } from "./report-locale.ts";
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
  const app = Fastify({ bodyLimit: 80000, http: { maxHeaderSize: 32768 } });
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
    reply.code(code).send({
      error:
        code >= 500
          ? "Anfrage fehlgeschlagen."
          : code === 400
            ? "Bitte prüfen Sie Ihre Eingaben."
            : e.message,
    });
  });
  app.addHook("onRequest", async (req, reply) => {
    if (req.url === "/" || req.url.startsWith("/?") || req.url.startsWith("/api/"))
      await migrateTabs(db, req, reply, secure);
  });
  entryRoutes(app, db, secure);
  existingCaseRoutes(app, db, secure);
  async function actor(req: FastifyRequest, hash?: string) {
    const [user] = await db.rows<Actor>(
      `SELECT u.id,u.tenant,u.role,u.name,(s.case_session IS NOT NULL) AS "existingCases" FROM portal_sessions s JOIN portal_users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()`,
      [hash ?? await sessionHash(db, req, secure)],
    );
    if (!user || (usesExistingCases() && !user.existingCases))
      stop(401, "Bitte erneut anmelden.");
    if (
      req.headers["x-portal-actor"] &&
      req.headers["x-portal-actor"] !== user.id
    )
      stop(
        409,
        "Das angemeldete Konto hat gewechselt. Bitte öffnen Sie den Fall mit dem ursprünglichen Konto erneut.",
      );
    return user;
  }
  async function load(req: FastifyRequest, role?: Actor["role"]) {
    const user = await actor(req);
    if (role && role !== user.role) stop(403, "Für Ihre Rolle gesperrt.");
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const [c] = await db.rows<CaseView>(
      `SELECT c.id,c.name,c.status,c.revision,c.scope_confirmed AS "scopeConfirmed",c.profile,c.answers,c.reviews,u.name AS senior,c.reference,c.chain,c.digest,c.released,(SELECT hash FROM portal_payment p WHERE p.case_id=c.id AND p.signed IS NOT NULL) AS "paymentHash" FROM portal_cases c JOIN portal_users u ON u.id=c.senior WHERE c.id=$1 AND c.tenant=$2 AND (c.customer=$3 OR c.senior=$3)`,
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
      if (usesExistingCases())
        stop(403, "Bitte mit Ihrem XPORTAL-Konto anmelden.");
      const { email, password } = z
        .object({ email: z.email().max(200), password: z.string().max(250) })
        .parse(req.body);
      const [u] = await db.rows<{ id: string; secret: string }>(
        "SELECT id,secret FROM portal_users WHERE email=$1",
        [email.toLowerCase().trim()],
      );
      if (!(await matches(password, u?.secret || dummy)) || !u)
        stop(401, "E-Mail oder Passwort ist falsch.");
      await beginSession(db, reply, u.id, req.headers["x-portal-tab"], secure);
      return { ok: true };
    },
  );
  app.post("/api/logout", async (req, reply) => {
    const hash = await sessionHash(db, req, secure);
    const [closed] = await db.rows<{case_session: string | null}>(
      "DELETE FROM portal_sessions WHERE token=$1 RETURNING case_session", [hash]);
    if (req.cookies.session && hash === sha(req.cookies.session)) {
      reply.clearCookie("session", { path: "/" });
      const cookie = xportalCookieName();
      const current = cookie && (req.cookies[cookie] || Array.from({length:16},(_,i)=>req.cookies[cookie+"."+i]).join(""));
      if (cookie && current && sameLogin(closed?.case_session, hash, current))
        for (const name of Object.keys(req.cookies)) {
          if (name === cookie || name.startsWith(cookie + "."))
            reply.clearCookie(name, { path: "/" });
        }
    }
    return { ok: true };
  });
  app.get("/api/me", async (req, reply) => {
    const hash = await sessionHash(db, req, secure);
    const u = await actor(req, hash);
    await pinSession(db, reply, hash, secure);
    return {
      id: u.id,
      name: u.name,
      role: u.role,
      existingCases: u.existingCases,
    };
  });
  app.get("/api/entry/details", async (req) => {
    const u = await actor(req);
    const [row] = await db.rows<{ details: string }>(
      "SELECT details FROM portal_entry_details WHERE user_id=$1",
      [u.id],
    );
    return { details: row?.details || "" };
  });
  app.put("/api/entry/details", async (req) => {
    const u = await actor(req);
    const { details } = z
      .object({ details: z.string().trim().min(2).max(2000) })
      .parse(req.body);
    await db.rows(
      "INSERT INTO portal_entry_details VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET details=EXCLUDED.details",
      [u.id, details],
    );
    return { details };
  });
  app.post("/api/invitations", async (req) => {
    const u = await actor(req);
    if (u.role !== "senior")
      stop(403, "Einladungen erstellt der zugeordnete Prüfer.");
    const { email, name } = z
      .object({
        email: z.email().max(254),
        name: z.string().trim().min(2).max(160),
      })
      .parse(req.body);
    const id = randomUUID();
    const rows = await db.rows<{ id: string }>(
      `WITH recipient AS (
      INSERT INTO portal_users(id,tenant,email,name,role,secret) VALUES($1,$2,$3,$3,'customer',$4)
      ON CONFLICT(email) DO UPDATE SET tenant=EXCLUDED.tenant WHERE portal_users.role='customer'
      AND (portal_users.tenant=EXCLUDED.tenant OR NOT EXISTS (SELECT 1 FROM portal_cases WHERE customer=portal_users.id))
      RETURNING id,tenant)
      INSERT INTO portal_cases(id,tenant,customer,senior,name,profile,reference)
      SELECT $5,tenant,id,$6,$7,$8,$9 FROM recipient RETURNING id`,
      [
        randomUUID(),
        u.tenant,
        email.toLowerCase(),
        await passwordHash(randomBytes(32).toString("hex")),
        id,
        u.id,
        name,
        JSON.stringify(profile),
        randomBytes(32).toString("hex"),
      ],
    );
    if (!rows.length)
      stop(
        409,
        "Für diese Adresse kann in Ihrem Mandanten kein Kundenauftrag angelegt werden.",
      );
    return { id };
  });
  app.post("/api/cases/:id/scope", async (req) => {
    const c = await load(req, "customer");
    if (c.status !== "draft")
      stop(409, "Der Auftrag wurde bereits eingereicht.");
    const { revision: rev } = z.object({ revision }).parse(req.body);
    if (!c.scopeConfirmed) await change(c, rev, "scope_confirmed=now()", []);
    return load(req);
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
    if (!c.scopeConfirmed && !Object.keys(c.answers).length)
      stop(409, "Bestätigen Sie zuerst den Prüfumfang.");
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
      pdf = await makeReport(c, v.reviews, released, reportLanguage(req));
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
