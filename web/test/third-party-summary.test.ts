import assert from "node:assert/strict";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { reportPdf } from "../server/report-pdf.ts";
import { summarizeReport, riskScore, nextStep, type ReportQuestion } from "../shared/report-summary.ts";

const question=(id:string)=>({id,code:"A6."+id,question:"Control "+id});
const criteria=[{id:"access",title:"Zugriff und Anmeldung",subquestions:["1","2","3","4","5","6"].map(question)}];
function row(id:string, fulfillment:string):ReportQuestion {
  return {question_id:id,question:question(id).question,fulfillment,finding:"Documented result "+id,
    rationale:"Explanation "+id,scope_relation:"im Auftrag",applicability:"anwendbar",evidence_level:"E3",strength:"ausreichend"};
}
const reviews={access:{question_results:[
  {...row("1","erfüllt"),evidence_reference:"Reviewed policy PDF",source_quotes:[{label:"Policy.pdf",quote:"Policy excerpt"}]},
  {...row("2","teilweise erfüllt"),impact:3,likelihood:2,risk_score:6,risk:"Risk of loss",finding_target_date:"2027-01-03",
    finding_verification:"Retest the restore",measure_minimum:"Schedule backups",check_limits:"One sample only"},
  {...row("3","nicht ausreichend beurteilbar"),recommendation:"Request annual log"},
  {...row("4","nicht ausreichend beurteilbar"),applicability:"nicht anwendbar"},
  {...row("5","nicht erfüllt"),impact:4,likelihood:3,risk_score:12,measure_minimum:"Close gap before deployment"},
]}};
test("3PA separates confirmed gaps, evidence limits, unassessed and excluded questions",()=>{
  const result=summarizeReport({criteria,reviews});
  assert.deepEqual(result.counts,{met:1,partial:1,missing:1,unclear:1,pending:1,na:1,outside:0});
  assert.equal(result.gaps[0].code,"A6.5");
  assert.equal(riskScore({...result.gaps[0].review!,risk_score:1}),undefined);
  assert.match(nextStep(result,(_de,en)=>en),/Critical risk/);
  const stale=summarizeReport({criteria,reviews:{access:{...reviews.access,needs_review:true}}});
  assert.equal(stale.counts.pending,6);
  const excluded=summarizeReport({findings:[{criterion_id:"access",question_results:[reviews.access.question_results[3]]}]});
  assert.match(nextStep(excluded,(_de,en)=>en),/unavailable/);
});
test("3PA embeds risk, priority, evidence and recommended actions into the PDF in either locale",async()=>{
  for(const lang of ["de","en"] as const){
    const pdf=await reportPdf("3PA-TEST",{id:"R-001",assessor:"Demo",senior_approved_at:"2026-12-10T11:00:00Z",
      assessment_profile:{methodology:"third-party"},criteria_snapshot:criteria,reviews},lang);
    const text=Array.from(pdf.toString("latin1").matchAll(/\bstream\r?\n([\s\S]*?)\r?\nendstream/g),entry=>{
      const operators=inflateSync(Buffer.from(entry[1],"latin1")).toString("latin1");
      return Array.from(operators.matchAll(/<([a-f0-9]+)>/gi),run=>Buffer.from(run[1],"hex").toString("latin1")).join("");
    }).join("").replaceAll(/\s+/g,"");
    for(const item of ["12/12","6/12","Policyexcerpt","Riskofloss","Schedulebackups","Retesttherestore",
      "Onesampleonly","Requestannuallog","Control6",...(lang==="de"?["KritischesRisiko","Nichtbewertet"]:["Criticalrisk","Notassessed"])]){
      assert(text.includes(item),item);
    }
    assert(text.indexOf("Closegapbeforedeployment")<text.indexOf("Schedulebackups"));
  }
});
