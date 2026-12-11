import { test } from "node:test";
import { randomUUID, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { appFor } from "../server/app.ts";
import { connect } from "../server/db.ts";
import { provision } from "../server/provision.ts";

test("one browser, many tabs: migrate old cookies, isolate roles and revoke only the selected account", async t => {
  const db = await connect("memory://");
  const app = await appFor(db, true);
  t.after(async () => { await app.close(); await db.close(); });
  const account = await provision(db, "Tabtest");
  const jar: Record<string, string> = {};
  const request = async (url: string, tab?: string, payload?: object, bound = false) => {
    const res = await app.inject({
      method: payload ? "POST" : "GET",
      url, payload, cookies: { ...jar },
      headers: {
        ...(tab ? { "x-portal-tab": tab } : {}),
        ...(bound ? { "x-portal-bound": "1" } : {}),
      },
    });
    for (const cookie of res.cookies) {
      if (cookie.value) jar[cookie.name] = cookie.value;
      else delete jar[cookie.name];
    }
    return res;
  };
  const senior = randomUUID(), customer = randomUUID();
  await request("/api/auth/methods");
  const login = async (role: "customer" | "senior", tab: string) => {
    const {email, password} = account[role];
    const res = await request("/api/login", tab, {email,password});
    assert.equal(res.statusCode, 200);
    assert.ok(res.cookies.every(c => c.httpOnly && c.secure));
    return jar.session;
  };
  const first = await login("senior", senior);
  await login("customer", customer);
  assert.equal((await request("/api/me", senior)).json().role, "senior");
  assert.equal((await request("/api/me", customer)).json().role, "customer");

  // A second browser cannot use the first browser's tab selector.
  const stranger = await app.inject({url: "/api/me", headers: {
    "x-portal-tab": senior, "x-portal-bound": "1",
  }, cookies: {session: jar.session, "__Host-portal_device": randomBytes(32).toString("hex")} });
  assert.equal(stranger.statusCode, 401);

  const old = randomUUID();
  jar["portal_"+old] = first;
  jar["portal_"+customer] = first; // do not overwrite a newer binding
  for (let i=0; i<163; i++) jar["portal_"+randomUUID()] = randomBytes(32).toString("hex");
  jar.portal_login = "unrelated";
  assert.ok(JSON.stringify(jar).length > 8192);
  const cleanup = await request("/");
  assert.equal(cleanup.statusCode, 200);
  assert.equal(cleanup.cookies.filter(c => !c.value).length, 96);
  assert.equal((await request("/api/auth/methods")).statusCode, 200);
  assert.equal(Object.keys(jar).filter(k => /^portal_[a-f0-9-]{36}$/.test(k)).length, 0);
  assert.equal(jar.portal_login, "unrelated");
  assert.equal((await request("/api/me", old)).json().role, "senior");
  assert.equal((await request("/api/me", customer)).json().role, "customer");
  const bytes = JSON.stringify(jar).length;
  for (let i=0; i<120; i++) {
    assert.equal((await request("/api/me", randomUUID())).json().role, "customer");
  }
  assert.equal(JSON.stringify(jar).length, bytes);
  assert.equal((await request("/api/logout", senior, {})).statusCode, 200);
  assert.equal((await request("/api/me", old)).statusCode, 401);
  assert.equal((await request("/api/me", senior)).statusCode, 401);
  assert.equal((await request("/api/me", customer)).json().role, "customer");
  assert.equal((await request("/api/me", randomUUID(), undefined, true)).statusCode, 401);
});
