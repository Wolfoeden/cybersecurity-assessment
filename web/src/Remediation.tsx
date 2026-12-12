import React from "react";
import { t } from "./locale";
import type { QuestionReview } from "./caseTypes";

export function Remediation({review,field}:{
  review:QuestionReview;
  field:(key:keyof QuestionReview,value:string|number|undefined)=>void;
}){
  const score=(review.impact??0)*(review.likelihood??0);
  const levels=[t("Gering","Low"),t("Mittel","Medium"),t("Hoch","High"),t("Kritisch","Critical")];
  const level=score>=9?3:score>=6?2:score>=3?1:0;
  const guidance=[
    t("Zieltermin festlegen.","Set a target date."),
    t("Umsetzung innerhalb von 90 Tagen.","Remediation within 90 days."),
    t("Vor dem Start oder innerhalb von 30 Tagen beheben.","Remediate before go-live or within 30 days."),
    t("Vor dem Start beheben und unabhängig nachprüfen.","Remediate and independently verify before go-live."),
  ];
  return <section className="desk-risk">
    <h3>{t("Risiko und Nachprüfung","Risk and verification")}</h3>
    <div>{(["impact","likelihood"] as const).map(key=>
      <label key={key}>{key==="impact"?t("Auswirkung","Impact"):t("Eintrittswahrscheinlichkeit","Likelihood")}
        <select name={key} value={review[key]??""} onChange={event=>field(key,Number(event.target.value)||undefined)}>
          <option value="">{t("Bitte wählen","Select")}</option>
          {levels.slice(0,key==="impact"?4:3).map((text,index)=><option key={index} value={index+1}>{index+1} · {text}</option>)}
        </select>
      </label>)}
    </div>
    {!!score&&<p role="status"><b>{levels[level]} · {score}/12</b> {guidance[level]}</p>}
    <label>{t("Was kann dadurch passieren?","What could happen?")}
      <textarea name="risk" maxLength={4000} value={review.risk??""} onChange={e=>field("risk",e.target.value)}/></label>
    <label>{t("Zieltermin","Target date")}
      <input name="finding_target_date" type="date" value={review.finding_target_date??""} onChange={e=>field("finding_target_date",e.target.value)}/></label>
    <label>{t("Wie wird die Umsetzung nachgewiesen?","How will implementation be verified?")}
      <textarea name="finding_verification" maxLength={4000} value={review.finding_verification??""} onChange={e=>field("finding_verification",e.target.value)}/></label>
  </section>;
}
