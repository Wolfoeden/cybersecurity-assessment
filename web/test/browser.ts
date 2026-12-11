import assert from "node:assert/strict";
import { chromium, type BrowserContext, type Page } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
const origin = process.env.PORTAL_TEST_ORIGIN || "http://127.0.0.1:4317";
const account = JSON.parse(
  await readFile(process.env.PORTAL_TEST_ACCOUNT!, "utf8"),
);
const dest = process.env.PORTAL_TEST_OUTPUT!;
await mkdir(dest, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH,
  headless: true,
});
const errors: string[] = [];
async function login(
  role: "customer" | "senior",
  width = 1440,
  shared?: BrowserContext,
) {
  const context =
    shared ??
    (await browser.newContext({
      viewport: { width, height: 960 },
      acceptDownloads: true,
    }));
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin + "/?zugang=bestand&wechsel=1&fall=" + account.id);
  await page.getByLabel("E-Mail", { exact: true }).fill(account[role].email);
  await page
    .getByLabel("Passwort", { exact: true })
    .fill(account[role].password);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  return page;
}
async function downloadAndCheck(p: Page) {
  const wait = p.waitForEvent("download");
  await p.getByRole("link", { name: "Bericht herunterladen" }).click();
  const dl = await wait;
  const pdf = join(dest, "heruntergeladen.pdf");
  await dl.saveAs(pdf);
  const bytes = await readFile(pdf);
  assert(bytes.subarray(0, 5).toString() === "%PDF-");
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const input = p.getByLabel("PDF zum Prüfen auswählen");
  await input.setInputFiles(pdf);
  await p
    .getByRole("heading", { name: "Stimmt überein", exact: true })
    .waitFor();
  const hash = createHash("sha256").update(bytes).digest("hex");
  await p.getByText(hash, { exact: true }).first().waitFor();
  await p.screenshot({ path: join(dest, "bericht.png"), fullPage: true });
  const altered = Buffer.from(bytes);
  altered[12] ^= 1;
  await input.setInputFiles({
    name: "geaendert.pdf",
    mimeType: "application/pdf",
    buffer: altered,
  });
  await p
    .getByRole("heading", { name: "Stimmt nicht überein", exact: true })
    .waitFor();
  assert.equal(writes.length, 0, "Die gewählte Datei muss lokal bleiben.");
  const second = Buffer.from(
    await (
      await p.request.get(origin + "/api/cases/" + account.id + "/report.pdf")
    ).body(),
  );
  assert.deepEqual(second, bytes);
  console.log(
    "Download, identischer Zweitdownload, positiver und negativer lokaler Dateivergleich:",
    hash,
  );
}
try {
  let p = await login("customer");
  if (process.argv.includes("--report-only")) {
    await p
      .getByText("Fingerprint auf Preprod bestätigt", { exact: true })
      .waitFor();
    await downloadAndCheck(p);
  } else {
    await p.getByRole("button", { name: "Prüfumfang bestätigen" }).click();
    await p.getByRole("button", { name: "Los geht’s" }).click();
    const parallelSenior = await login("senior", 1440, p.context());
    await parallelSenior
      .getByRole("heading", { name: "Wartet auf den Kunden" })
      .waitFor();
    await p
      .getByRole("button", { name: /Umgesetzt$/ })
      .first()
      .click();
    await p
      .getByLabel("Erläuterung")
      .fill("Für die Administratorkonten ist MFA im Testsystem aktiviert.");
    await p.getByLabel("Nachweis anfügen").setInputFiles({
      name: "MFA-Testnachweis.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "Synthetischer Richtlinienauszug: Testgruppe Administratoren, MFA verpflichtend, geprüft am 11.12.2026.",
      ),
    });
    await p
      .getByText("MFA-Testnachweis.txt", { exact: false })
      .first()
      .waitFor();
    await p.getByRole("button", { name: "Merken", exact: true }).click();
    await p.getByRole("button", { name: "Später fortsetzen" }).click();
    await p
      .getByRole("heading", { name: "Zwischenstand gespeichert" })
      .waitFor();
    await p.context().close();
    p = await login("customer");
    await p.getByRole("button", { name: "Fortsetzen", exact: true }).click();
    await p.getByRole("button", { name: "Zurück", exact: true }).click();
    await p
      .getByText("MFA-Testnachweis.txt", { exact: false })
      .first()
      .waitFor();
    assert.equal(
      await p
        .getByRole("button", { name: "Gemerkt" })
        .getAttribute("aria-pressed"),
      "true",
    );
    await p.screenshot({ path: join(dest, "fragebogen.png"), fullPage: true });
    await p.getByRole("button", { name: "Weiter" }).click();
    await p.getByRole("button", { name: /Teilweise umgesetzt/i }).click();
    await p
      .getByLabel("Erläuterung")
      .fill(
        "Die monatliche Prüfung ist vorgesehen. Ein Abschlussprotokoll fehlt.",
      );
    await p.getByRole("button", { name: "Weiter" }).click();
    await p.getByRole("button", { name: "Antworten einreichen" }).click();
    await p.getByRole("heading", { name: "Antworten eingereicht" }).waitFor();
    assert.equal(
      (
        await p.request.get(origin + "/api/cases/" + account.id + "/report.pdf")
      ).status(),
      409,
    );
    const senior = await login("senior");
    for (const [topic, rating, finding, recommendation] of [
      [
        "Authentisierung",
        "Erfüllt",
        "Der Nachweis MFA-Testnachweis.txt zeigt die verpflichtende MFA-Richtlinie für die Testgruppe.",
        "Richtlinie bei Änderungen erneut prüfen.",
      ],
      [
        "Berechtigungen",
        "Teilweise erfüllt",
        "Der Kunde beschreibt monatliche Prüfungen. Ein Abschlussprotokoll wurde nicht vorgelegt.",
        "Ein datiertes Ergebnis der nächsten Rechteprüfung nachreichen.",
      ],
    ]) {
      await senior.getByLabel("Bewertung · " + topic).selectOption(rating);
      await senior.getByLabel("Feststellung · " + topic).fill(finding);
      await senior.getByLabel("Empfehlung · " + topic).fill(recommendation);
    }
    await senior
      .getByRole("button", { name: "Bericht verbindlich freigeben" })
      .click();
    await senior
      .getByRole("heading", { name: "Ihr Bericht ist freigegeben" })
      .waitFor();
    await p.reload();
    await downloadAndCheck(p);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  assert(
    await p.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Horizontaler Überlauf",
  );
  await p.screenshot({ path: join(dest, "mobil.png"), fullPage: true });
  assert.deepEqual(errors, []);
  await writeFile(
    join(dest, "browser-ergebnis.json"),
    JSON.stringify(
      {
        caseId: account.id,
        flow: process.argv.includes("--report-only")
          ? "chain-report"
          : "questionnaire-to-download",
        result: "passed",
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
