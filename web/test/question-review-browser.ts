import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// Two answers in one criterion must keep their own evidence, citations and judgement.
const origin = process.env.PORTAL_TEST_ORIGIN!;
const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true });
try {
  const page = await browser.newPage();
  const id = "3PA-2026-014";
  const first = "K-01-Q1", second = "K-01-Q2";
  const criterion = { id: "K-01", title: "Organisation", subquestions: [
    { id: first, question: "Wer gibt die Richtlinie frei?" }, { id: second, question: "Wer ist verantwortlich?" },
  ] };
  let revision = 6;
  const questionReviews: Record<string, object> = {};
  const decisions: string[] = [];
  let releaseView=false,releaseWrites=0;
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const input = route.request().postDataJSON();
    if (path === "/api/me") return route.fulfill({ json: { existingCases: true, id: "senior", role: "senior" } });
    if (path.endsWith("/methods")) return route.fulfill({ json: { existingCases: true } });
    if (path.endsWith("/memberships")) return route.fulfill({ json: [{ tenant_id: "tenant_test", role: "senior_assessor" }] });
    if(path.includes("/release/")){
      if(route.request().method()!=="GET")releaseWrites++;
      return route.fulfill({json:{report:null}});
    }
    if (path.endsWith("/assistant/K-01")) {
      assert.equal(input.mode, "context");
      const n = input.question_id === first ? 1 : 2;
      return route.fulfill({ json: { sources: [{ id: n, source_title: "Testquelle", ref: "Abschnitt " + n, page: n, body: "Auszug " + n }] } });
    }
    if (path.endsWith("/reviews")) {
      const n = decisions.length + 1;
      assert.equal(input.expected_revision, revision++);
      assert.equal(input.question_id, n === 1 ? first : second);
      assert.equal(input.source_id, n);
      assert.deepEqual(input.citation_confirmation, n === 1 ? { run_id: "run-test", keys: ["B1"] } : null);
      assert.equal(input.data.finding, "Befund " + n);
      decisions.push(input.question_id);
      questionReviews[input.question_id] = { ...input.data, scope_version: 1 };
    }
    return route.fulfill({ json: { viewer: { id: "senior", case_role: "senior" }, case: { id, revision, scope_version: 1, process: { step: releaseView?"senior_pruefung":"bewertung" },
      ...(releaseView?{third_party:{intake:{"P0.10":"SOLO_DEV"},legal_form:"SOLE_PROPRIETOR",triage:{min_evidence_level:2}}}:{}),
      criteria: [criterion], question_reviews: questionReviews,
      ai_evaluations: { "K-01": { scope_version: 1, stale: false, run_id: "run-test", missing_training_refs: [second], questions: [
        { id: first, observation: "Freigabe im vorliegenden Protokoll dokumentiert.", citations: [{ key: "B1", ref: "Protokoll Abschnitt 2" }] },
      ] } },
      evidence: [{ id: "E-0000001", name: "Leitlinie.pdf", question_ids: [first] }],
      tasks: [{ id: "T-1", criterion_id: criterion.id, status: "eingereicht", sub_answers: {
        [first]: { answer: "Ja", note: "Geschäftsleitung" }, [second]: { answer: "Unbekannt", note: "Benennung offen" },
      } }], reviews: decisions.length === 2 ? { "K-01": { scope_version: 1, state: "freigegeben", fulfillment: "nicht ausreichend beurteilbar", finding: "Befund 1 und Befund 2", rationale: "Auswertung" } } : {},
    } } });
  });
  await page.goto(origin + "/?fall=" + id);
  for (const n of [1, 2]) {
    if (n === 2) await page.locator(".review-toggle").nth(1).click();
    const sheet = page.locator(".assessment-question:visible");
    await sheet.locator("section").first().getByText(n === 1 ? "Geschäftsleitung" : "Benennung offen", { exact: true }).waitFor();
    assert.equal(await sheet.getByText("Leitlinie.pdf").count(), n === 1 ? 1 : 0);
    assert.equal(await sheet.getByText("Protokoll Abschnitt 2", { exact: true }).count(), n === 1 ? 1 : 0);
    if (n === 1) await sheet.getByRole("checkbox", { name: /Protokoll Abschnitt 2/ }).check();
    else assert.equal(await sheet.getByText(/TÜV-Zitat/).count(),0);
    await sheet.getByText("Auszug " + n, { exact: true }).waitFor();
    await sheet.getByRole("button", { name: "Im Bericht zitieren" }).click();
    await sheet.getByLabel("Ergebnis", { exact: true }).selectOption("nicht ausreichend beurteilbar");
    await sheet.getByLabel("Feststellung", { exact: true }).fill("Befund " + n);
    await sheet.getByLabel("Begründung", { exact: true }).fill("Weitere Unterlagen fehlen.");
    await page.locator(".desk-actions").getByRole("button", { name: "Bewertung speichern" }).click();
    await sheet.getByText("Bewertung gespeichert.", { exact: true }).waitFor();
  }
  await page.getByRole("button", { name: "Zum Bericht" }).click();
  await page.getByRole("button", { name: "Berichtsentwurf erstellen" }).waitFor();
  assert.deepEqual(decisions, [first, second]);
  releaseView=true;
  await page.reload();
  await page.getByRole("button",{name:"Bericht",exact:true}).click();
  const action=page.locator(".desk-actions").getByRole("button",{name:"Bericht freigeben"});
  await action.waitFor();
  const box=await action.boundingBox();
  const tabs=await page.locator(".desk-tabs").boundingBox();
  assert.ok(box&&tabs&&box.x>=tabs.x+tabs.width&&Math.abs(box.y-tabs.y)<12);
  assert.equal(await page.locator("dialog").count(),0);
  await action.click();
  const dialog=page.getByRole("dialog");
  await dialog.getByText(/Keine Cardano-Wallet/).waitFor();
  assert.equal(await dialog.getByRole("button",{name:"Freigeben und signieren"}).isDisabled(),true);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state:"hidden"});
  await page.setViewportSize({width:320,height:780});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(releaseWrites,0);
  console.log("Zwei Einzelbewertungen mit getrennten Nachweisen und Fundstellen bis zum Bericht.");
} finally {
  await browser.close();
}
