import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";
import type { ThirdPartyRequest } from "../src/ThirdPartyIntake";

// Exercise the real compiled client against a closed set of local API fixtures.
// Standalone: build the web client, set BROWSER_PATH, then run tsx test/third-party-browser.ts.
const origin = process.env.PORTAL_TEST_ORIGIN || "https://assessment.invalid";
const output = process.env.PORTAL_TEST_OUTPUT;
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({executablePath: process.env.BROWSER_PATH, headless: true});
const id = "3PA-2026-099", tenant = "tenant_test", quoteId = "a".repeat(64);
const terms = {quoteId, fee: {enabled:true, state:"open", cardano:true, ada:1000, hash:null, address:""}};
const mfa = "Für welche Zugriffe ist Multi-Faktor-Authentifizierung (MFA) technisch erzwungen?";
const methods = "Welche MFA-Verfahren werden eingesetzt?";
const data = "Wie werden Kundendaten verschlüsselt?";
const mfaAnswers = [
  "Für alle Benutzer-, Remote- und Admin-Zugriffe ohne Ausnahme", "Nur für Administratoren und Remote-Zugriffe",
  "Optional / nur teilweise aktiviert", "Nicht im Einsatz",
];
const methodAnswers = [
  "FIDO2 / Hardware-Token / Passkeys", "Authenticator-App (TOTP / Push mit Number Matching)", "Ausschließlich SMS- oder E-Mail-Codes",
];
const dataAnswers = [
  "In Transit (mind. TLS 1.2/1.3) und At Rest (mind. AES-256)", "Nur In Transit verschlüsselt, At Rest unverschlüsselt", "Keine durchgängige Verschlüsselung",
];
const options = (values:string[], keys:string) => values.map((label,i)=>({key:keys[i],label}));
const criteria = [
  {id:"access", title:"Zugriff und Anmeldung", subquestions:[
    {id:"access1", code:"A6.2.2", question:mfa, type:"SINGLE_CHOICE", options:options(mfaAnswers,"ABCD")},
    {id:"access2", code:"A6.2.3", question:methods, type:"MULTI_CHOICE", options:options(methodAnswers,"123"),
      condition:{question_id:"access1",any_of:["A","B","C"]}},
  ]},
  {id:"crypto", title:"Verschlüsselung und Datentrennung", subquestions:[
    {id:"crypto1", code:"A6.3.1", question:data, type:"SINGLE_CHOICE", options:options(dataAnswers,"ABC")},
  ]},
];

