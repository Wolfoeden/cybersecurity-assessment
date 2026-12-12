import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import Fastify, { type FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { assessorRoutes, type CaseApi } from "../server/assessor.ts";
import { connect } from "../server/db.ts";
import { combineAudit } from "../server/audit.ts";
import { feeRoutes } from "../server/fee.ts";
import { berlinDate } from "../server/invoice-config.ts";

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const totalCents = 11904; // 100.03 EUR net + 19.01 EUR VAT after rounding.
const customer = { name: "Testfirma GmbH", address: "Testweg 1\n00000 Musterstadt", pdfConsent: true };
const receipt = (number: string, bankReference: string) => ({
  number, bankReference, verified: true, received: berlinDate(), amountCents: totalCents,
});

// Only the upstream session/case service is simulated. Never accept role headers on a real server.
const actors = {
  customer: ["buyer", "A", "customer"],
  other: ["another-buyer", "A", "customer"],
  foreign: ["buyer", "B", "customer"],
  senior: ["reviewer", "A", "senior"],
  admin: ["bookkeeper", "A", "admin"],
  foreignAdmin: ["bookkeeper", "B", "admin"],
  ownAdmin: ["buyer", "A", "admin"],
} as const;

test("invoice and report access through Fastify and PGlite", async t => {
  const env = {
    PORTAL_INVOICE_MODE: "test", PORTAL_INVOICE_NET_CENTS: "10003",
    PORTAL_INVOICE_VAT_BPS: "1900", PORTAL_INVOICE_DAYS: "14", PORTAL_INVOICE_TAX_NOTE: "",
    PORTAL_FEE_ADDRESS: "", PORTAL_FEE_ADA: "1",
    PORTAL_INVOICE_SELLER:"Testbetrieb", PORTAL_INVOICE_ADDRESS:"Testweg 1\\nTestort",
    PORTAL_INVOICE_BANK:"Example Bank", PORTAL_INVOICE_EMAIL:"test@example.invalid",
    PORTAL_INVOICE_TAX_ID:"TEST", PORTAL_INVOICE_IBAN:"DE36"+"0".repeat(18),
  };
  const saved = Object.keys(env).map(key => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, env);
  const db = await connect("memory://");
  const app = Fastify();
  t.after(async () => { await app.close(); await db.close(); });
  const external = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("No external requests in invoice tests");
  });

  const files = new Map<string, { step: string; version: string; message?: string }>();
  const cases: CaseApi = async <T>(req: FastifyRequest, path: string) => {
    const actor = actors[req.headers["x-test-actor"] as keyof typeof actors];
    if (!actor) throw Object.assign(new Error("No session"), { statusCode: 401 });
    const [id, tenant_id, role] = actor;
    if (path === "/me") return { user: { id, tenant_id, generic_role: role } } as T;
    const caseId = path.replace(/^\/cases\//, "");
    const current = files.get(caseId);
    assert.ok(current, path);
    return {
      case: { id: caseId, scope_sent_message: current.message, process: { step: current.step }, reports: [{ id: current.version }] },
      viewer: { id, tenant_id, case_role: role },
    } as T;
  };
  // Match the portal's validation error mapping while exposing unexpected server failures.
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "Invalid input" });
    return reply.send(err);
  });
  assessorRoutes(app, db, cases);
  feeRoutes(app, db, cases);
  function client(actor?: keyof typeof actors, language: "de" | "en" = "de") {
    const headers = { "x-portal-language": language, ...(actor && { "x-test-actor": actor }) };
    return {
      get: (path: string) => app.inject({ method: "GET", url: "/api/assessment/" + path, headers }),
      post: (path: string, payload: object) => app.inject({
        method: "POST", url: "/api/assessment/" + path, headers, payload,
      }),
    };
  }
  const { get, post } = client("customer");
  const admin = client("admin");
  const book = "invoices/receipt";
  const access = (id:string) => ({case_id:id,case_role:"senior",report_id:"V1",tenant_id:"A"});
  const trail = (id:string) => combineAudit(db,id,{tenant_id:"A",role:"senior_assessor"},{access:access(id),events:[]});
  await t.test("audit requires matching authenticated staff scope before querying any local facts", async () => {
    let queries=0;
    const empty = { async rows<T>() { queries++; return [] as T[] } };
    const id="3PA-2026-898";
    for (const mismatch of [{case_role:"customer"},{case_role:"junior"},{tenant_id:"B"},{case_id:"3PA-2026-001"}]) {
      await assert.rejects(combineAudit(empty,id,{tenant_id:"A",role:"senior_assessor"},{access:{...access(id),...mismatch},events:[]}));
    }
    assert.equal(queries,0);
  });

  async function setup(id: string) {
    const pdf = Buffer.from("%PDF-1.7\nTest report " + id + "\n%%EOF");
    const current = { step: "bericht_uebermittelt", version: "V1", message:"" };
    files.set(id, current);
    await db.rows(
      "INSERT INTO portal_report(case_id, report_id, pdf, fingerprint, anchored) VALUES ($1,'V1',$2,$3,now())",
      [id, pdf, digest(pdf)],
    );
    const invoice = "invoice/" + id, fee = "fee/" + id, report = "report/" + id;
    const initial = await get(fee);
    assert.equal(initial.statusCode, 200);
    const { state, quote, invoice: existing } = initial.json();
    assert.equal(state, "open");
    assert.equal(existing, null);
    assert.match(quote.quoteId, /^[0-9a-f]{64}$/);
    assert.equal(quote.taxCents, 1901);
    assert.equal(quote.totalCents, totalCents);
    const body = { ...customer, quoteId: quote.quoteId };
    return { current, invoice, file: invoice + "/pdf", fee, report, body, pdf };
  }

  await t.test("only the current delivered and anchored version can be invoiced, at the agreed price", async () => {
    const id = "3PA-2026-801";
    const { current, invoice, file, body, report } = await setup(id);
    assert.equal((await get(report)).statusCode, 402);
    assert.equal((await get(file)).statusCode, 403);
    current.step = "freigegeben";
    assert.equal((await post(invoice, body)).statusCode, 404);
    current.step = "bericht_uebermittelt";
    await db.rows("UPDATE portal_report SET anchored=NULL WHERE case_id=$1", [id]);
    assert.equal((await post(invoice, body)).statusCode, 409);
    await db.rows("UPDATE portal_report SET anchored=now() WHERE case_id=$1", [id]);
    current.version = "V2";
    assert.equal((await post(invoice, body)).statusCode, 403);
    current.version = "V1";
    assert.equal((await post(invoice, { ...body, pdfConsent: false })).statusCode, 400);
    assert.equal((await post(invoice, { ...body, totalCents: 1 })).statusCode, 400);
    assert.equal((await post(invoice, { ...body, quoteId: "0".repeat(64) })).statusCode, 409);
    assert.equal((await client("senior").post(invoice, body)).statusCode, 403);
    assert.equal((await client().post(invoice, body)).statusCode, 401);
    assert.deepEqual(await db.rows("SELECT number FROM portal_invoice WHERE case_id=$1", [id]), []);
  });

  await t.test("retrying a purchase preserves one immutable invoice PDF for that buyer and tenant", async () => {
    const id = "3PA-2026-802";
    const { invoice, body, file, fee, report } = await setup(id);
    const en = client("customer", "en");
    const [first, retry] = await Promise.all([en.post(invoice, body), en.post(invoice, body)]);
    assert.equal(first.statusCode, 200);
    assert.equal(retry.statusCode, 200);
    const issued = first.json();
    assert.deepEqual(retry.json(), issued);
    assert.match(issued.number, /^TEST-\d{4}-\d{6,}$/);
    assert.deepEqual(issued, { number: issued.number, dueDate: issued.dueDate, totalCents, test: true, paid: false });
    const status = (await get(fee)).json();
    assert.equal(status.state, "invoice");
    assert.deepEqual(status.invoice, issued);
    assert.equal((await get(report)).statusCode, 402);
    const pdf = await get(file);
    assert.equal(pdf.statusCode, 200);
    assert.equal(pdf.headers["content-type"], "application/pdf");
    assert.match(String(pdf.headers["cache-control"]), /no-store/);
    assert.ok(String(pdf.headers["content-disposition"]).includes(issued.number + ".pdf"));
    assert.equal(pdf.rawPayload.toString("ascii", 0, 5), "%PDF-");
    assert.ok(pdf.rawPayload.includes("Test invoice " + issued.number));
    const invoices = await db.rows(
      "SELECT due_date::text AS due, due_date-(issued_at AT TIME ZONE 'Europe/Berlin')::date AS days, " +
      "pdf_hash, customer_name FROM portal_invoice WHERE case_id=$1", [id]);
    assert.deepEqual(invoices, [{ due: issued.dueDate, days: 14, pdf_hash: digest(pdf.rawPayload), customer_name: body.name }]);
    assert.deepEqual((await post(invoice, { ...body, name: "Changed after issue" })).json(), issued);
    assert.deepEqual((await get(file)).rawPayload, pdf.rawPayload);

    assert.equal((await client().get(file)).statusCode, 401);
    for (const actor of ["other", "foreign", "senior", "admin"] as const) {
      assert.equal((await client(actor).get(file)).statusCode, 403, actor);
      assert.equal((await client(actor).post(invoice, body)).statusCode, 403, actor);
    }
    for (const actor of ["other", "foreign"] as const)
      assert.equal((await client(actor).get(fee)).statusCode, 403, actor);
    await db.rows("UPDATE portal_invoice SET pdf=$2 WHERE number=$1", [issued.number, Buffer.from("corrupt")]);
    assert.equal((await get(file)).statusCode, 503);
  });

  await t.test("knowing the number does not grant access or allow self-confirmation or cross-tenant settlement", async () => {
    const { invoice, body, report } = await setup("3PA-2026-803");
    const { number } = (await post(invoice, body)).json();
    const search = "invoices?number=" + number;
    const arrived = receipt(number, "TEST-REF-803");
    assert.equal((await client().get(search)).statusCode, 401);
    assert.equal((await client().post(book, arrived)).statusCode, 401);
    for (const actor of ["customer", "other", "senior"] as const) {
      assert.equal((await client(actor).get(search)).statusCode, 403, actor);
      assert.equal((await client(actor).post(book, arrived)).statusCode, 403, actor);
    }
    assert.deepEqual((await client("foreignAdmin").get(search)).json(), []);
    assert.equal((await client("foreignAdmin").post(book, arrived)).statusCode, 404);
    assert.equal((await client("ownAdmin").post(book, arrived)).statusCode, 403);
    assert.equal((await admin.post(book, { number })).statusCode, 400);
    assert.equal((await admin.post(book, { ...arrived, verified: false })).statusCode, 400);
    assert.equal((await admin.post(book, { ...arrived, amountCents: totalCents - 1 })).statusCode, 409);
    assert.equal((await admin.post(book, { ...arrived, received: "1900-01-01" })).statusCode, 409);
    assert.equal((await admin.post(book, { ...arrived, received: "2999-01-01" })).statusCode, 400);
    assert.equal((await get(report)).statusCode, 402);
    assert.deepEqual(await db.rows("SELECT number FROM portal_invoice_receipt WHERE number=$1", [number]), []);
  });

  await t.test("one verified receipt unlocks only the buyer's original report, only in test mode", async () => {
    const id = "3PA-2026-804";
    const { invoice, body, report, fee, pdf, current } = await setup(id);
    const issued = (await post(invoice, body)).json();
    const number = issued.number;
    const arrived = receipt(number, "TEST-REF-804");
    const list = async () => (await admin.get("invoices")).json().map((i: { number: string }) => i.number);
    assert.ok((await list()).includes(number));
    const attempts = await Promise.all([admin.post(book, arrived), admin.post(book, arrived)]);
    assert.deepEqual(attempts.map(r => r.statusCode).sort(), [200, 409]);
    assert.deepEqual(attempts.find(r => r.statusCode === 200)!.json(), { number, paid: true });
    assert.equal((await admin.post(book, receipt(number, "TEST-OTHER-804"))).statusCode, 409);
    assert.ok(!(await list()).includes(number));
    const [found] = (await admin.get("invoices?number=" + number)).json();
    assert.equal(found.paidOn, arrived.received);
    assert.equal(found.caseId, id);
    assert.equal(found.totalCents, totalCents);
    assert.equal(found.customerName, body.name);
    assert.deepEqual(await db.rows(
      "SELECT recorded_by, amount_cents FROM portal_invoice_receipt WHERE number=$1", [number]),
      [{ recorded_by: "bookkeeper", amount_cents: totalCents }]);
    const status = (await get(fee)).json();
    assert.equal(status.state, "paid");
    assert.deepEqual(status.invoice, { ...issued, paid: true });
    current.step = "abgeschlossen";
    const download = await get(report);
    assert.equal(download.statusCode, 200);
    assert.equal(download.headers["content-type"], "application/pdf");
    assert.equal(digest(download.rawPayload), digest(pdf));
    // inject resolves when bytes arrive, before onResponse necessarily commits.
    let audit=await trail(id);
    const deadline=Date.now()+3000;
    while(!audit.events.some(e=>e.action==="portal.pdf.sent") && Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,20));
      audit=await trail(id);
    }
    assert.deepEqual(audit.events.map(e=>e.action),["portal.pdf.created","portal.anchor.confirmed",
      "portal.invoice.issued","portal.invoice.paid","portal.pdf.requested","portal.pdf.sent"]);
    assert.doesNotMatch(JSON.stringify(audit),/Testfirma|Buchung|bookkeeper|buyer|TEST-|bank_reference|gross_cents|fingerprint|signed_at/);
    await assert.rejects(db.rows("DELETE FROM portal_report_access WHERE case_id=$1",[id]));
    for (const actor of ["other", "foreign"] as const)
      assert.equal((await client(actor).get(report)).statusCode, 402, actor);

    const other = await setup("3PA-2026-805");
    const different = (await post(other.invoice, other.body)).json();
    const duplicate = receipt(different.number, " test-ref- 804 ");
    assert.equal((await admin.post(book, duplicate)).statusCode, 409);
    assert.equal((await get(other.report)).statusCode, 402);
    process.env.PORTAL_INVOICE_MODE = "off";
    try {
      assert.equal((await get(fee)).json().invoice.paid, false);
      assert.equal((await post(invoice, body)).json().paid, false);
      assert.equal((await get(report)).statusCode, 402);
      assert.equal((await admin.post(book, receipt(different.number, "TEST-REF-805"))).statusCode, 409);
    } finally {
      process.env.PORTAL_INVOICE_MODE = env.PORTAL_INVOICE_MODE;
    }
    current.version = "V2";
    assert.equal((await get(report)).statusCode, 409);
    current.version = "V1";
    const replaced = Buffer.from("%PDF-1.7\nChanged report\n%%EOF");
    await db.rows("UPDATE portal_report SET pdf=$2 WHERE case_id=$1", [id, replaced]);
    assert.equal((await get(report)).statusCode, 409);
    await db.rows("UPDATE portal_report SET fingerprint=$2 WHERE case_id=$1", [id, digest(replaced)]);
    assert.equal((await get(report)).statusCode, 402);
  });

  await t.test("invoice and signed or paid Cardano paths exclude each other before any network call", async () => {
    const { invoice, body, fee } = await setup("3PA-2026-806");
    assert.equal((await post(invoice, body)).statusCode, 200);
    assert.equal((await get(fee)).json().cardano, false);
    assert.equal((await post(fee + "/plan", {})).statusCode, 409);
    assert.equal((await post(fee + "/witness", {})).statusCode, 409);

    for (const [id, paid] of [["3PA-2026-807", false], ["3PA-2026-808", true]] as const) {
      const transfer = await setup(id);
      await db.rows(
        "INSERT INTO portal_fee(case_id,payer,lovelace,hash,unsigned,signed,signed_at,paid) " +
        "VALUES ($1,'fixture','1000000',$2,'fixture','signed',now(),CASE WHEN $3 THEN now() END)",
        [id, digest(transfer.pdf), paid]);
      assert.equal((await post(transfer.invoice, transfer.body)).statusCode, 409);
      assert.deepEqual(await db.rows("SELECT number FROM portal_invoice WHERE case_id=$1", [id]), []);
      assert.deepEqual((await trail(id)).events.map(e=>e.action),["portal.pdf.created","portal.anchor.confirmed",
        "portal.fee.signed",...(paid?["portal.fee.paid"]:[])]);
    }
    assert.equal(external.mock.callCount(), 0);
  });

  await t.test("audit merges UTC microseconds across both sources without moving equal-time actions", async () => {
    const id="3PA-2026-899";
    await setup(id);
    const at = (us:string) => "2026-12-11T12:00:00."+us+"Z";
    await db.rows("UPDATE portal_report SET created=$2,signed_at=$3,anchored=$4 WHERE case_id=$1",
      [id,at('000111'),at('000210'),at('000290')]);
    const event={at:at('000190'),actor:1,role:"senior"};
    const result=await combineAudit(db,id,{}, {access:access(id), events:[
      {...event,action:"gate.previewed"},{...event,action:"review.decided"},
      {...event,at:at('000290'),action:"process.report_delivered"},
    ]});
    assert.deepEqual(result.events.map(e=>e.action),["portal.pdf.created","gate.previewed","review.decided",
      "portal.anchor.signed","portal.anchor.confirmed","process.report_delivered"]);
  });

  await t.test("EUR billing requires the fee from the accepted offer and forbids test ADA", async () => {
    process.env.PORTAL_INVOICE_MODE="live";
    try {
      const id="3PA-2026-809";
      const { invoice,body,file,report,fee }=await setup(id);
      const record=files.get(id)!;
      assert.equal((await get(fee)).json().cardano,false);
      assert.equal((await post(fee+"/plan",{})).statusCode,409);
      assert.equal((await post(invoice,body)).statusCode,409);
      record.message="Honorar: 22.00 EUR (Rechnung)";
      assert.equal((await post(invoice,body)).statusCode,409);
      record.message="Honorar: 119.04 EUR (Testrechnung) / 1 tADA (Preprod)";
      assert.equal((await post(invoice,body)).statusCode,409);
      record.message="Ihr Angebot\n\nHonorar: 119.04 EUR (Rechnung)";
      const issue=await post(invoice,body);
      assert.equal(issue.statusCode,200);
      const number=issue.json().number;
      assert.match(number,/^XP-\d{4}-\d{6}$/);
      assert.equal((await get(file)).statusCode,200);
      assert.equal((await get(report)).statusCode,402);
      assert.equal((await admin.post(book,receipt(number,"FICTIONAL-809"))).statusCode,200);
      assert.equal((await get(report)).statusCode,200);
      assert.equal(external.mock.callCount(),0);
    } finally {process.env.PORTAL_INVOICE_MODE=env.PORTAL_INVOICE_MODE}
  });
});
