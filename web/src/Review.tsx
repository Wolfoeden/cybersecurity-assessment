import { catalog } from "./catalog";
import { t } from "./locale";
import React, { useState } from "react";
import { ArrowRight } from "lucide-react";
import { ratings, type CaseView, type Review } from "../shared/model";
import { api, message } from "./api";
export function ReviewPanel({
  c,
  update,
}: {
  c: CaseView;
  update: (v: CaseView) => void;
}) {
  const [items, set] = useState<Record<string, Review>>(c.reviews),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const amend = (key: string, field: string, value: string) =>
    set({ ...items, [key]: { ...items[key], [field]: value } });
  return (
    <form
      className="card sheet"
      onSubmit={async (e) => {
        e.preventDefault();
        lock(true);
        try {
          update(
            await api("/api/cases/" + c.id + "/release", "POST", {
              revision: c.revision,
              reviews: items,
            }),
          );
        } catch (e) {
          fail(message(e));
        } finally {
          lock(false);
        }
      }}
    >
      <span className="eyebrow">{t("Prüfung · Sie sind dran", "Review · Your turn")}</span>
      <h1>{t("Antworten bewerten", "Review answers")}</h1>
      {c.profile.questions.map((q) => (
        <section className="sec" key={q.id}>
          <h2>{catalog(q.title)}</h2>
          <p>
            {catalog(c.answers[q.id].choice)} · {c.answers[q.id].note}
          </p>
          <details open>
            <summary>{t("Nachweis und Prüfkriterium", "Evidence and assessment criterion")}</summary>
            <p>{c.answers[q.id].evidence?.name || t("Kein Nachweis angefügt.", "No evidence attached.")}</p>
            <pre>{c.answers[q.id].evidence?.text}</pre>
            <p>
              {catalog(q.guidance)} <small>{catalog(q.source)}</small>
            </p>
          </details>
          <label>
            {t("Bewertung ·", "Review ·")} {catalog(q.topic)}
            <select
              required
              value={items[q.id]?.rating || ""}
              onChange={(e) => amend(q.id, "rating", e.target.value)}
            >
              <option value="">{t("Bitte wählen", "Select")}</option>
              {ratings.map((v) => (
                <option key={v} value={v}>{catalog(v)}</option>
              ))}
            </select>
          </label>
          <label>
            {t("Feststellung ·", "Finding ·")} {catalog(q.topic)}
            <textarea
              required
              maxLength={1500}
              value={items[q.id]?.finding || ""}
              onChange={(e) => amend(q.id, "finding", e.target.value)}
            />
          </label>
          <label>
            {t("Empfehlung ·", "Recommendation ·")} {catalog(q.topic)}
            <textarea
              required
              maxLength={1000}
              value={items[q.id]?.recommendation || ""}
              onChange={(e) => amend(q.id, "recommendation", e.target.value)}
            />
          </label>
        </section>
      ))}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy} className="btn p">
        {t("Bericht verbindlich freigeben", "Approve final report")}
        <ArrowRight />
      </button>
    </form>
  );
}
