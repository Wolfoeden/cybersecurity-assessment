import React from "react";
import { catalog } from "./catalog";
import { t } from "./locale";

import { evidenceLabel, outcome, riskLabel, statusLabels, type ReportQuestion } from "../shared/report-summary";

// Use the report snapshot, never the current questionnaire or a fresh AI run.
// The flat fields of older reports may contain free text and are shown verbatim.
export function ReportFinding({ review }: {
  review: { finding: string; rationale: string; question_results?: ReportQuestion[] };
}) {
  if (!review.question_results?.length) return <>
    {review.finding && <p className="prose">{review.finding}</p>}
    {review.rationale && <p className="prose muted">{review.rationale}</p>}
  </>;

  return <>{review.question_results.map((q, index) => (
    <div key={index} className="block">
      <strong>{q.code && q.code+" · "}{catalog(q.question)}</strong>
      {q.code && q.norm_element && <span className="lbl">{catalog(q.norm_element)}</span>}
      <p className="prose">{q.code ? statusLabels(t)[outcome(q)] : q.applicability==="nicht anwendbar"?t("Nicht anwendbar","Not applicable"):catalog(q.fulfillment)} · {q.finding}</p>
      {q.rationale && <p className="prose muted">{q.rationale}</p>}
      {q.code && evidenceLabel(q,t) && <p className="lbl">{evidenceLabel(q,t)}</p>}
      {q.check_limits && <p className="prose">{t("Prüfgrenzen", "Review limits")} · {q.check_limits}</p>}
      {q.source_quotes?.map((citation, i) => (
        <blockquote key={i}>
          <span className="lbl">{citation.label}</span>
          <p className="prose">{citation.quote}</p>
        </blockquote>
      ))}
      {q.evidence_reference && <p className="prose">{t("Nachweis", "Evidence")} · {q.evidence_reference}</p>}
      {q.knowledge_reference && <p className="prose">{t("Fundstelle", "Source")} · {q.knowledge_reference}</p>}
      {q.code && ["partial","missing"].includes(outcome(q)) && <>
        <p className="prose">{riskLabel(q,t)}{q.risk && " · "+q.risk}</p>
        {q.measure_minimum && <p className="prose">{t("Mindestmaßnahme","Minimum action")} · {q.measure_minimum}</p>}
        {q.finding_target_date && <p>{t("Zieltermin","Due date")} · {q.finding_target_date}</p>}
        {q.finding_verification && <p className="prose">{t("Nachprüfung","Verification")} · {q.finding_verification}</p>}
      </>}
      {q.recommendation && q.recommendation!==q.measure_minimum && <p className="prose">{t("Empfehlung", "Recommendation")} · {q.recommendation}</p>}
    </div>
  ))}</>;
}
