// Standalone: node --import tsx test/invoice-browser.ts (set BROWSER_PATH if needed).
// Fresh Playwright contexts, loopback assets, in-memory HTTP fixtures and a stub
// wallet only. Server validation and PDF generation are tested in invoices.test.ts.
import assert from "node:assert/strict";
import { chromium, type Page, type Route } from "playwright-core";
import type { Fee, Invoice } from "../src/caseTypes";

const server = process.env.PORTAL_TEST_ORIGIN ? null :
  await (await import("vite")).createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false },
    envFile: false, logLevel: "error",
  });
await server?.listen();
const origin = new URL(process.env.PORTAL_TEST_ORIGIN ?? server!.resolvedUrls!.local[0]);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
const id = "3PA-2026-099", tenant = "tenant_billing", name = "Testbetrieb GmbH";
const hash = "a".repeat(64), number = "TEST-2026-123456";
const address = "Testweg 1\n00000 Musterstadt, DE";
const quote = {
  netCents: 10003, taxCents: 1901, totalCents: 11904, vatBps: 1900, test: true,
  taxNote: "", days: 14, quoteId: "b".repeat(64),
};
type Account = "admin" | "customer" | "senior_assessor";
type Lang = "de" | "en";
const fixture = (): Fee => ({
  enabled: true, cardano: true, state: "open", address: "addr_test_fixture",
  ada: 1000, quote, hash: null, invoice: null,
});
const button = (p: Page, name: string | RegExp) => p.getByRole("button", { name, exact: typeof name === "string" });

async function fits(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const overflows = await page.evaluate(() => {
    const root = document.documentElement;
    return [root, ...document.querySelectorAll<HTMLElement>(".bill, .bill button, .bill input, .bill textarea")]
      .filter(el => el.offsetWidth && (el.getBoundingClientRect().left < -1 ||
        el.getBoundingClientRect().right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 2 && !el.matches("input,textarea")))
      .map(el => [el.tagName, el.className, el.clientWidth, el.scrollWidth]);
  });
  assert.deepEqual(overflows, [], "Horizontal overflow in billing controls");
}

async function download(page: Page, label: string, file: string) {
  const [result] = await Promise.all([page.waitForEvent("download"), button(page, label).click()]);
  assert.equal(result.suggestedFilename(), file);
  assert.equal(await result.failure(), null);
}

