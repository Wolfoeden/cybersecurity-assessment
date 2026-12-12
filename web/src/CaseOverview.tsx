import { catalog } from "./catalog";
import { caseText } from "./caseText";
import { t } from "./locale";
import React from "react";
import type { CaseRecord } from "./caseTypes";
import { requestsFor, waiting } from "./QuestionRequests";

export function CaseOverview({ c, open }: { c: CaseRecord; open: (id: string) => void }) {
  const rows = (c.criteria ?? []).flatMap(k => {
    const task = c.tasks?.find(t => t.criterion_id === k.id && t.status !== "Entwurf");
    if (!task) return [];
    return (k.subquestions ?? []).map(q => {
      const submitted = ["eingereicht", "geprüft"].includes(task.status);
      const items = requestsFor(c, q.id), review = c.question_reviews?.[q.id];
      const status = items.some(w => !w.needs_review && w.status === "Zur Pruefung") ? "Antwort eingegangen" :
        !submitted || items.some(waiting) ? "Beim Kunden" :
        review && !review.needs_review && review.scope_version === c.scope_version ? "Bewertet" : "Zu bewerten";
      return { q, status, submitted };
    });
  });
  return <section className="card sheet assessor-detail" aria-label={t("Fallübersicht", "Case overview")}>
    <div className="sech"><h2>{t("Fallübersicht", "Case overview")}</h2>{c.order_deadline && <span className="lbl">{t("Bericht bis", "Report due")} {new Date(c.order_deadline.slice(0, 10) + "T12:00:00").toLocaleDateString(t("de-DE", "en-GB"))}</span>}</div>
    {rows.length ? <>
      <p>{rows.length} {t("Fragen im laufenden Fragebogen", "questions in the current questionnaire")}</p>
      <div className="pillrow">{["Zu bewerten", "Beim Kunden", "Antwort eingegangen", "Bewertet"].map(status =>
        <span key={status} className="chip mute">{caseText(status)} · {rows.filter(r => r.status === status).length}</span>)}</div>
      <details><summary>{t("Alle Fragen im Überblick", "View all questions")}</summary>{rows.map(({ q, status, submitted }) =>
        <div className="split block" key={q.id}>{submitted ? <button className="btn q" onClick={() => open(q.id)}>{catalog(q.question)}</button> : <span>{catalog(q.question)}</span>}<small>{caseText(status)}</small></div>)}</details>
    </> : <p>{t("Der Fragebogen wurde noch nicht bereitgestellt.", "The questionnaire has yet to be shared.")}</p>}
    {c.scope && <details><summary>{t("Prüfumfang ansehen", "View scope")}</summary><p className="prose">{c.scope}</p></details>}
  </section>;
}
