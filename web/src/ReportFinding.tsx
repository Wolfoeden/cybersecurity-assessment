import React from "react";
import { catalog } from "./catalog";
import { t } from "./locale";

type QuestionResult = {
  question: string;
  fulfillment: string;
  finding: string;
  rationale: string;
  evidence_reference?: string;
  knowledge_reference?: string;
  source_quotes?: { label: string; quote: string }[];
  recommendation?: string;
};

// Use the report snapshot, never the current questionnaire or a fresh AI run.
// The flat fields of older reports may contain free text and are shown verbatim.
export function ReportFinding({ review }: {
  review: { finding: string; rationale: string; question_results?: QuestionResult[] };
}) {
  if (!review.question_results?.length) return <>
    {review.finding && <p className="prose">{review.finding}</p>}
    {review.rationale && <p className="prose muted">{review.rationale}</p>}
  </>;

  return <>{review.question_results.map((q, index) => (
    <div key={index} className="block">
      <strong>{catalog(q.question)}</strong>
      <p className="prose">{catalog(q.fulfillment)} · {q.finding}</p>
      {q.rationale && <p className="prose muted">{q.rationale}</p>}
      {q.source_quotes?.map((citation, i) => (
        <blockquote key={i}>
          <span className="lbl">{citation.label}</span>
          <p className="prose">{citation.quote}</p>
        </blockquote>
      ))}
      {q.evidence_reference && <p className="prose">{t("Nachweis", "Evidence")} · {q.evidence_reference}</p>}
      {q.knowledge_reference && <p className="prose">{t("Fundstelle", "Source")} · {q.knowledge_reference}</p>}
      {q.recommendation && <p className="prose">{t("Empfehlung", "Recommendation")} · {q.recommendation}</p>}
    </div>
  ))}</>;
}