async function scenario(browser: Awaited<ReturnType<typeof chromium.launch>>, lang: Lang) {
  const de = lang === "de";
  const t = (german: string, english: string) => de ? german : english;
  const report = t("PDF herunterladen", "Download PDF");
  const pay = t("Überweisen", "Transfer");
  const invoice = t("Testrechnung erstellen", "Create test invoice");
  const errors: string[] = [], posts: string[] = [];
  let fee = fixture();
  const pageFor = async (account: Account, narrow: boolean) => {
    const page = await browser.newPage({
      viewport: narrow ? { width: 390, height: 844 } : { width: 1440, height: 960 },
      serviceWorkers: "block", acceptDownloads: true,
    });
    page.setDefaultTimeout(7500);
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(({ lang, hash }) => {
      localStorage.setItem("portal-language", lang);
      localStorage.setItem("portal-theme", lang === "de" ? "system" : "dark");
      Object.assign(window, { cardano: { isolated: {
        name: "Fixture", async enable() {
          return {
            async getNetworkId() { return Number(sessionStorage.getItem("testNetwork") || 0); },
            async getChangeAddress() { return "fixture-payer"; },
            async signTx(unsigned: string, partial: boolean) { return unsigned === "abcd" && partial ? "cafe" : "invalid"; },
            async submitTx(signed: string) { return signed === "abcdcafe" ? hash : "invalid"; },
          };
        },
      } } });
    }, { lang, hash });
    const serve = async (route: Route) => {
      const request = route.request(), url = new URL(request.url());
      const path = url.pathname;
      if (url.origin !== origin.origin) return route.abort();
      if (!path.startsWith("/api/")) return route.continue();
      const json = (data: unknown) => route.fulfill({ json: data });
      if (path === "/api/auth/methods") return json({ existingCases: true });
      if (path === "/api/me") return json({ existingCases: true, name, id: account, role: account });
      if (path === "/api/projekte") return json({ unread: false });
      const endpoint = path.replace(/^\/api\/assessment/, "");
      if (endpoint === "/memberships" || endpoint === "/staff-memberships")
        return json([{ tenant_id: tenant, role: account }]);
      if (endpoint === "/cases" || endpoint === "/intake-queue") return json([]);
      assert.equal(request.headers()["x-portal-language"], lang);
      assert.equal(request.headers()["x-portal-actor"], account);
      assert.equal(url.searchParams.get("tenant_id"), tenant);
      const post = request.method() === "POST";
      if (post) posts.push(endpoint);
      if (endpoint.startsWith("/invoices")) {
        assert.equal(account, "admin");
        const row = fee.invoice!;
        if (endpoint === "/invoices" && !post) {
          const query = url.searchParams.get("number");
          return json((query ? query === row.number : !row.paid)
            ? [{ ...row, customerName: name, caseId: id, paidOn: row.paid ? "2026-12-10" : null }] : []);
        }
        assert.equal(endpoint, "/invoices/receipt");
        assert.equal(row.paid, false);
        assert.deepEqual(request.postDataJSON(), {
          number, amountCents: quote.totalCents, received: "2026-12-10", bankReference: "TEST-01", verified: true,
        });
        fee = { ...fee, state: "paid", invoice: { ...row, paid: true } };
        return json({ number, paid: true });
      }
      assert.equal(account, "customer");
      if (endpoint === "/cases/" + id) return json({
        viewer: { id: account, case_role: account },
        case: { id, client: name, revision: 1, pilot_ack: { customer: {} },
          process: { step: "bericht_uebermittelt" },
          reports: [{ id: "V1", assessor: "Fixture", scope: "MFA", senior_approved_at: "2026-12-08" }] },
      });
      if (endpoint === "/release/" + id)
        return json({ report: { id: "V1", state: "anchored", fingerprint: "e".repeat(64), hash: "d".repeat(64) } });
      if (endpoint === "/fee/" + id) return json(fee);
      if (endpoint === "/invoice/" + id && post) {
        assert.equal(fee.state, "open");
        assert.deepEqual(request.postDataJSON(), { name, address, pdfConsent: true, quoteId: quote.quoteId });
        const bill: Invoice = { number, dueDate: "2026-12-22", totalCents: quote.totalCents, test: true, paid: false };
        fee = { ...fee, invoice: bill, cardano: false, state: "invoice" };
        return json(bill);
      }
      if (endpoint === "/fee/" + id + "/plan" && post) {
        assert.equal(fee.cardano, true);
        assert.deepEqual(request.postDataJSON(), { address: "fixture-payer" });
        return json({ hash, unsigned: "abcd", signed: null });
      }
      if (endpoint === "/fee/" + id + "/witness" && post) {
        assert.deepEqual(request.postDataJSON(), { hash, witness: "cafe" });
        fee = { ...fee, state: "pending", hash };
        return json({ signed: "abcdcafe" });
      }
      const isBill = endpoint === "/invoice/" + id + "/pdf";
      if (isBill) assert.ok(fee.invoice);
      else {
        assert.equal(endpoint, "/report/" + id);
        assert.equal(fee.state, "paid");
      }
      return route.fulfill({ contentType: "application/pdf", body: "%PDF-1.7\n%%EOF",
        headers: { "Content-Disposition": 'attachment; filename="' + (isBill ? "Invoice" : "Report") + '.pdf"' } });
    };
    await page.route("**/*", route => serve(route).catch(e => {
      errors.push(String(e)); return route.fulfill({ status: 500, json: { error: String(e) } });
    }));
    await page.goto(origin.href + (account === "customer" ? "?bereich=c&fall=" + id : "?bereich=p&liste=1"));
    return page;
  };

  try {
    const customer = await pageFor("customer", !de);
    await button(customer, /IBAN/).click();
    assert.equal(await customer.locator('[name="name"]').inputValue(), name);
    await customer.locator('[name="address"]').fill(address);
    await button(customer, invoice).click();
    assert.deepEqual(posts, [], "Invoice needs PDF consent");
    await customer.locator('[name="pdf"]').check();
    await fits(customer);
    await button(customer, invoice).click();
    await customer.getByText(number, { exact: false }).waitFor();
    await customer.getByText(/Bitte kein Geld überweisen|Do not send money/).waitFor();
    assert.equal(await button(customer, report).count(), 0);
    assert.equal(await button(customer, /Cardano/).count(), 0);
    await download(customer, t("Rechnung herunterladen", "Download invoice"), "Invoice.pdf");
    await customer.reload();
    const refresh = button(customer, t("Status prüfen", "Check status"));
    await refresh.waitFor();
    await fits(customer);
    assert.equal(await button(customer, report).count(), 0);

    const admin = await pageFor("admin", de);
    await admin.locator(".bill-inbox summary").click();
    await button(admin, t("Zahlung abgleichen", "Review payment")).click();
    await admin.locator('[name="amount"]').fill("119");
    await admin.locator('[name="received"]').fill("2026-12-10");
    await admin.locator('[name="reference"]').fill("TEST-01");
    await admin.locator('[name="checked"]').check();
    const confirm = button(admin, t("Zahlung bestätigen und Bericht freischalten", "Confirm payment and unlock report"));
    await confirm.click();
    await admin.getByText(t("Der Betrag muss exakt mit der Rechnung übereinstimmen.", "The amount must match the invoice exactly.")).waitFor();
    await fits(admin);
    assert.deepEqual(posts, ["/invoice/" + id]);
    await admin.locator('[name="amount"]').fill(t("119,04", "119.04"));
    await confirm.click();
    await admin.getByText(t("Zahlung bestätigt. Bericht freigeschaltet.", "Payment confirmed. Report unlocked."), {exact:false}).waitFor();
    await admin.locator('[name="number"]').fill(number.toLowerCase());
    await button(admin, t("Suchen", "Search")).click();
    await admin.getByText(/Bezahlt am|Paid on/).waitFor();
    assert.equal(await confirm.count(), 0);
    await refresh.click();
    await customer.getByText(t("Zahlung bestätigt. Ihr Prüfbericht ist freigeschaltet.", "Payment confirmed. Your report is ready to download.")).waitFor();
    await download(customer, report, "Report.pdf");
    await admin.close();
    await customer.close();

    const senior = await pageFor("senior_assessor", !de);
    await senior.getByRole("heading", { name: t("Meine Prüffälle", "My cases") }).waitFor();
    assert.equal(await senior.locator(".bill-inbox").count(), 0);
    await senior.close();
    fee = fixture();
    const wallet = await pageFor("customer", de);
    await button(wallet, /Cardano/).click();
    await fits(wallet);
    await wallet.evaluate(() => sessionStorage.setItem("testNetwork", "1"));
    await button(wallet, pay).click();
    await wallet.getByText(t("Bitte in der Wallet Cardano Preprod wählen.", "Select Cardano Preprod in your wallet.")).waitFor();
    assert.deepEqual(posts, ["/invoice/" + id, "/invoices/receipt"]);
    await wallet.evaluate(() => sessionStorage.setItem("testNetwork", "0"));
    await button(wallet, pay).click();
    await wallet.getByText(t("Überweisung wird bestätigt", "Awaiting transfer confirmation")).waitFor();
    assert.equal(await button(wallet, report).count(), 0);
    assert.equal(await button(wallet, /IBAN/).count(), 0);
    fee = { ...fee, state: "paid" };
    await wallet.reload();
    await download(wallet, report, "Report.pdf");
    await wallet.close();
    assert.deepEqual(posts, ["/invoice/" + id, "/invoices/receipt", "/fee/" + id + "/plan", "/fee/" + id + "/witness"]);
    assert.deepEqual(errors, []);
    console.log(lang, "invoice and wallet flows passed on desktop and mobile with isolated fixtures");
  } catch (e) {
    for (const context of browser.contexts()) for (const p of context.pages())
      console.error(p.url(), (await p.locator("body").innerText({timeout:1000})).slice(-950));
    console.error(errors);
    throw e;
  }
}

try {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_PATH, headless: true });
  try {
    await scenario(browser, "de");
    await scenario(browser, "en");
  } finally { await browser.close(); }
} finally { await server?.close(); }
