import React from "react";
import { catalog } from "./catalog";
import { t } from "./locale";
import { summarizeReport, statusLabels, riskLabel, nextStep, type ReportInput } from "../shared/report-summary";
import "./report-summary.css";

export function ReportSummary(props:ReportInput) {
  const result=summarizeReport(props);
  const {gaps,open,met,excluded,counts}=result;
  const labels=statusLabels(t);
  const stats=[
    [met.length,labels.met],[gaps.length,t("Abweichungen","Gaps")],[counts.unclear,t("Zu klären","Clarify")],
    [counts.pending,labels.pending],[counts.na,labels.na],...(counts.outside?[[counts.outside,labels.outside]]:[]),
  ];
  return <section className="rpt-overview" aria-label={t("Ergebnisübersicht","Assessment overview")}>
    <h3>{nextStep(result,t)}</h3>
    <dl className="rpt-counts">{stats.map(([n,name])=><div key={name}><dt>{name}</dt><dd>{n}</dd></div>)}</dl>
    {!!gaps.length && <>
      <h3>{t("Was zu beheben ist","What to address")}</h3>
      <p className="lbl">{t("Risiko = Auswirkung (1–4) × Eintrittswahrscheinlichkeit (1–3).","Risk = impact (1–4) × likelihood (1–3).")}</p>
      {gaps.map(({code,topic,status,review:q})=>q && <div className="rpt-gap" key={code}>
        <strong>{code} · {catalog(topic)} · {labels[status]}</strong>
        <p>{q.finding}</p>
        <p><strong>{riskLabel(q,t)}</strong>{q.risk && " · "+q.risk}</p>
        <p><strong>{t("Maßnahme","Action")}</strong> · {q.measure_minimum || q.recommendation || t("Nicht dokumentiert","Not documented")}</p>
        {q.finding_target_date && <p>{t("Zieltermin","Due")} · <time dateTime={q.finding_target_date}>{/^\d{4}-\d{2}-\d{2}$/.test(q.finding_target_date)?new Date(q.finding_target_date+"T00:00:00Z").toLocaleDateString(t("de-DE","en-GB"),{timeZone:"UTC",day:"numeric",month:"long",year:"numeric"}):q.finding_target_date}</time></p>}
        {q.finding_verification && <p>{t("Nachprüfung","Verification")} · {q.finding_verification}</p>}
        {q.check_limits && <p className="lbl">{t("Prüfgrenzen","Review limits")} · {q.check_limits}</p>}
      </div>)}
    </>}
    {[
      {rows:open, title:t("Was noch offen ist","What remains open")},
      {rows:met, title:t("Was belegt ist","What is supported by evidence")},
      {rows:excluded, title:t("Nicht einbezogene Punkte","Excluded items")},
    ].map(({rows,title})=>rows.length>0 && <details key={title}>
      <summary>{title} · {rows.length}</summary>
      {rows.map(({code,status,title:name,review:q})=><div className="rpt-line" key={code}>
        <strong>{code} · {labels[status]}</strong>
        <p>{catalog(name)}</p>
        {q?.finding && <p>{q.finding}</p>}
        {q?.evidence_reference && <p className="lbl">{t("Nachweis","Evidence")} · {q.evidence_reference}</p>}
        {q?.check_limits && <p className="lbl">{t("Prüfgrenzen","Review limits")} · {q.check_limits}</p>}
        {q?.recommendation && <p>{t("Empfehlung","Recommendation")} · {q.recommendation}</p>}
      </div>)}
    </details>)}
  </section>;
}
