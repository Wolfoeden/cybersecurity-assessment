import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = process.env.PORTAL_TEST_ORIGIN!;
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH,
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
const id = "3PA-2026-011";
let state = "entwurf";
let revision = 4;
const writes: string[] = [];
function record() {
  return {
    viewer: { id: "senior", case_role: "senior" },
    case: {
      id,
      client: "Testunternehmen",
      revision,
      scope_review_status: state,
      process: {
        step: "auftrag_eingegangen",
        team: { senior: "Senior Assessor" },
      },
      intake_input: {
        requested_goals: "27001 Audit\nLieferantenbewertung",
        customer_objective: "Berechtigungen im Kundenportal prüfen",
      },
      criteria: [
        {
          id: "K-01",
          title: "Authentisierung",
          subquestions: [{ id: "K-01-Q1", question: "Ist MFA aktiv?" }],
        },
      ],
      tasks: [{ id: "T-01", criterion_id: "K-01", status: "Entwurf" }],
    },
  };
}
try {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname,
      method = route.request().method();
    if (method === "POST") writes.push(path);
    if (path === "/api/auth/methods")
      return route.fulfill({ json: { existingCases: true } });
    if (path === "/api/me")
      return route.fulfill({
        json: {
          existingCases: true,
          name: "Prüfperson",
          id: "senior",
          role: "senior",
        },
      });
    if (path === "/api/assessment/memberships")
      return route.fulfill({
        json: [{ tenant_id: "tenant_test", role: "senior_assessor" }],
      });
    if (path === "/api/assessment/cases") return route.fulfill({ json: [] });
    if (path === "/api/assessment/intake-queue")
      return route.fulfill({ json: [{ id }] });
    if (path === "/api/assessment/offer/" + id) {
      const offer = route.request().postDataJSON();
      assert.equal(offer.scope, "Administratorkonten und MFA im Kundenportal");
      state = "zur_kundenpruefung";
      revision++;
    }
    await route.fulfill({ json: record() });
  });
  await page.goto(origin + "/");
  const queue = page.getByRole("button", {
    name: "Übernehmen und Angebot erstellen",
  });
  await queue.click();
  await page.getByRole("heading", { name: "Prüfumfang und Angebot" }).waitFor();
  await page.getByText(/27001 Audit/).waitFor();
  await page
    .getByLabel("Prüfumfang", { exact: true })
    .fill("Administratorkonten und MFA im Kundenportal");
  await page
    .getByRole("button", { name: "Angebot senden", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Angebot gesendet", exact: true })
    .waitFor();
  assert.deepEqual(writes, [
    "/api/assessment/cases/" + id + "/claim",
    "/api/assessment/offer/" + id,
  ]);
  await page
    .getByRole("navigation", { name: "Fallbereiche" })
    .getByRole("button", { name: "Fragen", exact: true })
    .click();
  await page.getByRole("heading", { name: "Freigegebene Fragen" }).waitFor();
  assert.equal(page.url(), origin + "/?fall=" + id);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    true,
  );
  assert.deepEqual(errors, []);
  console.log(
    "Prüfer: echte API-Textform, Anfrage übernommen, Angebot ohne Teamdialog gesendet, Fragenstatus im selben Fall.",
  );
} finally {
  await browser.close();
}
