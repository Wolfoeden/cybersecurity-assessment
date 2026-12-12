// Run after the client build. All requests, including downloads, stay local.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";
import PDFDocument from "pdfkit";

const pdf = new PDFDocument();
const chunks: Buffer[] = [];
pdf.text("Evidence preview").end();
for await (const chunk of pdf) chunks.push(Buffer.from(chunk));
const original = Buffer.concat(chunks);
const q = "K-60-Q1", id = "3PA-2026-099";
const long = "Auszug zur Leitlinie. " + "Betriebliche Umsetzung. ".repeat(18) + "Ende des Texts.";
const evidence = [
  {name:"Richtlinie.pdf", extracted_text:long},
  {name:"Protokoll.docx", extracted_text:"Die Verantwortung liegt bei der Leitung.",has_original:false},
  {name:"Hinweis.txt", extracted_text:"<b>Nur Text</b>"},
  {name:"Scan.pdf",extraction_limits:"Das PDF ist passwortgeschützt."},
].map((file,n)=>({...file,id:"E-000000"+n,question_ids:[q]}));
const result = {viewer:{id:"senior",case_role:"senior"},case:{id,revision:1,scope_version:1,
  process:{step:"bewertung"},assessment_profile:{version:2},client:"Testbetrieb",
  third_party:{intake:{"P0.10":"SOLO_DEV"},legal_form:"SOLE_PROPRIETOR",triage:{min_evidence_level:2}},
  criteria:[{id:"K-60",title:"Verantwortung",subquestions:[{id:q,code:"A6.1.1",question:"Wer verantwortet die Leitlinie?"}]}],
  tasks:[{id:"T-1",criterion_id:"K-60",status:"eingereicht",sub_answers:{[q]:{answer:"Leitung"}}}], evidence}};
const browser = await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true,
  args:["--disable-background-networking","--host-resolver-rules=MAP * ~NOTFOUND"]});
try {
  for (const en of [false,true]) {
    const t=(de:string,eng:string)=>en?eng:de;
    const page=await browser.newPage({offline:true,serviceWorkers:"block",reducedMotion:"reduce",viewport:{width:en?360:1360,height:920}});
    page.setDefaultTimeout(5000);
    const requests:string[] = [], errors:string[] = [];
    page.on("pageerror",err=>errors.push(err.message));
    await page.addInitScript(lang=>{
      localStorage.setItem("portal-language",lang);
      // Check the handoff to the viewer without launching any PDF plugin.
      Object.defineProperty(navigator,"pdfViewerEnabled",{value:true});
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click=function() {
        if (this.href.startsWith("blob:")) {
          document.body.dataset.link = JSON.stringify([this.target,this.rel,this.download]);
          return;
        }
        click.call(this);
      };
    },t("de","en"));
    await page.route("**/*",route=>{
      const req=route.request(), url = new URL(req.url()), p=url.pathname;
      const send=(json:unknown)=>route.fulfill({json});
      if(url.origin!=="https://assessment.invalid") return route.abort();
      if(p==="/" || /^\/assets\/[\w.-]+$/.test(p)) return route.fulfill({
        path:join("dist",p==="/"?"index.html":p.slice(1)),
        headers:{"content-security-policy":"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'"},
      });
      if(p==="/api/me")return send({existingCases:true,id:"senior",role:"senior"});
      if(p.endsWith("/methods"))return send({existingCases:true});
      if(p.endsWith("/memberships"))return send([{tenant_id:"tenant_test",role:"senior_assessor"}]);
      if(p.endsWith("/cases/"+id))return send(result);
      if(p.endsWith("/assistant/K-60"))return send({sources:[]});
      if(p.startsWith("/api/projekte"))return send({unread:false});
      if(p.endsWith("/download")){
        requests.push(p);
        if(!req.headers()["x-portal-tab"]||url.searchParams.has("tab"))errors.push("tab");
        if(p.includes("E-0000002")) return route.fulfill({status:403,json:{}});
        return route.fulfill({contentType:"application/octet-stream",body:p.includes("E-0000000")?original:"<html>invalid</html>"});
      }
      return route.abort();
    });
    await page.goto("https://assessment.invalid/?fall="+id);
    const btn=(name:string)=>page.getByRole("button",{name,exact:true});
    await btn(t("Antworten prüfen","Review answers")).click();
    const cards = page.locator(".ev-preview");
    const first = cards.first();
    await first.waitFor();
    assert.equal(await cards.count(),4);
    assert.match(await first.innerText(),/Auszug zur Leitlinie/);
    assert.doesNotMatch(await first.innerText(),/Ende des Texts/);
    await btn(t("Ausgelesenen Text anzeigen","View extracted text")).click();
    assert.match(await first.innerText(),/Ende des Texts/);
    await btn(t("Weniger anzeigen","Show less")).click();
    assert.match(await cards.nth(1).innerText(),/Verantwortung/);
    assert.equal(await cards.nth(1).locator("button").count(),0);
    assert.match(await cards.nth(2).innerText(),/<b>Nur Text<\/b>/);
    assert.match(await cards.last().innerText(),en?/password-protected/:/passwortgeschützt/);
    await page.locator(".desk-tabs").getByRole("button",{name:t("Nachweise","Evidence")}).click();
    await page.locator(".desk-files .ev-preview").first().waitFor();
    assert.equal(await cards.count(),4);
    assert.match(await first.innerText(),/Auszug zur Leitlinie/);
    assert.equal(requests.length,0);
    if(process.env.PORTAL_TEST_OUTPUT) {
      await page.mouse.move(0,0);
      await page.locator(".desk-files").evaluate(el=>window.scrollBy({top:el.getBoundingClientRect().top-78,behavior:"instant"}));
      await page.screenshot({path:join(process.env.PORTAL_TEST_OUTPUT,"evidence-"+t("de","en")+".png")});
    }
    const preview=t("PDF in neuem Tab öffnen","Open PDF in new tab");
    const download=t("Original herunterladen","Download original");
    await first.getByRole("button",{name:preview}).click();
    await page.waitForFunction(()=>!!document.body.dataset.link);
    assert.deepEqual(JSON.parse((await page.locator("body").getAttribute("data-link"))!),["_blank","noopener noreferrer",""]);
    await cards.last().getByRole("button",{name:preview}).click();
    await cards.last().getByRole("alert").waitFor();
    await cards.nth(2).getByRole("button",{name:download}).click();
    await cards.nth(2).getByRole("alert").waitFor();
    await first.getByRole("button",{name:download}).click();
    await page.waitForFunction(()=>document.body.dataset.link?.includes("Richtlinie.pdf"));
    assert.equal(requests.length,4);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log("Evidence DE/EN · preview, expand, PDF handoff, download, missing original, invalid PDF and denied access OK");
} finally { await browser.close(); }
