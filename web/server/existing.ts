import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Session } from "@supabase/supabase-js";
import { z } from "zod";
import type { DB } from "./db.ts";
import { digest, selectedSession } from "./session.ts";

const backend = () => process.env.PORTAL_CASE_BACKEND;
export function usesExistingCases() {
  return Boolean(backend());
}
function key() {
  const value = process.env.PORTAL_CASE_SESSION_KEY;
  if (!value || !/^[a-f0-9]{64}$/.test(value))
    throw new Error("PORTAL_CASE_SESSION_KEY fehlt.");
  return Buffer.from(value, "hex");
}
export function protectCaseSession(session: Session, tokenHash: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  cipher.setAAD(Buffer.from(tokenHash, "hex"));
  const value = {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    expires_in: session.expires_in,
    token_type: session.token_type,
  };
  const enc = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), enc]).toString("base64url");
}

const caseId = "3PA-\\d{4}-\\d{3,6}";
const casePath = new RegExp("^/cases/" + caseId + "(?:/audit)?$");
const writePath = new RegExp(
  "^/cases/" +
    caseId +
    "/(?:claim|pilot/ack|scope/confirm-customer|tasks/[A-Za-z0-9-]+/(?:draft|submit))$",
);
const fallbackPath = "/nis2/?arbeitsplatz=1";

export function existingCaseRoutes(
  app: FastifyInstance,
  db: DB,
  secure: boolean,
) {
  if (!usesExistingCases()) return;
  key();
  const origin = new URL(
    process.env.PORTAL_ORIGIN || "https://dev.x-portal.eu",
  );
  const authHost = new URL(process.env.PORTAL_AUTH_URL!).hostname.split(".")[0];
  const cookiePrefix = "sb-" + authHost + "-auth-token";

  async function sessionCookies(req: FastifyRequest) {
    const hash = digest(selectedSession(req));
    const [row] = await db.rows<{ case_session: string }>(
      `SELECT s.case_session FROM portal_sessions s
       WHERE s.token=$1 AND s.expires>now() AND s.case_session IS NOT NULL
       AND ($2::text IS NULL OR $2=s.user_id)`,
      [hash, req.headers["x-portal-actor"] || null],
    );
    if (!row) return null;
    const data = Buffer.from(row.case_session, "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key(),
      data.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(hash, "hex"));
    decipher.setAuthTag(data.subarray(12, 28));
    const session = Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]);
    if (JSON.parse(session.toString()).expires_at * 1000 <= Date.now() + 30000)
      return null;
    const value = "base64-" + session.toString("base64url");
    const chunks = value.match(/.{1,3180}/g)!;
    return chunks.map(
      (part, i) =>
        [
          chunks.length === 1 ? cookiePrefix : cookiePrefix + "." + i,
          part,
        ] as const,
    );
  }

  app.post("/api/assessment/workspace", async (req, reply) => {
    const { id } = z
      .object({
        id: z
          .string()
          .regex(new RegExp("^" + caseId + "$"))
          .optional(),
      })
      .parse(req.body);
    const cookies = await sessionCookies(req);
    if (!cookies)
      return reply
        .code(401)
        .send({ error: "Bitte erneut mit Ihrem XPORTAL-Konto anmelden." });
    for (const [name] of Object.entries(req.cookies)) {
      if (name === cookiePrefix || name.startsWith(cookiePrefix + "."))
        reply.clearCookie(name, { path: "/" });
    }
    for (const [name, value] of cookies)
      reply.setCookie(name, value, {
        path: "/",
        sameSite: "lax",
        httpOnly: true,
        secure,
        maxAge: 3600,
      });
    return { url: fallbackPath + (id ? "&fall=" + encodeURIComponent(id) : "") + "#overview" };
  });

  app.route({
    method: ["GET", "POST"],
    url: "/api/assessment/*",
    async handler(req, reply) {
      const params = req.params as { "*": string };
      const route = "/" + params["*"];
      const list = ["/memberships", "/cases", "/intake-queue"];
      const accepted =
        req.method === "GET"
          ? list.includes(route) || casePath.test(route)
          : route === "/cases" || writePath.test(route);
      if (!accepted)
        return reply.code(404).send({ error: "Unbekannte Aktion." });
      const cookies = await sessionCookies(req);
      if (!cookies)
        return reply
          .code(401)
          .send({ error: "Bitte erneut mit Ihrem XPORTAL-Konto anmelden." });
      const upstream = new URL("/api/nis2/agent", backend());
      upstream.searchParams.set("agent", "1");
      upstream.searchParams.set("path", route);
      const query = req.query as Record<string, string>;
      for (const key of ["tenant_id", "role"])
        if (typeof query[key] === "string")
          upstream.searchParams.set(key, query[key]);
      const response = await fetch(upstream, {
        method: req.method,
        headers: {
          "X-Forwarded-Host": origin.hostname,
          "X-Forwarded-Proto": origin.protocol.slice(0, -1),
          Origin: origin.origin,
          "Content-Type": "application/json",
          Cookie: cookies.map((pair) => pair.join("=")).join("; "),
        },
        body:
          req.method === "POST" ? JSON.stringify(req.body ?? {}) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      }).catch(() => null);
      if (!response)
        return reply
          .code(503)
          .send({ error: "Die Fallbearbeitung ist gerade nicht erreichbar." });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body)
        return reply
          .code(response.ok ? 502 : response.status)
          .send({
            error:
              body?.detail || "Die Anfrage konnte nicht verarbeitet werden.",
          });
      return body;
    },
  });
}
