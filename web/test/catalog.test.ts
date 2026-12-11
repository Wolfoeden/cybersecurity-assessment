import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { options, profile, ratings } from "../shared/model.ts";
import { catalogLabel, englishCatalog } from "../shared/catalogEnglish.ts";

function check(de: string) {
  const en = catalogLabel(de, "en");
  assert.notEqual(en, de, de);
  assert.ok(en.trim(), de);
  assert.doesNotMatch(en, /[äöüß]/iu, de);
  assert.equal(catalogLabel(de, "de"), de);
}

test("all portal profile prompts, samples, guidance, answers and ratings have English labels", () => {
  const original = JSON.stringify(profile);
  [profile.scope, profile.version, ...options, ...ratings].forEach(check);
  for (const q of profile.questions) {
    [q.title, q.topic, q.guidance, q.example, q.source, ...q.points].forEach(check);
    assert.equal(catalogLabel(q.id, "en"), q.id);
  }
  ["Ja", "Teilweise", "Nein", "Nicht anwendbar", "Unbekannt"].forEach(check);
  assert.equal(JSON.stringify(profile), original);
});

test("source versions and unknown strings cannot silently inherit another question's translation", () => {
  const old = "Werden neue Zugriffsrechte für das geprüfte Produkt nach festgelegten Regeln genehmigt?";
  const current = "Genehmigt die zuständige Stelle jedes neue Benutzerkonto für Mitarbeitende oder externe Beschäftigte mit Zugriff auf IT-Systeme im Prüfumfang vor der Aktivierung?";
  check(old);
  check(current);
  assert.notEqual(catalogLabel(old, "en"), catalogLabel(current, "en"));
  for (const text of ["K-02-Q1", old + " Zusatz", "Offen · intern", "27001 Audit · Kunde X", "constructor"]) {
    assert.equal(catalogLabel(text, "en"), text);
  }
  assert.equal(catalogLabel("27001 Audit · Lieferantenbewertung", "en"), "ISO 27001 audit · Supplier assessment");
  assert.equal(catalogLabel(null, "en"), "");
});

test("both ends of the Annex A catalogue have question and evidence wording", () => {
  for (const term of ["Trennung unvereinbarer Tätigkeiten", "Schutz des Betriebs während Prüfungen und Tests"]) {
    check(`Wie ist folgendes Kontrollthema im Prüfumfang umgesetzt und woran lässt sich die Umsetzung prüfen: ${term}?`);
    check(`Anwendbarkeitserklärung und ein aktueller Umsetzungsbeleg zu ${term}`);
  }
  for (const [de, en] of englishCatalog) {
    if (de.endsWith("?")) assert.ok(en.endsWith("?"), de);
    assert.ok(en.trim(), de);
  }
});

// With the case service checked out, point XPORTAL_CATALOG_DIR at its
// lib/nis2/agent folder to verify the exact deployed catalogue revision.
// The standalone portal and its CI never depend on a second checkout.
const apiDirectory = process.env.XPORTAL_CATALOG_DIR;
if (apiDirectory) {
  test("every case-service criterion, question, explanation and evidence prompt has an English version", () => {
    type Criterion = Record<string, string> & { subquestions: Record<string, string>[] };
    const read = (file: string) => JSON.parse(readFileSync(join(apiDirectory, file), "utf8"));
    const criteria: Criterion[] = [
      ...read("template.json").criteria,
      ...read("nis2-catalog.json"),
      ...read("iso-audit-catalog.json"),
    ];
    const ids = new Set<string>();
    for (const c of criteria) {
      for (const field of ["title", "question", "why", "proof", "risk"]) check(c[field]);
      for (const q of c.subquestions) {
        assert.ok(!ids.has(q.id), q.id);
        ids.add(q.id);
        [q.question, q.proof, q.why, q.example].filter(Boolean).forEach(check);
        if (/[a-z]/.test(q.norm_element)) check(q.norm_element);
      }
    }
    assert.equal(criteria.length, 39);
    assert.equal(ids.size, 161);
  });
}
