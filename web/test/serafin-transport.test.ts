import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import type { Session } from "@supabase/supabase-js";
import type { DB } from "../server/db.ts";
import { existingCaseRoutes, protectCaseSession } from "../server/existing.ts";
import { digest } from "../server/session.ts";

test("Only Serafin draft and generate survive a 15-second upstream delay", {timeout: 30_000}, async t => {
  const app = Fastify();
  const previous = {...process.env};
  t.after(async () => { await app.close(); process.env = previous; });
  process.env.PORTAL_CASE_BACKEND = "https://api.invalid";
  process.env.PORTAL_AUTH_URL = "https://auth.invalid";
  process.env.PORTAL_CASE_SESSION_KEY = randomBytes(32).toString("hex");
  const session = "isolated-test";
  const case_session = protectCaseSession({access_token:"test-only", expires_at:Math.floor(Date.now()/1000)+300} as Session, digest(session));
  const db = { rows: async (_query:string, args:string[]) => args[0] === digest(session) ? [{case_session}] : [] } as unknown as DB;
  await app.register(cookie);
  existingCaseRoutes(app,db,false);
  const lengths = new WeakMap<AbortSignal, number>();
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  t.mock.method(AbortSignal,"timeout",(ms:number)=>{
    const signal = timeout(ms);
    lengths.set(signal,ms);
    return signal;
  });
  const calls:string[] = [];
  t.mock.method(globalThis,"fetch",async (url:URL, init:RequestInit)=>{
    assert.equal(url.origin,"https://api.invalid");
    const path = url.searchParams.get("path")!;
    calls.push(path);
    const signal = init.signal!;
    if (path.endsWith("/K-60/draft") || path.endsWith("/K-60/generate")) await delay(15_300,null,{signal});
    return Response.json({path, timeout:lengths.get(signal), body:JSON.parse(String(init.body))});
  });
  const base = "/cases/3PA-2026-011/";
  const post = (path:string, payload:object={}, login=true) => app.inject({method:"POST",
    url:"/api/assessment"+base+path, cookies:login ? {session} : {}, payload});
  assert.equal((await post("ai-sources/K-60/draft",{},false)).statusCode,401);
  assert.equal((await post("ai-sources/K-60/drafts")).statusCode,404);
  assert.equal((await post("ai-sources/K-6/draft")).statusCode,404);
  assert.equal(calls.length,0);
  for (const [path,ms] of [["ai-sources/K-60/preview",15_000],["tasks/T-1/draft",15_000],["evidence",65_000]] as const) {
    assert.equal((await post(path)).json().timeout,ms);
  }
  await Promise.all(["draft","generate"].map(async verb => {
    const path = "ai-sources/K-60/"+verb;
    const body = verb==="draft"
      ? {action:"create_draft",expected_revision:2,answer_question_id:"K-60-Q1",answer_excerpt:"",evidence:[]}
      : {question_review:true,preview_confirmed:true,preview_token:"test-only"};
    const response = await post(path,body);
    assert.equal(response.statusCode,200);
    assert.deepEqual(response.json(),{path:base+path,timeout:110_000,body});
  }));
});