async function journey(lang: "de"|"en") {
  const solo = lang==="de";
  const width = solo ? 1366 : 390;
  const context = await browser.newContext({viewport:{width,height:900}, serviceWorkers:"block", reducedMotion:"reduce",
    offline: !process.env.PORTAL_TEST_ORIGIN});
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const errors:string[] = [];
  page.on("pageerror",err=>errors.push(err.message));
  await page.addInitScript(locale=>localStorage.setItem("portal-language",locale),lang);
  const choose=(de:string,en:string)=>lang==="de"?de:en;
  const button=(de:string,en:string)=>page.getByRole("button",{name:choose(de,en),exact:true});
  const heading=(de:string,en:string)=>page.getByRole("heading",{name:choose(de,en),exact:true}).waitFor();
  const field=(name:string,value?:string)=>page.locator('input[name="'+name+'"]'+(value?'[value="'+value+'"]':''));
  const selected=(name:string,value:string)=>field(name,value).check();
  const advance=()=>button("Weiter","Continue").click();
  const next=()=>button("Weiter","Next").click();
  const request:ThirdPartyRequest[]=[];
  let revision=1;
  const tasks=criteria.map(c=>({id:"T-"+c.id, criterion_id:c.id, status:"veröffentlicht",
    sub_answers:{} as Record<string,{answer:string;note:string}>}));
  const submitted:string[]=[];
  const record=()=>({
    viewer:{id:"customer",case_role:"customer"},
    case:{id,client:request[0].client,product:request[0].product,revision,criteria,tasks,
      intake_input:request[0].intake, pilot_ack:{customer:{at:"2026-12-12"}},
      scope_review_status:"direkt_beauftragt",
      process:{step:submitted.length===tasks.length?"pruefung":"erhebung"}},
  });
  const layout=async(name:string)=>{
    await page.evaluate(()=>document.fonts.ready);
    const clipped=await page.evaluate(()=>{
      const all=[...document.querySelectorAll('header a,header button,main input,main button,main label,main legend,main select,main h1,main h2,main p')];
      return all.filter(el=>{
        const r=el.getBoundingClientRect();
        return r.width>0 && (r.left < -1 || r.right>innerWidth+1);
      }).map(el=>el.tagName+"."+el.className);
    });
    assert.deepEqual(clipped,[],name+" overflows");
    if(output)await page.screenshot({path:join(output,"3pa-"+lang+"-"+name+".png"),fullPage:true});
  };
  await page.route("**/*",async route=>{
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    const json=(body:unknown)=>route.fulfill({json:body});
    try {
      assert.equal(url.origin,origin);
      if(!path.startsWith("/api/")){
        if(process.env.PORTAL_TEST_ORIGIN)return route.continue();
        assert.ok(path==="/" || /^\/assets\/[A-Za-z0-9._-]+$/.test(path),path);
        const body=await readFile(join("dist",path==="/"?"index.html":path.slice(1)));
        const contentType=path==="/"?"text/html":path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":"font/woff2";
        return route.fulfill({body,contentType});
      }
      if(path==="/api/auth/methods")return json({existingCases:true});
      if(path==="/api/me")return json({id:"customer",role:"customer",name:"Demo",existingCases:true});
      if(path==="/api/projekte" && url.searchParams.get("unread")==="company")return json({unread:false});
      if(path==="/api/assessment/memberships")return json([{tenant_id:tenant,role:"customer"}]);
      assert.equal(url.searchParams.get("role"),"customer",path);
      assert.equal(url.searchParams.get("tenant_id"),tenant,path);
      if(path==="/api/assessment/third-party/terms")return json(terms);
      if(path==="/api/assessment/fee/"+id)return json(terms.fee);
      if(path==="/api/assessment/cases"){
        if(req.method()==="GET")return json([]);
        assert.equal(req.method(),"POST");
        request.push(req.postDataJSON());
        assert.equal(request.length,1,"Duplicate order");
        await new Promise(resolve=>setTimeout(resolve,150));
        return json({id});
      }
      if(path==="/api/assessment/cases/"+id && req.method()==="GET")return json(record());
      const task=tasks.find(v=>path.startsWith("/api/assessment/cases/"+id+"/tasks/"+v.id+"/"));
      assert.ok(task,"Unexpected endpoint "+path);
      assert.equal(req.method(),"POST");
      const body=req.postDataJSON();
      assert.equal(body.expected_revision,revision++);
      if(path.endsWith("/draft")){
        for(const key of Object.keys(body.answers))assert.ok(key.startsWith(task.criterion_id));
        Object.assign(task.sub_answers,body.answers);
      }else{
        assert.ok(path.endsWith("/submit"));
        assert.ok(!submitted.includes(task.id),"Duplicate submission");
        submitted.push(task.id);
        task.status="eingereicht";
      }
      return json(record());
    }catch(error){
      errors.push(String(error));
      return route.fulfill({status:400,json:{error:"Unexpected fixture request"}});
    }
  });
  try{
    await page.goto(origin+"/?bereich=c&liste=1");
    await heading("Unternehmen","Company");
    await advance();
    assert.equal(await page.locator("input:focus").getAttribute("name"),"client");
    await field("client").fill("Nordwerk Demo");
    await field("product").fill("Cloud Portal");
    // Both combinations are intentional. The legal form does not decide the team size.
    await selected("legal_form",solo?"OTHER":"SOLE_PROPRIETOR");
    await selected("P0.10",solo?"SOLO_DEV":"STANDARD");
    await layout("company");
    await advance();
    await selected("P0.1","SOFTWARE_DEV");
    await selected("P0.4","NO_ACCESS");
    await selected("P0.4","ADMIN_PRIVILEGED");
    assert.equal(await field("P0.4","NO_ACCESS").isChecked(),false);
    const pick = (code:string, value:string) => page.locator('select[name="'+code+'"]').selectOption(value);
    assert.equal(await field("SD.3.2","NOT_APPLICABLE").count(),0);
    assert.equal(await page.locator('input[name="SD.3.2"]:checked').count(),0);
    assert.equal(await page.locator('select[name="P0.11"]').inputValue(),"");
    await advance();
    assert.equal(await page.locator('select:focus').getAttribute("name"),"P0.11");
    if (solo) await selected("P0.1","SAAS_CLOUD");
    await pick("P0.11",solo?"PROVIDE":"NONE");
    await selected("SD.3.2",solo?"B":"A");
    await layout("service");
    await advance();
    await selected("P0.3","NONE");
    await selected("P0.3","PII_GDPR");
    assert.equal(await field("P0.3","NONE").isChecked(),false);
    await selected("CONFIDENTIALITY","3");
    await selected("INTEGRITY","2");
    await selected("AVAILABILITY","1");
    await layout("data");
    await advance();
    for (const id of ["P0.6","P0.7","P0.8","P0.12"])
      assert.equal(await page.locator('select[name="'+id+'"]').inputValue(),"");
    await advance();
    assert.equal(await page.locator('select:focus').getAttribute("name"),"P0.12");
    await pick("P0.12",solo?"HOSTING_PROVIDER":"CUSTOMER");
    if(solo) assert.equal(await page.locator('select[name="P0.7"] option[value="NONE"]').count(),0);
    if(solo) assert.equal(await page.locator('select[name="P0.7"] option[value="YES_NO_DATA"]').count(),1);
    await pick("P0.7",solo?"YES_WITH_DATA":"UNKNOWN");
    await pick("P0.8",solo?"PROCESSES_CUSTOMER_DATA":"NO");
    await pick("P0.6",solo?"THIRD_COUNTRY_ADEQUACY":"EU_EEA_ONLY");
    if(solo){
      await selected("P0.5","ISO_27001_SOA");
      await pick("P0.9","PRE_GOLIVE");
    }
    await layout("operations");
    await advance();
    await heading("Auftrag bestätigen","Confirm assessment");
    const start=button("Fragebogen starten","Start questionnaire");
    assert.equal(await start.isDisabled(),true);
    assert.match(await page.locator(".tp-main .tp-fee").innerText(),/1[.,]000 tADA/);
    await field("pilot_ack").check();
    assert.equal(await start.isDisabled(),true);
    await field("consent").check();
    if(!solo){
      await page.setViewportSize({width:320,height:820});
      await button("Unternehmen bearbeiten","Company · Edit").click();
      await selected("P0.10","SMALL_DEV_TEAM");
      await button("Zur Bestätigung","Back to confirmation").click();
      assert.equal(await start.isDisabled(),true);
      await button("Leistung und Zugriffe bearbeiten","Service and access · Edit").click();
      assert.equal(await field("SD.3.2","A").isChecked(),true);
      await button("Zur Bestätigung","Back to confirmation").click();
      await button("Unternehmen bearbeiten","Company · Edit").click();
      await selected("P0.10","STANDARD");
      await button("Zur Bestätigung","Back to confirmation").click();
      await field("consent").check();
      await layout("narrow");
      await page.setViewportSize({width,height:900});
    }
    await layout("confirm");
    assert.equal(request.length,0);
    await start.dblclick();
    await heading(mfa,"For which types of access is multi-factor authentication (MFA) technically enforced?");
    assert.equal(request.length,1);
    assert.deepEqual(request[0],{client:"Nordwerk Demo",product:"Cloud Portal",intake:{
      version:4,goals:["Third-Party-Assessment"],legal_form:solo?"OTHER":"SOLE_PROPRIETOR",consent:true,pilot_ack:true,quoteId,
      triage:{"P0.1":solo?["SOFTWARE_DEV","SAAS_CLOUD"]:["SOFTWARE_DEV"],"P0.2":{CONFIDENTIALITY:3,INTEGRITY:2,AVAILABILITY:1},
        "P0.3":["PII_GDPR"],"P0.4":["ADMIN_PRIVILEGED"],"P0.10":solo?"SOLO_DEV":"STANDARD",
        ...(solo?{"SD.3.2":"B","P0.5":["ISO_27001_SOA"],"P0.6":"THIRD_COUNTRY_ADEQUACY","P0.7":"YES_WITH_DATA","P0.8":"PROCESSES_CUSTOMER_DATA","P0.9":"PRE_GOLIVE","P0.11":"PROVIDE","P0.12":"HOSTING_PROVIDER"}
          :{"SD.3.2":"A","P0.6":"EU_EEA_ONLY","P0.7":"UNKNOWN","P0.8":"NO","P0.11":"NONE","P0.12":"CUSTOMER"})},
    }});
    assert.equal(await page.locator(".xp-role").innerText(),choose("Unternehmen","Company"));
    assert.equal(await page.getByText(/Prüfarbeitsplatz öffnen|Open assessor workspace|Wartet auf Senior|Accept offer|Angebot annehmen/).count(),0);
    await layout("question");
    await page.getByRole("button",{name:solo?/Für alle Benutzer-/:/Not in use/}).click();
    await next();
    const dataEn="How is customer data encrypted?";
    if(solo)await heading(methods,"Which MFA methods are used?");
    else await heading(data,dataEn);
    await page.reload();
    if(solo){
      await heading(methods,"Which MFA methods are used?");
      const one=page.getByRole("button",{name:/FIDO2/}),two=page.getByRole("button",{name:/Authenticator-App/});
      await one.click();
      await page.getByRole("button",{name:/Ausschließlich SMS/}).click();
      assert.equal(await one.getAttribute("aria-pressed"),"false");
      await one.click();
      await two.click();
      await next();
      await heading(data,dataEn);
      assert.equal(tasks[0].sub_answers.access2.answer,methodAnswers.slice(0,2).join(" | "));
    }else{
      await heading(data,dataEn);
      assert.equal(tasks[0].sub_answers.access2,undefined);
      assert.equal(tasks[0].sub_answers.access1.answer,mfaAnswers[3]);
    }
    await page.getByRole("button",{name:/Nicht anwendbar|Not applicable/}).click();
    const note=page.locator("textarea");
    await note.fill("Kurz");
    assert.equal(await button("Weiter","Next").isDisabled(),true);
    await note.fill("Keine Kundendaten im Testbetrieb.");
    await next();
    await heading("Ihre Antworten prüfen","Review your answers");
    assert.equal(await page.locator(".summaryrow").count(),solo?3:2);
    assert.equal(tasks[1].sub_answers.crypto1.answer,"Nicht anwendbar");
    assert.equal(tasks[1].sub_answers.crypto1.note,"Keine Kundendaten im Testbetrieb.");
    await button("Antworten einreichen","Submit answers").click();
    await page.getByText(choose("Antworten eingereicht.","Answers submitted."),{exact:true}).waitFor();
    assert.deepEqual(submitted,["T-access","T-crypto"]);
    assert.equal(await page.getByText(/Prüfumfang lesen und bestätigen|Read and confirm the scope/).count(),0);
    assert.deepEqual(errors,[]);
  }finally{
    if(errors.length)console.error(errors);
    await context.close();
  }
}
try{
  await journey("de");
  await journey("en");
  console.log("3PA: Direktstart, Teamgröße, Mobilansicht, bedingte Fragen, Mehrfachauswahl, Fortsetzung und Einreichung DE/EN geprüft.");
}finally{
  await browser.close();
}
