import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import { test } from "node:test";
import Fastify from "fastify";
import { assessorRoutes, type CaseApi } from "../server/assessor.ts";
import { connect } from "../server/db.ts";
import { makeReport } from "../server/report.ts";
import { profile, type CaseView } from "../shared/model.ts";

// Inspect the text drawn by PDFKit, not just the document's metadata.
// These reports use the built-in Helvetica fonts and hex-encoded TJ runs.
function reportText(pdf: Buffer) {
  const streams = pdf.toString("latin1").matchAll(/\bstream\r?\n([\s\S]*?)\r?\nendstream/g);
  const runs: string[] = [];
  for (const stream of streams) {
    const operators = inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1");
    for (const run of operators.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      const codes = [...run[1].matchAll(/<([a-f0-9]+)>/gi)].map(m => m[1]).join("");
      runs.push(Buffer.from(codes, "hex").toString("latin1"));
    }
  }
  return runs.join(" ").replace(/\s+/g, " ");
}

test("the first release selects the report language and protects the PDF on repeat requests", async t => {
  const db = await connect("memory://");
  const app = Fastify();
  t.after(async () => { await app.close(); await db.close(); });
  const result = {
    question: "Gibt es für die geprüfte Organisation verbindliche, freigegebene Regeln zur Informationssicherheit?",
    fulfillment: "teilweise erfüllt",
    finding: "Regeln liegen vor",
    rationale: "Originaltext der Bewertung",
    evidence_reference: "Nachweis A",
    knowledge_reference: "Schulung 4",
    recommendation: "Kontrolltermin festlegen",
    source_quotes: [{ label: "Richtlinie.pdf", quote: "Offen" }],
  };
  const report = {
    id: "R-001",
    senior_approved_at: "2026-03-15T12:00:00Z",
    scope: "Ungeänderter Kundenumfang",
    criteria_snapshot: [{ id: "K-01", title: "Informationssicherheit und Zuständigkeiten" }],
    reviews: { "K-01": { fulfillment: result.fulfillment, question_results: [result] } },
  };
  const cases: CaseApi = async <T>(_req: unknown, path: string) => ({
    case: { id: path.split("/").at(-1), process: { step: "freigegeben" }, reports: [report], revision: 1 },
    viewer: { case_role: "senior" },
  }) as T;
  // Model two requests that observed the same empty slot before the first
  // PDF was inserted. The second writer must not overwrite those bytes.
  let staleRead = false;
  assessorRoutes(app, {
    ...db,
    async rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      if (staleRead && sql.startsWith("SELECT * FROM portal_report")) {
        staleRead = false;
        return [];
      }
      return db.rows<T>(sql, params);
    },
  }, cases);
  const post = (id: string, lang?: string) => app.inject({
    method: "POST", url: "/api/assessment/release/" + id,
    headers: lang === undefined ? {} : { "X-Portal-Language": lang },
  });
  const get = (id: string, lang: string) => app.inject({
    method: "GET", url: "/api/assessment/report/" + id, headers: { "X-Portal-Language": lang },
  });
  const id = "3PA-2026-123";
  const first = await post(id, "en");
  assert.equal(first.statusCode, 200);
  const pdf = await get(id, "de");
  assert.equal(pdf.statusCode, 200);
  const text = reportText(pdf.rawPayload);
  for (const fragment of [
    "Assessment report", "15 March 2026", "Information security and responsibilities", "Partially met",
    "Does the organisation under review have approved, mandatory information security rules?",
    "Regeln liegen vor", "Originaltext der Bewertung", "Evidence: Nachweis A", "Source: Schulung 4",
    "Recommendation: Kontrolltermin festlegen", "Richtlinie.pdf", "Offen", "Ungeänderter Kundenumfang",
  ]) assert.ok(text.includes(fragment), fragment);
  assert.doesNotMatch(text, /Prüfbericht|teilweise erfüllt|Gibt es für/);
  const hash = createHash("sha256").update(pdf.rawPayload).digest("hex");
  assert.equal(first.json().report.fingerprint, hash);
  const again = await post(id, "de");
  assert.equal(again.json().report.fingerprint, hash);
  staleRead = true;
  const concurrent = await post(id, "de");
  assert.equal(staleRead, false);
  assert.equal(concurrent.json().report.fingerprint, hash);
  assert.deepEqual((await get(id, "en")).rawPayload, pdf.rawPayload);

  for (const [other, lang] of [["3PA-2026-124", undefined], ["3PA-2026-125", "en-invalid"]] as const) {
    assert.equal((await post(other, lang)).statusCode, 200);
    const german = reportText((await get(other, "en")).rawPayload);
    assert.ok(german.includes("Prüfbericht"));
    assert.ok(german.includes(result.question));
    assert.ok(german.includes("Fundstelle: Schulung 4"));
  }
});

test("English local profile PDFs keep free-text answers and evidence verbatim", async () => {
  const c: CaseView = {
    id: "local", name: "Local report", status: "submitted", revision: 1, profile,
    answers: Object.fromEntries(profile.questions.map(q => [q.id, {
      choice: "Umgesetzt", note: "Originalnotiz", marked: false, evidence: { name: "Beleg.pdf", text: "Berechtigungen" },
    }])),
    reviews: {}, senior: "Senior", reference: "ref", chain: {}, digest: null, released: null,
  };
  const pdf = await makeReport(c, {
    mfa: { rating: "Erfüllt", finding: "Eins", recommendation: "Weiter" },
    review: { rating: "Offen", finding: "Zwei", recommendation: "Nachweis anfordern" },
  }, "2026-03-15T12:00:00Z", "en");
  const text = reportText(pdf);
  for (const fragment of [
    "How do you secure sign-in to administrator accounts?", "How do you check who still needs administrator privileges?",
    "Implemented", "Permissions", "Originalnotiz", "Berechtigungen", "Beleg.pdf", "Nachweis anfordern",
  ]) assert.ok(text.includes(fragment), fragment);
});
