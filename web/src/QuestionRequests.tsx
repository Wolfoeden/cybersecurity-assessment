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
  return <section><h3>Rückfragen und Nachweise anfordern</h3>
    {items.map(w => <div className="block" key={w.id}>
      <strong>{w.title}</strong> · {requestStatus(w)}
      <p className="prose">{w.description}</p>
      {w.customer_note && <div><strong>Antwort des Kunden</strong><p className="prose">{w.customer_note}</p></div>}
      {!!w.evidence_ids?.length && <p>Angefügt · {w.evidence_ids.map(id => c.evidence?.find(e => e.id === id)?.name ?? id).join(", ")}</p>}
      {canSend && !w.needs_review && w.status === "Zur Pruefung" && <ResolveRequest w={w} c={c} endpoint={endpoint} update={update} />}
    </div>)}
    {canSend && (!kind ? <div className="actions">{[["clarification", "Rückfrage stellen"], ["evidence_request", "Nachweis anfordern"]].map(([value,label]) =>
      <button key={value} className="btn q" disabled={items.some(w => w.type === value && !["Abgeschlossen", "Zurueckgezogen"].includes(w.status))}
        onClick={() => { select(value); fail(""); }}>{label}</button>)}</div> :
      <form className="form" onSubmit={e => { e.preventDefault(); void send(); }}>
        <label>{kind === "clarification" ? "Was möchten Sie vom Kunden wissen?" : "Welche Datei benötigen Sie?"}
          <textarea autoFocus required minLength={15} maxLength={4000} value={description} onChange={e => write(e.target.value)} /></label>
        <div className="actions"><button className="btn p" disabled={busy || description.trim().length < 15}>An Kunden senden</button>
          <button type="button" className="btn q" disabled={busy} onClick={() => { select(""); write(""); }}>Abbrechen</button></div>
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
  return <details><summary>{proof ? "Nachweis prüfen" : "Antwort abschließen"}</summary>
    <form className="form" onSubmit={e => {e.preventDefault(); void finish();}}>
      {proof && <label>Geprüfte Datei oder Stichprobe<input required minLength={6} maxLength={500} value={sample} onChange={e => name(e.target.value)} /></label>}
      <label>{proof ? "Ergebnis der Dokumentenprüfung" : "Wie klärt die Antwort Ihre Frage?"}
        <textarea required minLength={proof ? 15 : 10} maxLength={2000} value={note} onChange={e => write(e.target.value)} /></label>
      <button className="btn q" disabled={busy}>Anfrage abschließen</button>
      {error && <p role="alert">{error}</p>}
    </form></details>;
}
