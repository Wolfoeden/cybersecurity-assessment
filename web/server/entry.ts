import { AuthClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { DB } from "./db.ts";
import { beginSession, digest } from "./session.ts";
import { usesExistingCases } from "./existing.ts";
import { passwordHash } from "./provision.ts";

const start = z.object({
  provider: z.enum(["google", "linkedin_oidc", "github", "email"]),
  email: z.email().max(254).optional(),
  journey: z.enum(["customer", "pioneer"]),
  caseId: z
    .union([z.uuid(), z.string().regex(/^3PA-\d{4}-\d{3,6}$/)])
    .nullable(),
  tab: z.uuid(),
});
type Start = z.infer<typeof start>;
type Flow = Start & { verifier: string };
export function entryRoutes(app: FastifyInstance, db: DB, secure: boolean) {
  // Same provider and callback as the existing XPORTAL login. Only the PKCE verifier is retained.
  function provider(verifier = "") {
    const url = process.env.PORTAL_AUTH_URL,
      key = process.env.PORTAL_AUTH_PUBLIC_KEY;
    if (!url || !key)
      throw Object.assign(
        new Error("Der Anmeldedienst ist noch nicht eingerichtet."),
        { statusCode: 503 },
      );
    const client = new AuthClient({
      url: url.replace(/\/$/, "") + "/auth/v1",
      headers: { apikey: key, Authorization: "Bearer " + key },
      flowType: "pkce",
      storageKey: "portal",
      autoRefreshToken: false,
      detectSessionInUrl: false,
      experimental: { appendPkceFlowIdToRedirects: false },
      storage: {
        getItem: (k) =>
          k === "portal-code-verifier" ? verifier || null : null,
        setItem: (k, v) => {
          if (k === "portal-code-verifier") verifier = v;
        },
        removeItem: (k) => {
          if (k === "portal-code-verifier") verifier = "";
        },
      },
    });
    return { client, getVerifier: () => verifier };
  }
  app.get("/api/auth/methods", async () => {
    return { existingCases: usesExistingCases() };
  });
  app.post(
    "/api/auth/start",
    { config: { rateLimit: { max: 25, timeWindow: "1 minute" } } },
    async (req, reply) => {
      const input = start.parse(req.body);
      const redirectTo = new URL(
        "/auth/callback?lang=de&workspace=nis2",
        process.env.PORTAL_ORIGIN || "https://dev.x-portal.eu",
      ).href;
      const { client, getVerifier } = provider();
      let url: string | null = null;
      if (input.provider === "email") {
        const email = z.email().parse(input.email);
        const { error } = await client.signInWithOtp({
          email,
          options: { emailRedirectTo: redirectTo, shouldCreateUser: true },
        });
        if (error)
          throw Object.assign(
            new Error(
              "Der Anmeldelink konnte nicht verschickt werden. Bitte erneut versuchen.",
            ),
            { statusCode: error.status === 429 ? 429 : 502 },
          );
      } else {
        const { data, error } = await client.signInWithOAuth({
          provider: input.provider,
          options: {
            redirectTo,
            skipBrowserRedirect: true,
            scopes:
              input.provider === "linkedin_oidc"
                ? "openid profile email"
                : undefined,
          },
        });
        if (error || !data.url)
          throw new Error("Anmeldung konnte nicht gestartet werden.");
        url = data.url;
      }
      const token = randomBytes(32).toString("hex");
      await db.rows("DELETE FROM portal_login_flows WHERE expires < now()");
      await db.rows(
        "INSERT INTO portal_login_flows (token,flow,expires) VALUES($1,$2,now()+interval '20 minutes')",
        [digest(token), JSON.stringify({ ...input, verifier: getVerifier() })],
      );
      reply.setCookie("portal_login", token, {
        secure,
        httpOnly: true,
        sameSite: "lax",
        path: "/auth/callback",
        maxAge: 1200,
      });
      return { url };
    },
  );
  app.get("/auth/callback", async (req, reply) => {
    reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer");
    const [row] = await db.rows<{ flow: Flow }>(
      "DELETE FROM portal_login_flows WHERE token=$1 AND expires>now() RETURNING flow",
      [digest(req.cookies.portal_login || "")],
    );
    reply.clearCookie("portal_login", { path: "/auth/callback" });
    if (!row) return reply.redirect("/?anmeldung=abgelaufen");
    const f = row.flow,
      q = req.query as Record<string, string>;
    const back = f.caseId
      ? "/?fall=" + f.caseId
      : f.journey === "customer"
        ? "/?zugang=kunde"
        : "/";
    const failed = () =>
      reply.redirect(
        back + (back.includes("?") ? "&" : "?") + "anmeldung=fehlgeschlagen",
      );
    const { client } = provider(f.verifier);
    const auth = q.code
      ? await client.exchangeCodeForSession(q.code)
      : f.provider === "email" &&
          q.token_hash &&
          ["email", "signup", "magiclink"].includes(q.type)
        ? await client.verifyOtp({
            token_hash: q.token_hash,
            type: q.type as "email" | "signup" | "magiclink",
          })
        : null;
    const user = auth?.data.user;
    if (!user?.email_confirmed_at || !user.email || !user.id || auth?.error)
      return failed();
    const email = user.email.toLowerCase();
    if (f.provider === "email" && email !== f.email?.trim().toLowerCase())
      return failed();
    const existing = await db.rows<{ id: string }>(
      "SELECT id FROM portal_users WHERE auth_subject=$1",
      [user.id],
    );
    let id = existing[0]?.id;
    if (!id) {
      const rows = await db.rows<{ id: string }>(
        `INSERT INTO portal_users(id,tenant,email,name,role,secret,auth_subject)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(email) DO UPDATE SET auth_subject=EXCLUDED.auth_subject
        WHERE portal_users.auth_subject IS NULL OR portal_users.auth_subject=EXCLUDED.auth_subject RETURNING id`,
        [
          randomUUID(),
          randomUUID(),
          email,
          typeof user.user_metadata?.full_name === "string"
            ? user.user_metadata.full_name.trim().slice(0, 150) || email
            : email,
          f.caseId ? "customer" : f.journey,
          await passwordHash(randomBytes(32).toString("hex")),
          user.id,
        ],
      );
      if (!rows.length) return failed();
      id = rows[0].id;
    }
    const caseSession = usesExistingCases() ? auth?.data.session : undefined;
    if (usesExistingCases() && !caseSession) return failed();
    await beginSession(db, reply, id, f.tab, secure, caseSession || undefined);
    return reply.redirect(back);
  });
}
