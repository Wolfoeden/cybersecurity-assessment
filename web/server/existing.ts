import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Session } from "@supabase/supabase-js";
import { z } from "zod";
import type { DB } from "./db.ts";
import { sessionHash } from "./session.ts";
import { assessorRoutes, type CaseApi } from "./assessor.ts";
import { feeRoutes } from "./fee.ts";
import { thirdPartyRoutes } from "./third-party.ts";
import { problem } from "./wallet.ts";
import { projectRoutes } from "./projects.ts";
import { combineAudit } from "./audit.ts";

const backend = () => process.env.PORTAL_CASE_BACKEND;
export function xportalCookieName() {
  const url = process.env.PORTAL_AUTH_URL;
  return url
    ? "sb-" + new URL(url).hostname.split(".")[0] + "-auth-token"
    : undefined;
}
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
// Sign-out of a portal tab must not also sign out a later, unrelated
// project login in the shared provider cookie.
export function sameLogin(data: string | null, hash: string, value: string) {
  if (!data || !value.startsWith('base64-')) return false
  try {
    const stored = JSON.parse(readSession(data, hash).toString())
    const current = JSON.parse(Buffer.from(value.slice(7), 'base64url').toString())
    return !!stored.access_token && stored.access_token === current.access_token
  } catch { return false }
}

