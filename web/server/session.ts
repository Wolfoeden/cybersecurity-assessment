import { createHash, randomBytes } from "node:crypto";
import type { FastifyRequest, FastifyReply } from "fastify";
import type { DB } from "./db.ts";
import type { Session } from "@supabase/supabase-js";
import { protectCaseSession } from "./existing.ts";

export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
const random = () => randomBytes(32).toString("hex");
const tokenPattern = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function tabId(value: unknown) {
  return typeof value === "string" && uuid.test(value) ? value : null;
}

function requestTab(req: FastifyRequest) {
  return tabId(req.headers["x-portal-tab"] ?? (req.query as { tab?: string })?.tab);
}

// A tab ID is a selector, never a credential. The browser also has to
// present a high-entropy HttpOnly cookie. Neither raw secret enters the DB.
function deviceName(secure: boolean) {
  return secure ? "__Host-portal_device" : "portal_device";
}

const issued = new WeakMap<FastifyRequest, string>();
function device(req: FastifyRequest, secure: boolean) {
  const token = issued.get(req) || req.cookies[deviceName(secure)];
  return token && tokenPattern.test(token) ? token : undefined;
}

// Shared across pending callbacks in this browser, distinct from the login credential.
export function loginGroup(req: FastifyRequest, secure: boolean) {
  const d = device(req, secure);
  return d ? digest("callback:" + d) : random();
}

export function ensureDevice(reply: FastifyReply, secure: boolean) {
  const req = reply.request;
  const existing = issued.get(req);
  if (existing) return digest(existing);
  const token = device(req, secure) || random();
  issued.set(req, token);
  reply.setCookie(deviceName(secure), token, {
    path: "/", httpOnly: true, secure, sameSite: "lax", maxAge: 86400,
  });
  return digest(token);
}

async function bind(db: DB, browser: string, tab: string, hash: string) {
  await db.rows(
    `INSERT INTO portal_tab_sessions(browser_id,tab_id,session_hash,expires)
     SELECT $1,$2,token,expires FROM portal_sessions WHERE token=$3 AND expires>now()
     ON CONFLICT(browser_id,tab_id) DO UPDATE SET
       session_hash=EXCLUDED.session_hash,expires=EXCLUDED.expires`,
    [browser, tab, hash],
  );
}

// Recover existing logins before clearing ONLY the legacy per-tab cookies.
// Bulk import also preserves other open tabs on the first visit after upgrade.
export async function migrateTabs(db: DB, req: FastifyRequest, reply: FastifyReply, secure: boolean) {
  const legacy = Object.entries(req.cookies).filter(([name]) =>
    name.startsWith("portal_") && tabId(name.slice(7)));
  if (!legacy.length) return;
  const browser = ensureDevice(reply, secure);
  const pairs = legacy.flatMap(([name,value]) =>
    value && tokenPattern.test(value) ? [{ tab: name.slice(7), hash: digest(value) }] : []);
  if (pairs.length)
    await db.rows(
      `INSERT INTO portal_tab_sessions(browser_id,tab_id,session_hash,expires)
       SELECT $1,p.tab,s.token,s.expires FROM jsonb_to_recordset($2::jsonb) AS p(tab text, hash text)
       JOIN portal_sessions s ON s.token=p.hash AND s.expires>now()
       ON CONFLICT(browser_id,tab_id) DO NOTHING`,
      [browser, JSON.stringify(pairs)],
    );
  // Bound Set-Cookie response bytes as well. The page, methods and identity
  // requests drain remaining cookies without making the user clear site data.
  for (const [name] of legacy.slice(0, 96))
    reply.clearCookie(name, { path: "/", secure, httpOnly: true });
}

export async function sessionHash(db: DB, req: FastifyRequest, secure: boolean) {
  const tab = requestTab(req);
  if (!tab) return digest(req.cookies.session || "");
  const browser = device(req, secure);
  if (browser) {
    const [row] = await db.rows<{ session_hash: string | null }>(
      "SELECT session_hash FROM portal_tab_sessions WHERE browser_id=$1 AND tab_id=$2",
      [digest(browser), tab],
    );
    // An expired or explicitly signed-out tab must not become the last login.
    if (row) return row.session_hash ?? "";
  }
  if (req.headers["x-portal-actor"] || req.headers["x-portal-bound"] === "1") return "";
  // Only the initial identity read may attach a new tab to the latest login.
  return req.routeOptions.url === "/api/me" ? digest(req.cookies.session || "") : "";
}

export async function pinSession(db: DB, reply: FastifyReply, hash: string, secure: boolean) {
  const tab = requestTab(reply.request);
  if (tab) await bind(db, ensureDevice(reply, secure), tab, hash);
}

export async function beginSession(
  db: DB,
  reply: FastifyReply,
  user: string,
  tab: unknown,
  secure: boolean,
  caseSession?: Session,
) {
  const token = random();
  const hash = digest(token);
  await db.rows("DELETE FROM portal_tab_sessions WHERE expires <= now()");
  await db.rows(
    "INSERT INTO portal_sessions (token,user_id,expires,case_session) VALUES ($1,$2,now()+interval '8 hours',$3)",
    [hash, user, caseSession ? protectCaseSession(caseSession, hash) : null],
  );
  reply.setCookie("session", token, {
    httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 28800,
  });
  const id = tabId(tab);
  if (id) await bind(db, ensureDevice(reply, secure), id, hash);
}
