import { acceptsInvoice } from "../shared/offer-fee.ts";
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { CaseApi } from "./assessor.ts";
import type { DB, Queries } from "./db.ts";
import { address, berlinDate, billing, partyName } from "./invoice-config.ts";
import { invoicePdf } from "./invoice-document.ts";
import { reportLanguage } from "./report-locale.ts";
import { problem } from "./wallet.ts";

export type Access = {
  viewer:{id?:string;tenant_id?:string;case_role?:string};
  case:{id:string;scope_sent_message?:string|null;process?:{step?:string};reports?:{id:string}[]};
};
type Report = {report_id:string; fingerprint:string; anchored:Date|string};
type Item = { number:string; case_id:string; tenant_id:string; customer_id:string;
  report_id:string; fingerprint:string; gross_cents:number; due:string; test:boolean; settled:boolean };
const digest=(v:Buffer|string)=>createHash("sha256").update(v).digest("hex");
const noMatch=()=>problem("Diese Rechnung gehört nicht zu diesem Auftrag.",403);
const numberSchema=z.string().regex(/^(TEST|XP)-\d{4}-\d{6,16}$/);
const locked=()=>problem("Für diesen Auftrag ist bereits eine Zahlungsart festgelegt.");
const idOf=(req:FastifyRequest)=>z.string().regex(/^3PA-\d{4}-\d{3,6}$/).parse((req.params as {id:string}).id);

// All writes that can commit a payment method take the same row lock.
// Network requests and wallet operations must happen outside this lock.
export async function lockedReport(tx:Queries,id:string) {
  const [report]=await tx.rows<Report>(
    "SELECT report_id,fingerprint,anchored FROM portal_report WHERE case_id=$1 FOR UPDATE",[id]);
  if(!report?.anchored)throw problem("Der Bericht ist noch nicht freigegeben.");
  return report;
}
export async function requireCardano(tx:Queries,id:string) {
  await lockedReport(tx,id);
  if(billing()?.quote.test===false || await findInvoice(tx,id))throw locked();
}
export async function findInvoice(tx:Queries,id:string){
  return (await tx.rows<Item>(
    `SELECT i.number,i.case_id,i.tenant_id,i.customer_id,i.report_id,i.fingerprint,
      i.gross_cents,i.due_date::text AS due,i.test,(r.number IS NOT NULL AND r.amount_cents=i.gross_cents) AS settled
     FROM portal_invoice i LEFT JOIN portal_invoice_receipt r USING(number) WHERE i.case_id=$1`,[id]))[0];
}
function matches(item:Item,access:Access,report?:Pick<Report,'report_id'|'fingerprint'>) {
  return item.tenant_id===access.viewer.tenant_id && item.customer_id===access.viewer.id
    && access.viewer.case_role==="customer" && access.case.id===item.case_id
    && access.case.reports?.at(-1)?.id===item.report_id
    && (!report || (report.report_id===item.report_id && report.fingerprint===item.fingerprint));
}
function paidInCurrentMode(item:Item) {
  return item.settled && (!item.test || billing()?.quote.test===true);
}
function summary(item:Item) {
  return { number:item.number, dueDate:item.due, totalCents:item.gross_cents,
    paid:paidInCurrentMode(item),test:item.test };
}
export async function invoiceForCustomer(db:DB,access:Access) {
  const item=await findInvoice(db,access.case.id);
  if(!item || access.viewer.case_role!=="customer")return null;
  if(!matches(item,access))throw noMatch();
  return summary(item);
}
export async function reportPaid(db:DB,id:string,access:Access,report:Pick<Report,'report_id'|'fingerprint'>) {
  const item=await findInvoice(db,id);
  if(item) return matches(item,access,report) && paidInCurrentMode(item);
  // A Preprod payment must never pay a real euro invoice.
  if(billing()?.quote.test===false)return false;
  return !!(await db.rows("SELECT 1 FROM portal_fee WHERE case_id=$1 AND paid IS NOT NULL",[id])).length;
}

