import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {join} from "node:path";

const browser=await chromium.launch({executablePath:process.env.BROWSER_PATH,headless:true});
const origin=process.env.PORTAL_TEST_ORIGIN||"https://assessment.invalid";
const output=process.env.PORTAL_TEST_OUTPUT;
async function journey(en:boolean) {
  const page=await browser.newPage({viewport:{width:en?360:1366,height:900},serviceWorkers:"block"});
  page.setDefaultTimeout(5500);
  const t=(de:string,eng:string)=>en?eng:de;
  await page.addInitScript(lang=>localStorage.setItem("portal-language",lang),t("de","en"));
  const id="3PA-2026-099", q="K-60-Q1",trace:string[]=[],errors:string[]=[];
  const file="E-1111111",excerpt="Die aktuelle Leitlinie wurde am 9. Dezember veröffentlicht.";
  const title="Wer verantwortet die Sicherheitsrichtlinie?";
  const answer="Der Inhaber",ref="ISO/IEC 27001:2022 A.5.1";
  const other="K-60-Q2";
  let revision=10,generated=false,confirmed=false,second=false;
  const proposal={
    question_id:q,direct_draft:true,requested_by:"senior",request_revision:10,direct_sources:[{id:"Q-1",evidence_id:file,question_id:q}],question_review:true,scope_version:1,run_id:"run",at:"2026-12-12T10:00:00Z",
    recommendation:"teilweise erfüllt",review_plan:"Freigabe einsehen.",
    claims:[{source_id:"Q-1",statement:"Leitlinie liegt vor.",quote:excerpt}],
    knowledge_sources:[{id:13,key:"N1",question_id:q,label:"Testquelle · S. 17"}],
    draft:{check_plan:"Freigabe einsehen.",finding:"Leitlinie liegt vor, Zuständigkeit ist offen.",rationale:"Der Inhaber ist im Dokument nicht benannt.",
      recommendation:"Verantwortung schriftlich festhalten.",risk:"Unklare Verantwortung.",impact:2,likelihood:2,
      finding_verification:"Dokument erneut prüfen.",finding_target_date:"2027-01-03"}
  };
  const data=()=>({viewer:{id:"senior",case_role:"senior"},case:{id,revision,scope_version:1,
    process:{step:"bewertung"},assessment_profile:{version:2},case_ai_available:true,client:"Testbetrieb",
    third_party:{intake:{"P0.10":"SOLO_DEV"},legal_form:"SOLE_PROPRIETOR",triage:{min_evidence_level:2}},
    criteria:[{id:"K-60",title:"Verantwortung",subquestions:[{id:q,code:"A6.1.1",norm_element:ref,question:title},{id:other,question:"Wer prüft die Umsetzung?",code:"A6.1.2",norm_element:ref}]}],
    tasks:[{id:"T-1",criterion_id:"K-60",status:"eingereicht",sub_answers:{[q]:{answer},[other]:{answer:"Niemand"}}}],
    evidence:[{id:file,criterion_ids:["K-60"],uploaded_by:"customer",name:"Leitlinie.pdf",question_ids:[q],extracted_text:excerpt},
      {id:"E-2222222",name:"Andere-Frage.pdf",question_ids:[other],criterion_ids:["K-60"],uploaded_by:"customer",extracted_text:"Nicht für diese Frage."},
      {id:"E-3333333",name:"Intern.pdf",question_ids:[q],criterion_ids:["K-60"],uploaded_by:"senior",extracted_text:"Nur ein interner Nachweis."},
      {id:"E-4444444",name:"Ausstehend.pdf",question_ids:[q],criterion_ids:["K-60"],uploaded_by:"customer",extracted_text:"Nicht eingereichter Beleg."}],
    work_items:[{question_id:q,criterion_id:"K-60",id:"w1",evidence_ids:["E-4444444"],type:"evidence_request",status:"Offen"}],
    agent_runs:generated?[proposal,...(second?[{...proposal,request_revision:12,question_id:other,run_id:"run2",claims:[],knowledge_sources:[],
      draft:{...proposal.draft,finding:"Zweite Antwort."}}]:[])]:[],question_reviews:confirmed?{[q]:{scope_version:1,fulfillment:"teilweise erfüllt"}}:{},
  }});
  page.on("pageerror",err=>errors.push(err.stack||err.message));
  if(!process.env.PORTAL_TEST_ORIGIN)await page.route("**/*",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path!=="/"&&!/^\/assets\/[\w.-]+$/.test(path))return route.abort();
    return route.fulfill({path:join("dist",path==="/"?"index.html":path.slice(1))});
  });
  await page.route("**/api/**",async route=>{
    const req=route.request(),path=new URL(req.url()).pathname;
    const respond=(json:unknown)=>route.fulfill({json});
    try{
      if(path==="/api/me")return respond({existingCases:true,id:"senior",role:"senior"});
      if(path.includes("/api/projekte"))return respond({unread:false});
      if(path.endsWith("/methods"))return respond({existingCases:true});
      if(path.endsWith("/memberships"))return respond([{tenant_id:"tenant_test",role:"senior_assessor"}]);
      if(path.endsWith("/assistant/K-60"))return respond({sources:[{id:13,source_title:"Testquelle",ref,page:17,body:"Teststelle"}]});
      if(req.method()==="GET")return respond(data());
      const input=req.postDataJSON();
      const verb=path.split("/").at(-1)!;
      trace.push(verb);assert.equal(input.expected_revision,revision);
      if(verb==="draft"){
        assert.equal(input.action,"create_draft");
        assert.equal(input.preview_confirmed,undefined);
        if(input.answer_question_id===q){
          assert.deepEqual(input.evidence,[{evidence_id:file,excerpt}]);generated=true;
        }else{
          assert.equal(input.answer_question_id,other);
          assert.deepEqual(input.evidence,[{evidence_id:"E-2222222",excerpt:"Nicht für diese Frage."}]);second=true;
        }
      }else if(verb==="reviews"){
        assert.equal(input.data.finding,"Manuell geprüft.");
        assert.equal(input.data.rationale,proposal.draft.rationale);
        assert.equal(input.data.impact,2);assert.equal(input.data.likelihood,2);
        assert.equal(input.data.method,"keine");assert.equal(input.data.effectiveness,"nicht untersucht");
        assert.equal(input.source_id,13);assert.equal(input.data.decision,"freigeben");
        assert.deepEqual(input.source_confirmation,{run_id:"run",indices:[0]});confirmed=true;
      }else throw Error(path);
      revision++;
      return respond(data());
    }catch(error){errors.push(String(error));return route.fulfill({status:400,json:{error:"Test assertion failed"}})}
  });
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const dialog=page.getByRole("dialog");
  const snap=async(name:string)=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1 &&
      [...document.querySelectorAll("dialog[open]")].every(d=>d.scrollWidth<=d.clientWidth+1)));
    if(output){await page.mouse.move(2,2);await page.screenshot({path:join(output,"serafin-"+t("de","en")+"-"+name+".png")})}
  };
  try{
    await page.goto(origin+"/?fall="+id);
    await button(t("Antworten prüfen","Review answers")).click();
    const start=button(t("Mit Serafin bewerten","Review with Serafin")).first();
    await start.waitFor();
    await snap("start");
    const edit=page.locator('textarea[name="finding"]');
    await edit.fill("Vorhandener Text");
    await start.click();
    await button(t("Rückgängig","Undo")).waitFor();
    assert.equal(await dialog.count(),0);
    assert.deepEqual(trace,["draft"]);
    assert.equal(await edit.inputValue(),"Vorhandener Text");
    assert.equal(await page.locator('[name="rationale"]').inputValue(),proposal.draft.rationale);
    await snap("draft");
    await button(t("Rückgängig","Undo")).click();
    assert.equal(await page.locator('[name="rationale"]').inputValue(),"");
    await button(t("Entwurf einsetzen","Apply draft")).click();
    assert.equal(await edit.inputValue(),"Vorhandener Text");
    await page.locator(".sf-inline details").last().locator("summary").click();
    await button(t("Eigene Entwurfsfelder ersetzen","Replace my draft fields")).click();
    await page.locator(".sf-inline details").last().locator("summary").click();
    assert.equal(await edit.inputValue(),proposal.draft.finding);
    assert.equal(await page.locator(".sf-filled").count(),10);
    await page.locator(".sf-applied").getByRole("button",{name:t("Feststellung","Finding"),exact:true}).click();
    assert.ok(await edit.evaluate(field=>document.activeElement===field));
    await page.locator(".sf-applied").evaluate(e=>e.scrollIntoView({block:"center",behavior:"instant"}));
    await snap("applied");
    assert.equal(confirmed,false);
    await page.locator('input[name="knowledge"]').check();
    await edit.fill("Manuell geprüft.");
    const saved=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/reviews"));
    await button(t("Bewertung bestätigen und weiter","Confirm review and continue")).click();
    await saved;
    assert.ok(confirmed);assert.deepEqual(trace,["draft","reviews"]);
    await page.locator("#review-"+other+" .review-toggle[aria-expanded=true]").click();
    await page.locator("#review-"+other+" .sf-direct").click();
    await page.locator("#review-"+other+" .sf-applied").waitFor();
    assert.deepEqual(trace,["draft","reviews","draft"]);
    assert.equal(await page.locator("#review-"+other+' [name="finding"]').inputValue(),"Zweite Antwort.");
    assert.equal(await page.locator("#review-"+q+' [name="finding"]').inputValue(),"Manuell geprüft.");
    assert.deepEqual(errors,[]);
  }catch(error){
    console.error((await page.locator("body").innerText()).slice(-450));
    throw error;
  }finally{
    if(errors.length)console.error(errors);
    await page.close();
  }
}
try {
  await journey(false);await journey(true);
  console.log("Serafin senior DE/EN · direct review, evidence isolation, manual fields, undo, risk, references, human confirmation OK");
}finally{await browser.close()}
