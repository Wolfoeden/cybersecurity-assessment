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
let answers: Record<string, { answer: string; note: string }> = {};
let revision = 3;
let active = true;
function record() {
  return {
    viewer: { id: "customer", case_role: "customer" },
    case: {
      id,
      client: "Testunternehmen",
      revision,
      pilot_ack: { customer: { at: "2026-12-11" } },
      process: { label: "Erhebung" },
      scope: "Berechtigungen im vereinbarten System",
      criteria: [
        {
          id: "K-01",
          title: "Authentisierung",
          subquestions: [
            { id: "K-01-Q1", question: "Ist MFA aktiv?" },
            { id: "K-01-Q2", question: "Sind Ausnahmen dokumentiert?" },
          ],
        },
      ],
      tasks: [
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
  await page.getByRole("button", { name: "Fragen beantworten" }).click();
  assert.equal(
    await page.getByRole("button", { name: "Prüfarbeitsplatz öffnen" }).count(),
    0,
  );
  await page.getByRole("button", { name: "Los geht’s" }).click();
  await page.getByRole("heading", { name: "Ist MFA aktiv?" }).waitFor();
  await page.getByRole("button", { name: /^A\s+Ja$/ }).click();
  await page.getByLabel("Erläuterung").fill("Für die Administratoren aktiv.");
  await page.getByRole("button", { name: "Weiter" }).click();
  await page
    .getByRole("heading", { name: "Sind Ausnahmen dokumentiert?" })
    .waitFor();
  assert.equal(answers["K-01-Q1"].note, "Für die Administratoren aktiv.");
  await page.reload();
  await page.getByRole("button", { name: "Fragebogen fortsetzen" }).click();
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
