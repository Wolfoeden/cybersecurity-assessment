import { z } from "zod";
import type { Queries } from "./db.ts";
import { problem } from "./wallet.ts";

// Keep the full database precision. ISO timestamps with the same UTC format
// compare lexically, without JS Date truncating the last three digits.
const timestamp = z.string().regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/);
const upstream = z.object({
  access: z.object({
    case_id: z.string().regex(/^3PA-\d{4}-\d{3,6}$/),
    case_role: z.enum(["senior","junior","team"]),
    tenant_id: z.string().trim().min(1),
    report_id: z.string().min(1).nullable(),
  }),
  events: z.array(z.object({
    at: timestamp, role: z.enum(["team","senior","junior","customer","ai_assistant"]),
    action: z.string().regex(/^[a-z0-9._-]{1,100}$/i), actor:z.number().int().positive(),
    question_id:z.string().optional(), criterion_id:z.string().optional(),
    question_count:z.number().int().optional(), result:z.string().optional(),
    request_type:z.string().optional(), gate:z.string().optional(), phase:z.string().optional(),
    direct:z.boolean().optional(), duplicate:z.boolean().optional(),
  })),
});

// The ISMS database guarantees globally unique case IDs. Also bind local facts
// to the actual report version and require the tenant on each tenant-aware table.
const portalEvents = `
  WITH report AS (
    SELECT case_id, report_id, fingerprint, created, signed_at, anchored
    FROM portal_report WHERE case_id=$1 AND report_id=$3
  ), bill AS (
    SELECT i.number, i.issued_at, i.gross_cents FROM portal_invoice i
    JOIN report r USING(case_id,report_id,fingerprint) WHERE i.tenant_id=$2
  ), fee AS (
    SELECT f.signed_at, f.paid FROM portal_fee f JOIN report r USING(case_id)
    WHERE r.anchored IS NOT NULL AND NOT EXISTS (SELECT 1 FROM portal_invoice WHERE case_id=$1)
  ), facts(at,action,role,priority,sequence) AS (
    SELECT created, 'portal.pdf.created', 'senior', 1, 0::bigint FROM report
    UNION ALL SELECT signed_at, 'portal.anchor.signed', 'senior', 2, 0 FROM report
    UNION ALL SELECT anchored, 'portal.anchor.confirmed', 'system', 3, 0 FROM report
    UNION ALL SELECT issued_at, 'portal.invoice.issued', 'customer', 4, 0 FROM bill
    UNION ALL SELECT recorded_at, 'portal.invoice.paid', 'team', 5, 0 FROM bill b
      JOIN portal_invoice_receipt p USING(number) WHERE b.gross_cents=p.amount_cents
    UNION ALL SELECT signed_at, 'portal.fee.signed', 'customer', 4, 0 FROM fee
    UNION ALL SELECT paid, 'portal.fee.paid', 'system', 5, 0 FROM fee
    UNION ALL SELECT recorded_at, 'portal.pdf.'||action,
      CASE action WHEN 'sent' THEN 'system' ELSE 'customer' END, 6, a.id
      FROM portal_report_access a JOIN report r USING(case_id,report_id) WHERE a.tenant_id=$2
  )
  SELECT to_char(facts.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at, action, role
  FROM facts WHERE facts.at IS NOT NULL ORDER BY facts.at, priority, sequence`;

export async function combineAudit(db:Queries,id:string,query:{tenant_id?:unknown;role?:unknown},response:unknown) {
  const parsed = upstream.safeParse(response);
  if (!parsed.success) throw problem("Die Prüfspur konnte nicht bestätigt werden.",502);
  const { access, events } = parsed.data;
  const role = {senior:"senior_assessor", junior:"consultant", team:"admin"}[access.case_role];
  if (access.case_id !== id || (query.tenant_id !== undefined && query.tenant_id !== access.tenant_id) ||
      (query.role !== undefined && query.role !== role)) throw problem("Für Ihre Rolle gesperrt.",403);
  const facts = access.report_id ? await db.rows<{at:string;action:string;role:string}>(portalEvents,
    [id,access.tenant_id,access.report_id]) : [];
  // Merge two ordered streams. Within a stream its numeric sequence always
  // wins, even at an identical microsecond. Across databases no shared sequence
  // exists, so break ties at report delivery using the known workflow.
  const merged: (typeof events[number] | typeof facts[number])[] = [];
  let local = 0;
  for (const event of events) {
    while (local < facts.length) {
      const fact = facts[local];
      if (fact.at > event.at) break;
      if (fact.at === event.at && event.action !== "process.customer_decision" &&
          !(event.action === "process.report_delivered" &&
            (fact.action === "portal.pdf.created" || fact.action.startsWith("portal.anchor.")))) break;
      merged.push(fact);
      local++;
    }
    merged.push(event);
  }
  merged.push(...facts.slice(local));
  return {events: merged.map((e,i)=>({...e,id:String(i+1)}))};
}
