import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useState } from "react";
import { api, message } from "./api";
import type { CaseRecord, CaseResult, WorkItem } from "./caseTypes";

export function requestsFor(c: CaseRecord, question: string) {
  return (c.work_items ?? []).filter(w => w.question_id === question && ["clarification", "evidence_request"].includes(w.type ?? ""));
}
export const waiting = (w: WorkItem) => !w.needs_review && ["Offen", "In Bearbeitung", "Nacharbeit"].includes(w.status);
export function requestStatus(w: WorkItem) {
  if (w.needs_review) return "Zuordnung prüfen";
  if (waiting(w)) return "Beim Kunden";
  return ({ "Zur Pruefung": "Antwort eingegangen", Rueckfrage: "Kunde hat eine Rückfrage", Zurueckgezogen: "Zurückgezogen" } as Record<string, string>)[w.status] ?? w.status;
}

type Props = {
  c: CaseRecord; criterion: string; question: string; canSend: boolean;
  endpoint: (path: string) => string; update: (r: CaseResult) => void;
};
export function QuestionRequests({ c, criterion, question, canSend, endpoint, update }: Props) {
  const items = requestsFor(c, question);
  const [kind, select] = useState(""), [description, write] = useState("");
  const [busy, lock] = useState(false), [error, fail] = useState("");
  const prefix = "/cases/" + c.id + "/";
  async function send() {
    lock(true); fail("");
    try {
      update(await api<CaseResult>(endpoint(prefix + "question-requests"), "POST", {
        criterion_id: criterion, question_id: question, type: kind, description: description.trim(), expected_revision: c.revision,
      }));
      write(""); select("");
    } catch (e) { fail(message(e)); } finally { lock(false); }
  }
  if (!items.length && !canSend) return null;
  return <section><h3>{t("Rückfragen und Nachweise anfordern", "Request clarification or evidence")}</h3>
    {items.map(w => <div className="block" key={w.id}>
      <strong>{caseText(w.title)}</strong> · {caseText(requestStatus(w))}
      <p className="prose">{w.description}</p>
      {w.customer_note && <div><strong>{t("Antwort des Kunden", "Customer reply")}</strong><p className="prose">{w.customer_note}</p></div>}
      {!!w.evidence_ids?.length && <p>{t("Angefügt ·", "Attached ·")} {w.evidence_ids.map(id => c.evidence?.find(e => e.id === id)?.name ?? id).join(", ")}</p>}
      {canSend && !w.needs_review && w.status === "Zur Pruefung" && <ResolveRequest w={w} c={c} endpoint={endpoint} update={update} />}
    </div>)}
    {canSend && (!kind ? <div className="actions">{[["clarification", t("Rückfrage stellen", "Ask a question")], ["evidence_request", t("Nachweis anfordern", "Request evidence")]].map(([value,label]) =>
      <button key={value} className="btn q" disabled={items.some(w => w.type === value && !["Abgeschlossen", "Zurueckgezogen"].includes(w.status))}
        onClick={() => { select(value); fail(""); }}>{label}</button>)}</div> :
      <form className="form" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label>{kind === "clarification" ? t("Was möchten Sie vom Kunden wissen?", "What would you like to ask the customer?") : t("Welche Datei benötigen Sie?", "Which file do you need?")}
          <textarea autoFocus required minLength={15} maxLength={4000} value={description} onChange={e => write(e.target.value)} /></label>
        <div className="actions"><button className="btn p" disabled={busy || description.trim().length < 15}>{t("An Kunden senden", "Send to customer")}</button>
          <button type="button" className="btn q" disabled={busy} onClick={() => { select(""); write(""); }}>{t("Abbrechen", "Cancel")}</button></div>
      </form>)}
    {error && <p role="alert">{error}</p>}
  </section>;
}

function ResolveRequest({ w, c, endpoint, update }: Pick<Props, "c" | "endpoint" | "update"> & { w: WorkItem }) {
  const [note, write] = useState(""), [sample, name] = useState(""), [error, fail] = useState(""), [busy, lock] = useState(false);
  const proof = w.type === "evidence_request";
  async function finish() {
    lock(true); fail("");
    const url = "/cases/" + c.id + "/";
    const path = "work-items/" + w.id + (proof ? "/verify" : "/acknowledge");
    const payload = { data: proof ? { verification_method: "Dokumentenprüfung", verification_sample: sample.trim(), verification_result: note.trim() } : { message: note.trim() } };
    try {
      const { preview_token } = await api<{ preview_token: string }>(endpoint(url + "gate-preview"), "POST", { path, payload, expected_revision: c.revision });
      update(await api<CaseResult>(endpoint(url + path), "POST", { ...payload, expected_revision: c.revision, preview_token }));
    } catch (e) { fail(message(e)); } finally { lock(false); }
  }
  return <details><summary>{proof ? t("Nachweis prüfen", "Review evidence") : t("Antwort abschließen", "Resolve question")}</summary>
    <form className="form" onSubmit={e => {e.preventDefault(); void finish();}}>
      {proof && <label>{t("Geprüfte Datei oder Stichprobe", "File or sample reviewed")}<input required minLength={6} maxLength={500} value={sample} onChange={e => name(e.target.value)} /></label>}
      <label>{proof ? t("Ergebnis der Dokumentenprüfung", "Document review result") : t("Wie klärt die Antwort Ihre Frage?", "How does this reply address your question?")}
        <textarea required minLength={proof ? 15 : 10} maxLength={2000} value={note} onChange={e => write(e.target.value)} /></label>
      <button className="btn q" disabled={busy}>{t("Anfrage abschließen", "Close request")}</button>
      {error && <p role="alert">{error}</p>}
    </form></details>;
}
