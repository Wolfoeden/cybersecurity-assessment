import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { invoicePdf, type InvoiceDocument } from "../server/invoice-document.ts";

// Entirely fictitious fixtures. No bank, service or filesystem access.
const sample: InvoiceDocument = {
  number: "TEST-2026-001", caseId: "3PA-TEST-001", language: "de", test: true,
  issued: "2026-12-10", serviceDate: "2026-12-09", dueDate: "2026-12-24",
  seller: {
    name: "Testaussteller GmbH", address: "Beispielweg 10\n00000 Musterhausen",
    taxId: "TEST-ID-000", iban: "DE00000000000000000000",
    bankName: "Testbank", email: "billing@example.org",
  },
  customer: { name: "Beispiel AG", address: "Testweg 3\n00000 Beispielstadt" },
  netCents: 100001, vatBps: 1900, taxCents: 19000, totalCents: 119001, taxNote: "",
};

// Inspect the actual page stream and A4 media box, not the PDF metadata.
async function render(input: InvoiceDocument) {
  const raw = (await invoicePdf(input)).toString("latin1");
  assert.ok(raw.startsWith("%PDF-"));
  assert.equal(raw.match(/\/Type\s*\/Page\b/g)?.length, 1);
  assert.match(raw, /\/MediaBox\s*\[0 0 595\.28 841\.89\]/);
  const runs: string[] = [];
  for (const stream of raw.matchAll(/\bstream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const ops = inflateSync(Buffer.from(stream[1], "latin1")).toString("latin1");
    for (const op of ops.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      const codes = [...op[1].matchAll(/<([a-f0-9]+)>/gi)].map(m => m[1]).join("");
      runs.push(Buffer.from(codes, "hex").toString("latin1"));
    }
  }
  return runs.join(" ").replace(/\s+/g, " ");
}

test("test invoices are clearly identified and do not request payment", async () => {
  const de = await render(sample);
  assert.match(de, /TESTRECHNUNG.*Keine Zahlungsaufforderung/);
  assert.doesNotMatch(de, /Bitte überweisen/);
  assert.ok(de.includes("Informationssicherheits-Assessment inkl. Prüfbericht"));
  assert.ok(de.includes("1.190,01 EUR"));
  assert.ok(de.includes("Umsatzsteuer 19 %"));
  assert.ok(de.includes("09.12.2026"));
  const en = await render({ ...sample, language: "en" });
  assert.match(en, /TEST INVOICE.*No payment requested/);
  assert.doesNotMatch(en, /Please transfer/);
  assert.ok(en.includes("1,190.01 EUR"));
  assert.ok(en.includes("09 Dec 2026"));
  assert.ok(en.includes("VAT 19%"));
});

test("both invoice languages show the transfer reference, contact, amounts and download condition", async () => {
  for (const language of ["de", "en"] as const) {
    const text = await render({ ...sample, language, test: false, taxNote: "Note 000",
      vatBps: 0, taxCents: 0, totalCents: sample.netCents });
    assert.ok(text.includes(language === "de" ? "Bitte überweisen" : "Please transfer"));
    assert.ok(text.includes(language === "de" ? "Nach Zahlungseingang" : "Once payment is received"));
    assert.ok(text.includes(language === "de" ? "0,00 EUR" : "0.00 EUR"));
    for (const value of [
      "DE00 0000 0000 0000 0000 00", "Note 000", sample.caseId, sample.seller.email, sample.seller.taxId,
      sample.seller.bankName, sample.seller.name, sample.customer.name,
    ]) assert.ok(text.includes(value), value);
    assert.equal(text.split(sample.number).length, 3);
  }
});

test("maximum-width input survives wrapping on one A4 page without truncation", async () => {
  const name = "W".repeat(120);
  const address = [28, 55, 54, 80].map(n => "W".repeat(n)).join("\n");
  assert.equal(address.length, 220);
  for (const language of ["de", "en"] as const) {
    const text = await render({
      ...sample, language, taxNote: "W".repeat(150), customer: { name, address },
      seller: {
        ...sample.seller, name, address, bankName: "W".repeat(100),
        taxId: "W".repeat(48), email: "W".repeat(108) + "@example.org",
      },
    });
    assert.equal(text.match(/W/g)?.length, 2 * (120 + 217) + 150 + 100 + 48 + 108);
  }
});

test("inconsistent invoice totals are rejected", async () => {
  await assert.rejects(invoicePdf({ ...sample, totalCents: 0 }), /amounts/);
});
