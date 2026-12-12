import { AuthClient, type Session, type User } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import type { DB } from "./db.ts";
import { beginSession, digest, ensureDevice, loginGroup } from "./session.ts";
import { usesExistingCases, xportalCookieName } from "./existing.ts";
import { passwordHash } from "./provision.ts";

const start = z.object({
  provider: z.enum(["google", "linkedin_oidc", "github", "email"]),
  email: z.email().max(254).optional(),
  journey: z.enum(["customer", "pioneer"]),
  destination: z.enum(["projects", "assessments"]).optional(),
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
  async function portalIdentity(user: User, journey: "customer" | "pioneer") {
    const email = user.email!.toLowerCase();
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
          journey,
          await passwordHash(randomBytes(32).toString("hex")),
          user.id,
        ],
      );
      if (!rows.length) return undefined;
      id = rows[0].id;
    }

    return id;
  }

  app.post(
    "/api/auth/resume",
    { config: { rateLimit: { max: 35, timeWindow: "1 minute" } } },
    async (req, reply) => {
      if (!usesExistingCases())
        return reply.code(401).send({ error: "Bitte anmelden." });
      const { tab } = z.object({ tab: z.uuid() }).parse(req.body);
      const cookieName = xportalCookieName();
      if (!cookieName)
        return reply.code(401).send({ error: "Bitte anmelden." });
      let value = req.cookies[cookieName];
      if (!value) {
        const parts: string[] = [];
        for (let index = 0; index < 16; index++) {
          const part = req.cookies[cookieName + "." + index];
          if (!part) break;
          parts.push(part);
        }
        value = parts.join("");
      }
      const fail = () =>
        reply.code(401).send({ error: "Bitte mit XPORTAL anmelden." });
      if (!value?.startsWith("base64-")) return fail();
      let data: Pick<
        Session,
        | "access_token"
        | "refresh_token"
        | "expires_at"
        | "expires_in"
        | "token_type"
      >;
      try {
        data = z
          .object({
            access_token: z.string().min(1),
            refresh_token: z.string().min(1),
            expires_at: z.number().int(),
            expires_in: z.number().int(),
            token_type: z.literal("bearer"),
          })
          .parse(
            JSON.parse(
              Buffer.from(value.slice(7), "base64url").toString("utf8"),
            ),
          );
      } catch {
        return fail();
      }
      if (data.expires_at! * 1000 <= Date.now() + 30000) return fail();
      const { client } = provider();
      const { data: checked, error } = await client.getUser(data.access_token);
      const user = checked.user;
      if (error || !user?.email_confirmed_at || !user.email) return fail();
      const id = await portalIdentity(user, "pioneer");
      if (!id) return fail();
      await beginSession(db, reply, id, tab, secure, { ...data, user });
      return { ok: true };
    },
  );

  app.get("/api/auth/methods", async (_req, reply) => {
    ensureDevice(reply, secure);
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
      const token = loginGroup(req, secure);
      const slot = input.provider === "email" ? input.email!.trim().toLowerCase() : "oauth";
      await db.rows("DELETE FROM portal_login_flows WHERE expires < now()");
      await db.rows(
        `INSERT INTO portal_login_flows (token,flow,expires,browser_hash)
         VALUES($1,$2,now()+interval '20 minutes',$3)
         ON CONFLICT(token) DO UPDATE SET flow=EXCLUDED.flow,expires=EXCLUDED.expires`,
        [digest(token + ":" + slot), JSON.stringify({ ...input, verifier: getVerifier() }), digest(token)],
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
    const q = req.query as Record<string, string>;
    const group = req.cookies.portal_login;
    const expired = () => reply.redirect("/?anmeldung=abgelaufen");
    if (!group || !/^[0-9a-f]{64}$/.test(group)) return expired();
    // Email links can arrive in the opposite order to the requests. Select the
    // pending tab by verified email, never by the most recently opened tab.
    const pending = await db.rows<{ token: string; flow: Flow }>(
      `SELECT token,flow FROM portal_login_flows
       WHERE (browser_hash=$1 OR (browser_hash IS NULL AND token=$1)) AND expires>now()`,
      [digest(group)],
    );
    const email = !q.code && !!q.token_hash && ["email", "signup", "magiclink"].includes(q.type);
    const candidates = pending.filter(row => (row.flow.provider === "email") === email);
    if (!candidates.length) return expired();
    const { client } = provider(candidates[0].flow.verifier);
    const auth = q.code
      ? await client.exchangeCodeForSession(q.code)
      : email ? await client.verifyOtp({
          token_hash: q.token_hash, type: q.type as "email" | "signup" | "magiclink",
        }) : null;
    const user = auth?.data.user;
    const match = email ? candidates.find(({flow}) =>
      flow.email?.trim().toLowerCase() === user?.email?.toLowerCase()) : candidates[0];
    if (!match) return reply.redirect("/?anmeldung=fehlgeschlagen");
    const [row] = await db.rows<{ flow: Flow }>(
      "DELETE FROM portal_login_flows WHERE token=$1 AND flow=$2::jsonb AND expires>now() RETURNING flow",
      [match.token, JSON.stringify(match.flow)],
    );
    if (!row) return expired();
    const f = row.flow;
    const back = f.caseId
      ? "/?fall=" + f.caseId
      : f.journey === "customer"
        ? "/?zugang=kunde"
        : "/";
    const failed = () =>
      reply.redirect(
        back + (back.includes("?") ? "&" : "?") + "anmeldung=fehlgeschlagen",
      );
    if (!user?.email_confirmed_at || !user.email || !user.id || auth?.error)
      return failed();
    if (
      f.provider === "email" &&
      user.email.toLowerCase() !== f.email?.trim().toLowerCase()
    )
      return failed();
    const id = await portalIdentity(user, f.caseId ? "customer" : f.journey);
    if (!id) return failed();
    const caseSession = usesExistingCases() ? auth?.data.session : undefined;
    if (usesExistingCases() && !caseSession) return failed();
    await beginSession(db, reply, id, f.tab, secure, caseSession || undefined);
    // Both destinations are internal. The selected journey never grants a role.
    // Keep invitations and pending logins created before this change intact.
    if (caseSession && !f.caseId && f.destination) {
      const company = f.journey === "customer";
      const target = f.destination === "projects"
        ? "/projekte?bereich=" + (company ? "unternehmen" : "pioniere")
        : "/?bereich=" + (company ? "c" : "p") + "&liste=1";
      return reply.redirect(target + "&tab=" + encodeURIComponent(f.tab));
    }
    return reply.redirect(back);
  });
}