export function invoiceRoutes(app:FastifyInstance,db:DB,cases:CaseApi) {
  async function customer(req:FastifyRequest) {
    const id=idOf(req);
    const access=await cases<Access>(req,"/cases/"+id);
    if(access.case.id!==id || !access.viewer.id || !access.viewer.tenant_id ||
       access.viewer.case_role!=="customer")throw noMatch();
    if(!["bericht_uebermittelt","abgeschlossen"].includes(access.case.process?.step??""))
      throw problem("Der Bericht ist noch nicht übermittelt.",404);
    return access;
  }
  async function administrator(req:FastifyRequest) {
    const {user}=await cases<{user:{id:string;generic_role:string;tenant_id:string}}>(req,"/me");
    if(!user?.id || !user.tenant_id || user.generic_role!=="admin")
      throw problem("Nur die Administration darf Zahlungseingänge prüfen.",403);
    return user;
  }
  app.post("/api/assessment/invoice/:id",async req=>{
    const access=await customer(req), id=access.case.id;
    const input=z.object({name:partyName,address,quoteId:z.string().length(64),pdfConsent:z.literal(true)}).strict().parse(req.body);
    return db.transaction(async tx=>{
      const report=await lockedReport(tx,id);
      if(access.case.reports?.at(-1)?.id!==report.report_id)throw noMatch();
      const prior=await findInvoice(tx,id);
      if(prior) {
        if(!matches(prior,access,report))throw noMatch();
        return summary(prior);
      }
      const config=billing();
      if(!config || config.quote.quoteId!==input.quoteId)
        throw problem("Das Angebot hat sich geändert. Bitte neu laden.");
      const {quote,seller}=config;
      if(!acceptsInvoice(access.case.scope_sent_message,quote))
        throw problem("Das Honorar stimmt nicht mit dem Angebot überein. Bitte kontaktieren Sie Ihren Prüfer.");
      const [transfer]=await tx.rows("SELECT 1 FROM portal_fee WHERE case_id=$1 AND (signed IS NOT NULL OR paid IS NOT NULL)",[id]);
      if(transfer)throw locked();
      const [{seq}]=await tx.rows<{seq:string}>("SELECT nextval('portal_invoice_number')::text AS seq");
      const issued=berlinDate();
      const number=(quote.test?"TEST":"XP")+"-"+issued.slice(0,4)+"-"+seq.padStart(6,"0");
      const dueDate=new Date(Date.parse(issued)+quote.days*86400000).toISOString().slice(0,10);
      const pdf=await invoicePdf({
        ...quote, number, caseId:id, issued, dueDate, serviceDate:berlinDate(new Date(report.anchored)),
        seller, customer:{name:input.name,address:input.address}, language:reportLanguage(req)
      });
      await tx.rows(
        `INSERT INTO portal_invoice(number,tenant_id,case_id,report_id,fingerprint,customer_id,
         customer_name,due_date,gross_cents,test,pdf,pdf_hash,issued_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,clock_timestamp())`,
        [number,access.viewer.tenant_id,id,report.report_id,report.fingerprint,access.viewer.id,
          input.name,dueDate,quote.totalCents,quote.test,pdf,digest(pdf)]);
      return {number,dueDate,totalCents:quote.totalCents,paid:false,test:quote.test};
    });
  });
  app.get("/api/assessment/invoice/:id/pdf",async (req,reply)=>{
    const access=await customer(req);
    const item=await findInvoice(db,access.case.id);
    if(!item || !matches(item,access))throw noMatch();
    const [file]=await db.rows<{pdf:Uint8Array;pdf_hash:string}>(
      "SELECT pdf,pdf_hash FROM portal_invoice WHERE number=$1 AND tenant_id=$2",[item.number,access.viewer.tenant_id]);
    if(!file || digest(Buffer.from(file.pdf))!==file.pdf_hash)throw problem("Rechnung nicht verfügbar.",503);
    return reply.type("application/pdf").header("Cache-Control","private, no-store")
      .header("Content-Disposition",'attachment; filename="'+numberSchema.parse(item.number)+'.pdf"').send(Buffer.from(file.pdf));
  });
  app.get("/api/assessment/invoices",async req=>{
    const user=await administrator(req);
    const q=z.object({number:numberSchema.optional()}).parse(req.query);
    return db.rows(`SELECT i.number,i.case_id AS "caseId",i.customer_name AS "customerName",
        i.gross_cents AS "totalCents",i.due_date::text AS "dueDate",i.test,r.received::text AS "paidOn"
      FROM portal_invoice i LEFT JOIN portal_invoice_receipt r USING(number)
      WHERE i.tenant_id=$1 AND (($2::text IS NULL AND r.number IS NULL) OR i.number=$2)
      ORDER BY i.issued_at LIMIT 100`,[user.tenant_id,q.number??null]);
  });
  app.post("/api/assessment/invoices/receipt",async req=>{
    const user=await administrator(req);
    const body=z.object({number:numberSchema,amountCents:z.number().int().positive(),
      received:z.iso.date().refine(d=>d<=berlinDate()),bankReference:z.string().trim().min(4).max(100),
      verified:z.literal(true)}).strict().parse(req.body);
    return db.transaction(async tx=>{
      const [item]=await tx.rows<Item & {issued:string}>(
        `SELECT i.*, (i.issued_at AT TIME ZONE 'Europe/Berlin')::date::text AS issued
          FROM portal_invoice i WHERE i.tenant_id=$1 AND i.number=$2 FOR UPDATE`,[user.tenant_id,body.number]);
      if(!item) throw problem("Rechnung nicht gefunden.",404);
      if(item.customer_id===user.id)throw problem("Die eigene Zahlung darf nicht bestätigt werden.",403);
      if(item.gross_cents!==body.amountCents || body.received<item.issued || billing()?.quote.test!==item.test)
        throw problem("Betrag, Buchungsdatum oder Zahlungsumgebung stimmen nicht mit der Rechnung überein.");
      const bankHash=digest((item.test?"TEST":"EUR")+":"+body.bankReference.replace(/\s+/g,"").toUpperCase());
      const inserted=await tx.rows(
        `INSERT INTO portal_invoice_receipt(number,amount_cents,bank_reference_hash,received,recorded_by,recorded_at)
         VALUES($1,$2,$3,$4,$5,clock_timestamp()) ON CONFLICT DO NOTHING RETURNING number`,
        [item.number,body.amountCents,bankHash,body.received,user.id]);
      if(!inserted.length)throw problem("Diese Rechnung oder Buchung wurde bereits verbucht.");
      return {number:item.number,paid:true};
    });
  });
}
