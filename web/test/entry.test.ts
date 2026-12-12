import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { randomUUID, createHash, createHmac, randomBytes } from "node:crypto";
import { connect } from "../server/db.ts";
import { appFor } from "../server/app.ts";
import { provision } from "../server/provision.ts";

test("Einladung und öffentlicher Einstieg mit echtem SDK und isoliertem Identitätsdienst", async () => {
  delete process.env.PORTAL_CASE_BACKEND;
  const signingKey = randomBytes(32);
  const previousKey = process.env.PORTAL_3PA_SIGNING_KEY;
  let email = "kunde@example.test",
    subject = randomUUID(),
    challenge = "";
  const makeUser = () => ({
    id: subject,
    email,
    email_confirmed_at: new Date().toISOString(),
    aud: "authenticated",
    user_metadata: {},
  });
  const auth = createServer(async (req, res) => {
    if (req.url === "/auth/v1/user") {
      res.setHeader("Content-Type", "application/json");
      if (req.headers.authorization !== "Bearer test-access") {
        res.statusCode = 401;
        res.end(JSON.stringify({ msg: "invalid token" }));
        return;
      }
      res.end(JSON.stringify(makeUser()));
      return;
    }
    if (req.url?.startsWith("/api/nis2/agent")) {
      const cookie = req.headers.cookie?.split("=")[1];
      assert.ok(cookie?.startsWith("base64-"));
      assert.equal(
        JSON.parse(Buffer.from(cookie!.slice(7), "base64url").toString())
          .access_token,
        "test-access",
      );
      assert.equal(req.headers["x-forwarded-host"], "dev.x-portal.eu");
      const path = new URL(req.url, "http://local").searchParams.get("path");
      res.setHeader("Content-Type", "application/json");
      if (path === "/me") {
        assert.equal(req.method, "GET");
        res.end(JSON.stringify({user:{id:subject,tenant_id:"tenant_test",generic_role:"customer"}}));
        return;
      }
      if (path === "/cases" && req.method === "POST") {
        const chunks:Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks).toString());
        const time = req.headers["x-portal-order-time"];
        assert.match(String(time), /^\d{13}$/);
        assert.equal(req.headers["x-portal-order-signature"], createHmac("sha256",signingKey)
          .update(JSON.stringify([time,"tenant_test",subject,body])).digest("hex"));
        assert.ok(body.intake.feeLine);
        res.end(JSON.stringify({id:"3PA-2026-012"}));
        return;
      }
      if (path === "/memberships" || path === "/staff-memberships") {
        res.end(
          JSON.stringify([{ tenant_id: "tenant_test", role: "customer" }]),
        );
        return;
      }
      if (path === "/cases/3PA-2026-011/evidence") {
        const body: Buffer[] = [];
        for await (const chunk of req) body.push(chunk);
        assert.match(
          req.headers["content-type"] ?? "",
          /^multipart\/form-data; boundary=/,
        );
        assert.match(Buffer.concat(body).toString(), /filename="nachweis.pdf"/);
        res.end(JSON.stringify({ case: { id: "3PA-2026-011", revision: 2 } }));
        return;
      }
      assert.equal(path, "/cases");
      res.end(JSON.stringify([{ id: "3PA-2026-011", step: "erhebung" }]));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const b of req) chunks.push(b);
    const input = JSON.parse(Buffer.concat(chunks).toString() || "{}");
    res.setHeader("Content-Type", "application/json");
    if (req.url?.startsWith("/auth/v1/otp")) {
      assert.equal(
        new URL(req.url, "http://local").searchParams.get("redirect_to"),
        "https://dev.x-portal.eu/auth/callback?lang=de&workspace=nis2",
      );
      res.end("{}");
      return;
    }
    if (req.url?.startsWith("/auth/v1/token")) {
      assert.equal(
        createHash("sha256").update(input.code_verifier).digest("base64url"),
        challenge,
      );
    } else assert.equal(req.url, "/auth/v1/verify");
    res.end(
      JSON.stringify({
        access_token: "test-access",
        refresh_token: "test-refresh",
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: "bearer",
        user: {
          id: subject,
          email,
          email_confirmed_at: new Date().toISOString(),
          aud: "authenticated",
          user_metadata: {},
        },
      }),
    );
  });
  await new Promise<void>((ok) => auth.listen(0, "127.0.0.1", ok));
  const port = (auth.address() as { port: number }).port;
  process.env.PORTAL_AUTH_URL = "http://127.0.0.1:" + port;
  process.env.PORTAL_AUTH_PUBLIC_KEY = "public-test";
  const db = await connect("memory://");
  const app = await appFor(db);
  try {
    const fixture = await provision(db, "Testfall");
    const senior = await app.inject({
      method: "POST",
      url: "/api/login",
      payload: {
        email: fixture.senior.email,
        password: fixture.senior.password,
      },
    });
    const invitation = await app.inject({
      method: "POST",
      url: "/api/invitations",
      cookies: { session: senior.cookies[0].value },
      payload: { email, name: "Eingeladener Kunde" },
    });
    assert.equal(invitation.statusCode, 200);
    const caseId = invitation.json().id;
    async function login(
      provider: "email" | "google",
      journey: "customer" | "pioneer",
      id: string | null,
    ) {
      const start = await app.inject({
        method: "POST",
        url: "/api/auth/start",
        payload: { provider, email, journey, caseId: id, tab: randomUUID() },
      });
      assert.equal(start.statusCode, 200, start.body);
      const token = start.cookies[0].value;
      if (provider === "google")
        challenge = new URL(start.json().url).searchParams.get(
          "code_challenge",
        )!;
      const path =
        provider === "google"
          ? "/auth/callback?code=test-code"
          : "/auth/callback?token_hash=test-hash&type=email";
      const r = await app.inject({
        url: path,
        cookies: { portal_login: token },
      });
      assert.equal(r.statusCode, 302);
      const session = r.cookies.find((v) => v.name === "session")?.value;
      assert.ok(session, "Callback muss eine Sitzung erzeugen");
      assert.equal(
        (await app.inject({ url: path, cookies: { portal_login: token } }))
          .headers.location,
        "/?anmeldung=abgelaufen",
      );
      return session;
    }
    const customer = await login("email", "customer", caseId);
    const cases = await app.inject({
      url: "/api/cases",
      cookies: { session: customer },
    });
    assert.deepEqual(
      cases.json().map((c: { id: string }) => c.id),
      [caseId],
    );
    email = "pionier@example.test";
    subject = randomUUID();
    const pioneer = await login("google", "pioneer", null);
    assert.equal(
      (
        await app.inject({ url: "/api/me", cookies: { session: pioneer } })
      ).json().role,
      "pioneer",
    );
    assert.equal(
      (
        await app.inject({
          url: "/api/cases/" + caseId,
          cookies: { session: pioneer },
        })
      ).statusCode,
      404,
    );
    // Two login links arrive in reverse order in the same browser.
    const pioneerSubject = subject;
    const setup = await app.inject({ url: "/api/auth/methods" });
    const shared = { portal_device: setup.cookies[0].value };
    const tabs = [randomUUID(), randomUUID()];
    const identities = ["a@example.test", "b@example.test"];
    const flows = await Promise.all(tabs.map((tab, i) => app.inject({
      method: "POST", url: "/api/auth/start", cookies: { ...shared },
      payload: { provider: "email", email: identities[i], journey: "customer", caseId: null, tab },
    })));
    assert.equal(flows[0].cookies[0].value, flows[1].cookies[0].value);
    let latest = "";
    for (const i of [1, 0]) {
      email = identities[i];
      subject = randomUUID();
      const callback = await app.inject({
        url: "/auth/callback?token_hash=test-hash&type=email",
        cookies: { ...shared, portal_login: flows[i].cookies[0].value },
      });
      latest = callback.cookies.find(c => c.name === "session")!.value;
    }
    for (const [i, tab] of tabs.entries()) {
      const current = await app.inject({
        url: "/api/me", cookies: { ...shared, session: latest }, headers: { "x-portal-tab": tab },
      });
      assert.equal(current.json().name, identities[i]);
    }
    email = "pionier@example.test";
    subject = pioneerSubject;
    process.env.PORTAL_CASE_BACKEND = "http://127.0.0.1:" + port;
    process.env.PORTAL_CASE_SESSION_KEY = "ab".repeat(32);
    process.env.PORTAL_3PA_SIGNING_KEY = signingKey.toString("hex");
    const integrated = await appFor(db);
    try {
      for (const [journey, area, project] of [
        ["pioneer", "p", "pioniere"],
        ["customer", "c", "unternehmen"],
      ] as const) {
        const expired = await integrated.inject({ url: "/projekte?bereich=" + project + "&tab=" + randomUUID() });
        assert.equal(expired.headers.location, "/?wechsel=1&projekte=" + area);
        for (const destination of ["projects", "assessments"]) {
          const tab = randomUUID();
          const request = await integrated.inject({
            method: "POST", url: "/api/auth/start",
            payload: { provider: "email", email, journey, caseId: null, tab, destination },
          });
          assert.equal(request.statusCode, 200, request.body);
          const result = await integrated.inject({
            url: "/auth/callback?token_hash=test-hash&type=email",
            cookies: { portal_login: request.cookies[0].value },
          });
          const target = destination === "projects" ? "/projekte?bereich=" + project : "/?bereich=" + area + "&liste=1";
          assert.equal(result.headers.location, target + "&tab=" + tab);
          const device = result.cookies.find(v => v.name === "portal_device");
          assert.ok(device);
          const me = await integrated.inject({
            url: "/api/me", cookies: { portal_device: device.value },
            headers: { "x-portal-tab": tab, "x-portal-bound": "1" },
          });
          assert.equal(me.statusCode, 200, me.body);
        }
      }
      const unsafe = await integrated.inject({
        method: "POST", url: "/api/auth/start",
        payload: { provider: "email", email, journey: "customer", caseId: null, tab: randomUUID(), destination: "//example.org" },
      });
      assert.equal(unsafe.statusCode, 400);
      const start = await integrated.inject({
        method: "POST",
        url: "/api/auth/start",
        payload: {
          provider: "email",
          email,
          journey: "customer",
          caseId: "3PA-2026-011",
          tab: randomUUID(),
        },
      });
      assert.equal(start.statusCode, 200);
      const callback = await integrated.inject({
        url: "/auth/callback?token_hash=test-hash&type=email",
        cookies: { portal_login: start.cookies[0].value },
      });
      assert.equal(callback.headers.location, "/?fall=3PA-2026-011");
      const session = callback.cookies.find((v) => v.name === "session")?.value;
      assert.ok(session);
      assert.equal(
        (await integrated.inject({ url: "/api/assessment/cases" })).statusCode,
        401,
      );
      const res = await integrated.inject({
        url: "/api/assessment/cases",
        cookies: { session },
      });
      assert.equal(res.statusCode, 200, res.body);
      assert.equal(res.json()[0].id, "3PA-2026-011");
      const terms = await integrated.inject({url:"/api/assessment/third-party/terms",cookies:{session}});
      assert.equal(terms.statusCode,200);
      const order = await integrated.inject({
        method:"POST",url:"/api/assessment/cases?tenant_id=tenant_test&role=customer",
        cookies:{session},headers:{"x-portal-order-signature":"ignored"},
        payload:{client:"Testbetrieb",product:"Entwicklung",intake:{
          version:4,goals:["Third-Party-Assessment"],legal_form:"SOLE_PROPRIETOR",consent:true,
          pilot_ack:true,quoteId:terms.json().quoteId,triage:{
            "P0.1":["SOFTWARE_DEV"],"P0.2":{CONFIDENTIALITY:1,INTEGRITY:1,AVAILABILITY:1},
            "P0.3":["NONE"],"P0.4":["NO_ACCESS"],"P0.10":"SOLO_DEV","SD.3.2":"A",
          },
        }},
      });
      assert.equal(order.statusCode,200,order.body);
      assert.equal(order.json().id,"3PA-2026-012");
      const workspace = await integrated.inject({
        method: "POST",
        url: "/api/assessment/workspace?tenant_id=tenant_test",
        payload: { id: "3PA-2026-011" },
        cookies: { session },
      });
      assert.equal(workspace.statusCode, 403);
      const file = new FormData();
      file.set(
        "file",
        new Blob(["%PDF-1.7"], { type: "application/pdf" }),
        "nachweis.pdf",
      );
      const data = new Response(file);
      const upload = await integrated.inject({
        method: "POST",
        url: "/api/assessment/cases/3PA-2026-011/evidence",
        cookies: { session },
        headers: { "content-type": data.headers.get("content-type")! },
        payload: Buffer.from(await data.arrayBuffer()),
      });
      assert.equal(upload.statusCode, 200, upload.body);
      const existingSession = (access_token: string) =>
        "base64-" +
        Buffer.from(
          JSON.stringify({
            access_token,
            refresh_token: "test-refresh",
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            expires_in: 3600,
            token_type: "bearer",
          }),
        ).toString("base64url");
      const resume = async (token: string) =>
        integrated.inject({
          method: "POST",
          url: "/api/auth/resume",
          payload: { tab: randomUUID() },
          cookies: { "sb-127-auth-token": existingSession(token) },
        });
      const restored = await resume("test-access");
      assert.equal(restored.statusCode, 200);
      const projectLogout = await integrated.inject({
        method: "POST",
        url: "/api/logout",
        payload: {},
        cookies: {
          session: restored.cookies.find((item) => item.name === "session")!
            .value,
          "sb-127-auth-token": existingSession("test-access"),
        },
      });
      assert.equal(projectLogout.statusCode, 200);
      assert.equal(
        projectLogout.cookies.find((item) => item.name === "sb-127-auth-token")
          ?.value,
        "",
      );
      assert.equal((await resume("invalid")).statusCode, 401);
      assert.equal(
        (
          await integrated.inject({
            url: "/api/assessment/cases",
            cookies: { session },
            headers: { "x-portal-actor": randomUUID() },
          })
        ).statusCode,
        401,
      );
    } finally {
      await integrated.close();
      delete process.env.PORTAL_CASE_BACKEND;
      delete process.env.PORTAL_CASE_SESSION_KEY;
      if(previousKey===undefined)delete process.env.PORTAL_3PA_SIGNING_KEY;
      else process.env.PORTAL_3PA_SIGNING_KEY=previousKey;
    }
  } finally {
    await app.close();
    await db.close();
    auth.close();
    delete process.env.PORTAL_AUTH_URL;
    delete process.env.PORTAL_AUTH_PUBLIC_KEY;
  }
});
