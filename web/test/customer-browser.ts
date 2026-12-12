import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = process.env.PORTAL_TEST_ORIGIN!;
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH,
  headless: true,
});
const page = await browser.newPage();
const tenant = "tenant_test",
  id = "3PA-2026-011";
const question = "Gibt es für die geprüfte Organisation verbindliche, freigegebene Regeln zur Informationssicherheit?";
const translated = "Does the organisation under review have approved, mandatory information security rules?";
let answers: Record<string, { answer: string; note: string }> = {};
let revision = 3;
let active = true;
let prepared = true;
let needsContact = true;
function record() {
  return {
    viewer: { id: "customer", case_role: "customer" },
    case: {
      id,
      client: "Testunternehmen",
      revision,
      pilot_ack: { customer: { at: "2026-12-11" } },
      process: { label: "Erhebung", step: needsContact ? "beteiligte" : "erhebung" },
      questionnaire_prepared: prepared,
      scope_review_status: prepared ? "zur_kundenpruefung" : "fachlich_freigegeben",
      participant_suggestions: [{name:"Testkontakt", role:"Leitung", email:"test@example.org", phone:"01234567"}],
      scope: "Berechtigungen im vereinbarten System",
      criteria: prepared ? [] : [
        {
          id: "K-01",
          title: "Authentisierung",
          subquestions: [
            { id: "K-01-Q1", question },
            { id: "K-01-Q2", question: "Sind Ausnahmen dokumentiert?" },
          ],
        },
      ],
      tasks: prepared ? [] : [
        {
          id: "T-K-01",
          criterion_id: "K-01",
          status: active ? "veröffentlicht" : "eingereicht",
          sub_answers: answers,
        },
      ],
    },
  };
}
try {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path === "/api/projekte" && url.searchParams.get("unread") === "company")
      return route.fulfill({ json: { unread: true } });
    if (path === "/api/assessment/fee/" + id)
      return route.fulfill({ json: { enabled: true, ada: 1000, state: "open" } });
    if (path === "/api/auth/methods")
      return route.fulfill({ json: { existingCases: true } });
    if (path === "/api/me")
      return route.fulfill({
        json: {
          existingCases: true,
          name: "Kontakt",
          id: "customer",
          role: "customer",
        },
      });
    if (path === "/api/assessment/memberships")
      return route.fulfill({ json: [{ tenant_id: tenant, role: "customer" }] });
    if (path.endsWith("/name-participants") || path.endsWith("/confirm-customer")) {
      const data = route.request().postDataJSON();
      assert.equal(data.expected_revision, revision++);
      if (path.endsWith("/name-participants")) {
        assert.equal(data.participants[0].name, "Testkontakt");
        needsContact = false;
      } else {
        assert.equal(needsContact, false);
        prepared = false;
      }
    }
    if (path.endsWith("/draft") || path.endsWith("/submit")) {
      const d = route.request().postDataJSON();
      assert.equal(d.expected_revision, revision);
      revision++;
      if (path.endsWith("/draft")) answers = { ...answers, ...d.answers };
      else active = false;
    }
    await route.fulfill({ json: record() });
  });
  await page.goto(origin + "/?fall=" + id);
  await page.getByLabel("Meine Angaben und die beschriebenen Grenzen stimmen").check();
  await page.getByRole("button", { name: "Angaben bestätigen und starten" }).click();
  await page.getByRole("heading", { name: question }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Prüfarbeitsplatz öffnen" }).count(),
    0,
  );
  await page.locator(".xp-person").click();
  await page.getByRole("button", {name:"English",exact:true}).click();
  await page.getByRole("button", {name:"Dark",exact:true}).click();
  await page.keyboard.press("Escape");
  await page.getByRole("heading", {name:translated}).waitFor({timeout:4000});
  await page.getByRole("link", {name:"Messages · New application"}).waitFor({timeout:4000});
  assert.equal(await page.locator("html").getAttribute("lang"),"en");
  assert.equal(await page.locator("html").getAttribute("data-theme"),"dark");
  assert.equal(await page.locator(".xp-role").innerText(),"Company");
  await page.getByRole("button",{name:/^A\s+Yes$/}).waitFor({timeout:4000});
  await page.locator(".xp-person").click();
  await page.getByRole("button", {name:"Deutsch",exact:true}).click();
  await page.keyboard.press("Escape");
  await page.getByRole("heading", { name: question }).waitFor();
  await page.getByRole("button", { name: /^A\s+Ja$/ }).click();
  await page.getByLabel("Erläuterung").fill("Für die Administratoren aktiv.");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page
    .getByRole("heading", { name: "Sind Ausnahmen dokumentiert?" })
    .waitFor();
  assert.equal(answers["K-01-Q1"].note, "Für die Administratoren aktiv.");
  await page.reload();
  await page.getByRole("button", { name: "Fortsetzen", exact: true }).click();
  await page
    .getByRole("heading", { name: "Sind Ausnahmen dokumentiert?" })
    .waitFor();
  await page.getByRole("button", { name: /^A\s+Ja$/ }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("heading", { name: "Ihre Antworten prüfen" }).waitFor();
  await page.getByRole("button", { name: "Antworten einreichen" }).click();
  await page.getByText("Antworten eingereicht.", { exact: true }).waitFor();
  assert.equal(active, false);
  console.log(
    "Bestandsfragebogen: Kunde bleibt im Kundenbereich, speichert, setzt fort und reicht ein.",
  );
} finally {
  await browser.close();
}
