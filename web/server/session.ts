import { createHash, randomBytes } from "node:crypto";
import type { FastifyRequest, FastifyReply } from "fastify";
import type { DB } from "./db.ts";
import type { Session } from "@supabase/supabase-js";
import { protectCaseSession } from "./existing.ts";

export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export function tabCookie(tab: unknown) {
  return typeof tab === "string" && /^[a-f0-9-]{36}$/.test(tab)
    ? "portal_" + tab
    : undefined;
}
export function selectedSession(req: FastifyRequest) {
  const name = tabCookie(
    req.headers["x-portal-tab"] ?? (req.query as { tab?: string })?.tab,
  );
  return (name && req.cookies[name]) || req.cookies.session || "";
}
export function pinSession(
  reply: FastifyReply,
  tab: unknown,
  value: string,
  secure: boolean,
) {
  const name = tabCookie(tab);
  if (name)
    reply.setCookie(name, value, {
      httpOnly: true,
      secure,
      sameSite: "strict",
      path: "/",
      maxAge: 28800,
    });
}
export async function beginSession(
  db: DB,
  reply: FastifyReply,
  user: string,
  tab: unknown,
  secure: boolean,
  caseSession?: Session,
) {
  const token = randomBytes(32).toString("hex");
  const hash = digest(token);
  await db.rows(
    "INSERT INTO portal_sessions (token,user_id,expires,case_session) VALUES ($1,$2,now()+interval '8 hours',$3)",
    [hash, user, caseSession ? protectCaseSession(caseSession, hash) : null],
  );
  reply.setCookie("session", token, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: 28800,
  });
  pinSession(reply, tab, token, secure);
}
