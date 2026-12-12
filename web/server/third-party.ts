import { createHash, createHmac } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { CaseApi } from "./assessor.ts";
import { billing } from "./invoice-config.ts";
import { feeConfig } from "./fee.ts";
import { offerFee } from "../shared/offer-fee.ts";
import { problem } from "./wallet.ts";
import { z } from "zod";

// The company orders the assessment itself. Only the server supplies the amount.
// Bind consent to both methods, including the displayed Preprod recipient.
export function currentTerms() {
  const quote = billing()?.quote ?? null;
  const { ada, address, enabled } = feeConfig();
  const cardano = quote?.test !== false;
  const fee = { enabled, ada, address, cardano, quote, state:"open", hash:null };
  const quoteId = createHash("sha256").update(JSON.stringify([quote?.quoteId, cardano && ada, cardano && address])).digest("hex");
  return {fee,quoteId};
}

const order = z.object({
  client:z.string().trim().min(2).max(160), product:z.string().trim().min(1).max(160),
  intake:z.object({
    version:z.literal(4), goals:z.tuple([z.literal("Third-Party-Assessment")]),
    legal_form:z.enum(["SOLE_PROPRIETOR","OTHER"]), triage:z.record(z.string(),z.unknown()),
    consent:z.literal(true), pilot_ack:z.literal(true), quoteId:z.string().regex(/^[0-9a-f]{64}$/),
  }).strict(),
}).strict();

function orderKey(){
  const key=process.env.PORTAL_3PA_SIGNING_KEY;
  if(!key || !/^[a-f0-9]{64}$/i.test(key))
    throw problem("Neue 3PA-Aufträge sind noch nicht eingerichtet.",503);
  return Buffer.from(key,"hex");
}

export function thirdPartyRoutes(app:FastifyInstance,cases:CaseApi,session:(req:FastifyRequest)=>Promise<unknown>){
  app.get("/api/assessment/third-party/terms", async (req,reply)=>{
    if(!await session(req)) throw problem("Bitte erneut mit Ihrem XPORTAL-Konto anmelden.",401);
    orderKey();
    return reply.header("Cache-Control","private, no-store").send(currentTerms());
  });
  app.post("/api/assessment/cases", async req=>{
    const {user}=await cases<{user:{id:string;tenant_id:string;generic_role:string}}>(req,"/me");
    if(!user?.id || !user.tenant_id || user.generic_role!=="customer")
      throw problem("Für Ihre Rolle gesperrt.",403);
    const data=order.parse(req.body);
    const {fee,quoteId}=currentTerms();
    if(data.intake.quoteId!==quoteId)throw problem("Das Angebot hat sich geändert. Bitte neu laden.");
    const body={ ...data, intake:{...data.intake,feeLine:offerFee(fee.quote,fee.ada)} };
    const time=Date.now().toString();
    const signature=createHmac("sha256",orderKey())
      .update(JSON.stringify([time,user.tenant_id,user.id,body])).digest("hex");
    return cases(req,"/cases",body,{"X-Portal-Order-Time":time,"X-Portal-Order-Signature":signature});
  });
}
