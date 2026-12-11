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
      <span className="eyebrow">Prüfung · Sie sind dran</span>
      <h1>Antworten bewerten</h1>
      {c.profile.questions.map((q) => (
        <section className="sec" key={q.id}>
          <h2>{q.title}</h2>
          <p>
            {c.answers[q.id].choice} · {c.answers[q.id].note}
          </p>
          <details open>
            <summary>Nachweis und Prüfkriterium</summary>
            <p>{c.answers[q.id].evidence?.name || "Kein Nachweis angefügt."}</p>
            <pre>{c.answers[q.id].evidence?.text}</pre>
            <p>
              {q.guidance} <small>{q.source}</small>
            </p>
          </details>
          <label>
            Bewertung · {q.topic}
            <select
              required
              value={items[q.id]?.rating || ""}
              onChange={(e) => amend(q.id, "rating", e.target.value)}
            >
              <option value="">Bitte wählen</option>
              {ratings.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Feststellung · {q.topic}
            <textarea
              required
              maxLength={1500}
              value={items[q.id]?.finding || ""}
              onChange={(e) => amend(q.id, "finding", e.target.value)}
            />
          </label>
          <label>
            Empfehlung · {q.topic}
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
        Bericht verbindlich freigeben
        <ArrowRight />
      </button>
    </form>
  );
}
