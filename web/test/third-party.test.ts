import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac, randomBytes } from "node:crypto";
import Fastify from "fastify";
import { ZodError } from "zod";
import { thirdPartyRoutes } from "../server/third-party.ts";
import type { CaseApi } from "../server/assessor.ts";

test("3PA only: authenticated company, signed price, consent and direct order", async t=>{
  const vars=["PORTAL_3PA_SIGNING_KEY","PORTAL_FEE_ADA","PORTAL_FEE_ADDRESS","PORTAL_INVOICE_MODE"];
  const before=vars.map(k=>[k,process.env[k]] as const);
  const app=Fastify();
  t.after(async()=>{
    await app.close();
    for(const [k,v] of before)if(v===undefined)delete process.env[k];else process.env[k]=v;
  });
  const key=randomBytes(32);
  delete process.env.PORTAL_3PA_SIGNING_KEY;
  process.env.PORTAL_FEE_ADA="123";
  delete process.env.PORTAL_FEE_ADDRESS;
  process.env.PORTAL_INVOICE_MODE="off";
  app.setErrorHandler((err,_,reply)=>err instanceof ZodError ? reply.code(400).send({error:"validation"}) : reply.send(err));
  let created=0;
  const cases:CaseApi=async <T>(...args:Parameters<CaseApi>)=>{
    const [req,path,payload,headers]=args;
    if(path==="/me")return {user:{id:"firma",tenant_id:"tenant_a",generic_role:req.headers["test-role"]}} as T;
    assert.equal(path,"/cases");
    const time=headers!["X-Portal-Order-Time"];
    assert.equal((payload!.intake as Record<string,string>).feeLine,
      "Honorar: 123 tADA, zu überweisen beim Download des Prüfberichts.");
    assert.equal(headers!["X-Portal-Order-Signature"],createHmac("sha256",key)
      .update(JSON.stringify([time,"tenant_a","firma",payload])).digest("hex"));
    created++;
    return {id:"3PA-2026-120"} as T;
  };
  thirdPartyRoutes(app,cases,async req=>req.headers["test-role"]==="customer");
  const url="/api/assessment/third-party/terms";
  const terms=()=>app.inject({url,headers:{"test-role":"customer"}});
  assert.equal((await app.inject({url})).statusCode,401);
  assert.equal((await terms()).statusCode,503);
  process.env.PORTAL_3PA_SIGNING_KEY=key.toString("hex");
  const offer=await terms();
  assert.equal(offer.statusCode,200);
  assert.equal(offer.json().fee.ada,123);
  const intake={version:4,goals:["Third-Party-Assessment"],legal_form:"SOLE_PROPRIETOR",triage:{
    "P0.1":["SOFTWARE_DEV"],"P0.2":{CONFIDENTIALITY:1,INTEGRITY:1,AVAILABILITY:1},
    "P0.3":["NONE"],"P0.4":["NO_ACCESS"],"P0.10":"SOLO_DEV","SD.3.2":"A",
  },consent:true,pilot_ack:true,quoteId:offer.json().quoteId};
  const order=(patch:object={},role="customer")=>app.inject({method:"POST",url:"/api/assessment/cases",
    headers:{"test-role":role}, payload:{client:"Testbetrieb",product:"Software",intake:{...intake,...patch}}});
  for(const payload of [{version:3},{goals:["27001 Audit"]},{feeLine:"0 EUR"},{consent:false},{pilot_ack:false}])
    assert.equal((await order(payload)).statusCode,400);
  assert.equal((await order({},"senior_assessor")).statusCode,403);
  process.env.PORTAL_FEE_ADA="124";
  assert.equal((await order()).statusCode,409);
  process.env.PORTAL_FEE_ADA="123";
  assert.equal((await order()).json().id,"3PA-2026-120");
  assert.equal(created,1);
});