function readSession(encrypted: string, hash: string) {
  const data = Buffer.from(encrypted, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0,12));
  decipher.setAAD(Buffer.from(hash, "hex"));
  decipher.setAuthTag(data.subarray(12,28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

const casePath = new RegExp(
  "^/cases/" + caseId + "(?:/audit|/junior-directory|/evidence/E-[0-9A-F]{7}/download)?$",
);
const writePath = new RegExp(
  "^/cases/" +
    caseId +
    "/(?:questionnaire/(?:options|prepare)|question-requests|question-approval/K-\\d{2}-Q\\d{1,2}/(?:approve|revoke)|ai-sources/K-\\d{2}/(?:release|preview|generate|draft)|reviews|assistant/K-\\d{2}|gate-preview|claim|process/(?:add-junior|assign-team|reassign-team|start-assessment|send-draft|submit-senior)|pilot/ack|evidence|scope/(?:confirm-customer|customer-input|request-change)|process/(?:name-participants|fact-feedback|customer-decision)|work-items/[A-Za-z0-9-]+/(?:submit|acknowledge|verify)|tasks/[A-Za-z0-9-]+/(?:draft|submit))$",
);
// Allow the 90 s model request and subsequent verification to finish before
// the 120 s reverse-proxy deadline. Ordinary questionnaire drafts stay short.
function caseTimeout(route: string) {
  if (/\/ai-sources\/K-\d{2}\/(?:generate|draft)$/.test(route)) return 110_000;
  return route.endsWith("/evidence") ? 65_000 : 15_000;
}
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
  const configuredCookie = xportalCookieName();
  if (!configuredCookie) throw new Error("PORTAL_AUTH_URL fehlt.");
  const cookiePrefix: string = configuredCookie;

  async function sessionCookies(req: FastifyRequest) {
    const hash = await sessionHash(db, req, secure);
    const [row] = await db.rows<{ case_session: string }>(
      `SELECT s.case_session FROM portal_sessions s
       WHERE s.token=$1 AND s.expires>now() AND s.case_session IS NOT NULL
       AND ($2::text IS NULL OR $2=s.user_id)`,
      [hash, req.headers["x-portal-actor"] || null],
    );
    if (!row) return null;
    const session = readSession(row.case_session, hash);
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

  projectRoutes(app, sessionCookies, origin);

  function send(
    route: string,
    req: FastifyRequest,
    cookies: readonly (readonly [string, string])[],
    method = req.method,
    payload?: Record<string, unknown>,
    orderHeaders?: Record<string,string>,
  ) {
    const upstream = new URL("/api/nis2/agent", backend());
    upstream.searchParams.set("agent", "1");
    upstream.searchParams.set("path", route);
    const query = req.query as Record<string, string>;
    for (const key of ["tenant_id", "role"])
      if (typeof query[key] === "string")
        upstream.searchParams.set(key, query[key]);
    return fetch(upstream, {
      method,
      headers: {
        ...orderHeaders,
        "X-Forwarded-Host": origin.hostname,
        "X-Forwarded-Proto": origin.protocol.slice(0, -1),
        Origin: origin.origin,
        "Content-Type": payload
          ? "application/json"
          : (req.headers["content-type"] ?? "application/json"),
        Cookie: cookies.map((pair) => pair.join("=")).join("; "),
      },
      body:
        method !== "POST"
          ? undefined
          : payload
            ? JSON.stringify(payload)
            : Buffer.isBuffer(req.body)
              ? new Uint8Array(req.body)
              : JSON.stringify(req.body ?? {}),
      redirect: "error",
      signal: AbortSignal.timeout(caseTimeout(route)),
    }).catch(() => null);
  }
  app.addContentTypeParser(
    /^multipart\/form-data(?:\s*;|$)/i,
    { parseAs: "buffer", bodyLimit: 10 * 1024 * 1024 + 64 * 1024 },
    (_req, body, done) => done(null, body),
  );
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
    const response = await send("/staff-memberships", req, cookies, "GET");
    const memberships: { role: string; tenant_id: string }[] = response?.ok
      ? await response.json()
      : [];
    const query = req.query as { role?: string; tenant_id?: string };
    const allowed = memberships.filter(
      (m) => !query.tenant_id || m.tenant_id === query.tenant_id,
    );
    const staff = allowed.some((m) =>
      ["admin", "senior_assessor", "consultant"].includes(m.role),
    );
    if (!staff || query.role === "customer")
      return reply
        .code(403)
        .send({ error: "Der Prüfarbeitsplatz ist dem Prüfteam vorbehalten." });
    if (id) {
      const selected = await send("/cases/" + id, req, cookies, "GET");
      if (!selected?.ok)
        return reply
          .code(404)
          .send({ error: "Dieser Prüffall steht Ihnen nicht zur Verfügung." });
      const data = (await selected.json()) as {
        viewer?: { case_role?: string };
      };
      if (!["senior", "junior", "team"].includes(data.viewer?.case_role ?? ""))
        return reply.code(403).send({
          error: "Dieser Auftrag ist für Sie im Kundenbereich verfügbar.",
        });
    }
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
    return {
      url:
        fallbackPath +
        (id ? "&fall=" + encodeURIComponent(id) : "") +
        "#overview",
    };
  });

  // Assessor steps and the customer's fee call the case API with the user's own session.
  const cases: CaseApi = async (req, route, body, orderHeaders) => {
    const cookies = await sessionCookies(req);
    if (!cookies)
      throw problem("Bitte erneut mit Ihrem XPORTAL-Konto anmelden.", 401);
    const response = await send(
      route,
      req,
      cookies,
      body ? "POST" : "GET",
      body,
      orderHeaders,
    );
    if (!response)
      throw problem("Die Fallbearbeitung ist gerade nicht erreichbar.", 503);
    const data = await response.json().catch(() => null);
    if (!response.ok || !data)
      throw problem(
        data?.detail || "Die Anfrage konnte nicht verarbeitet werden.",
        response.ok ? 502 : response.status,
      );
    return data;
  };
  assessorRoutes(app, db, cases);
  feeRoutes(app, db, cases);
  thirdPartyRoutes(app, cases, sessionCookies);

  app.route({
    method: ["GET", "POST"],
    url: "/api/assessment/*",
    bodyLimit: 10 * 1024 * 1024 + 64 * 1024,
    async handler(req, reply) {
      const params = req.params as { "*": string };
      const route = "/" + params["*"];
      const list = [
        "/memberships",
        "/staff-memberships",
        "/cases",
        "/intake-queue",
        "/tenant/team-options",
      ];
      const accepted =
        req.method === "GET"
          ? list.includes(route) || casePath.test(route)
          : writePath.test(route);
      if (!accepted)
        return reply.code(404).send({ error: "Unbekannte Aktion." });
      if (Buffer.isBuffer(req.body) && !route.endsWith("/evidence"))
        return reply.code(415).send({
          error: "Nur im Bereich Nachweise können Dateien angefügt werden.",
        });
      const cookies = await sessionCookies(req);
      if (!cookies)
        return reply
          .code(401)
          .send({ error: "Bitte erneut mit Ihrem XPORTAL-Konto anmelden." });
      const response = await send(route, req, cookies);
      if (!response)
        return reply
          .code(503)
          .send({ error: "Die Fallbearbeitung ist gerade nicht erreichbar." });
      if (response.ok && route.endsWith("/download")) {
        return reply.type("application/octet-stream").header("Cache-Control", "no-store")
          .header("Content-Disposition", response.headers.get("content-disposition") || "attachment")
          .send(Buffer.from(await response.arrayBuffer()));
      }
      const body = await response.json().catch(() => null);
      if (!response.ok || !body)
        return reply.code(response.ok ? 502 : response.status).send({
          error: body?.detail || "Die Anfrage konnte nicht verarbeitet werden.",
        });
      if (route.endsWith("/audit")) {
        reply.header("Cache-Control", "private, no-store");
        return combineAudit(db,route.split("/")[2],req.query as {tenant_id?:unknown;role?:unknown},body);
      }
      return body;
    },
  });
}
