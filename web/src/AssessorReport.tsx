import React, { useState } from "react";
import { api, message } from "./api";
import type { CaseRecord, CaseResult } from "./caseTypes";

type Finding = NonNullable<NonNullable<CaseRecord["draft"]>["findings"]>[number] & { fulfillment?: string };
type Preview = { preview_token: string; revision: number; preview: { draft: { findings: Finding[]; open_criteria?: string[] } } };

export function AssessorReport({ result, endpoint, update, review }: {
  result: CaseResult; endpoint: (p: string) => string; update: (r: CaseResult) => void; review: () => void;
}) {
  const c = result.case, step = c.process?.step, senior = result.viewer.case_role === "senior";
  const prefix = "/cases/" + c.id + "/";
  const [preview, show] = useState<Preview | null>(null);
  const [note, setNote] = useState("Bitte prüfen Sie die Sachverhalte im Bericht und teilen Sie uns etwaige Korrekturen mit.");
  const [correction, record] = useState("");
  const [busy, lock] = useState(false), [error, fail] = useState("");
  const valid = (c.criteria || []).filter(k => {
    const r = c.reviews?.[k.id];
    return r?.state === "freigegeben" && !r.needs_review && r.scope_version === c.scope_version;
  });
  const pending = (c.criteria || []).filter(k => !valid.includes(k));
  const active = preview?.revision === c.revision ? preview : null;
  const released = c.reports?.at(-1);
  const findings: Finding[] = active?.preview.draft.findings || (step === "faktenpruefung" ? c.draft?.findings : null) ||
    (released ? Object.entries(released.reviews || {}).map(([criterion_id, f]) => ({ criterion_id, title: released.criteria_snapshot?.find(k => k.id === criterion_id)?.title || criterion_id, ...f })) :
    valid.map(k => ({ criterion_id: k.id, title: k.title, ...c.reviews![k.id] })));
  const feedback = c.fact_feedback?.at(-1);
  async function run(work: () => Promise<void>) {
    fail(""); lock(true);
    try { await work(); } catch (e) { fail(message(e)); } finally { lock(false); }
  }
  async function generate() {
    let revision = c.revision;
    if (step === "erhebung") {
      const r = await api<CaseResult>(endpoint(prefix + "process/start-assessment"), "POST", { expected_revision: revision });
      update(r); revision = r.case.revision;
    }
    show(await api<Preview>(endpoint(prefix + "gate-preview"), "POST", {
      path: "process/send-draft", payload: { message: note }, expected_revision: revision,
    }));
  }
  return <section className="card sheet assessor-detail"><h2>{released ? "Prüfbericht" : active ? "Kundenvorschau" : "Berichtsentwurf"}</h2>
    {c.scope && <p><strong>Prüfumfang</strong><br />{c.scope}</p>}
    {!findings.length && <p>Sobald die Fragen eines Themas bewertet sind, erscheinen dessen Feststellungen hier.</p>}
    {findings.map(f => <details key={f.criterion_id} open={active ? true : undefined}><summary>{f.title} · {("fulfillment" in f && f.fulfillment) || "Bewertet"}</summary><p className="prose">{f.finding}</p><p className="prose">{f.rationale}</p></details>)}
    {pending.length > 0 && !released && <p>Noch offen · {pending.map(k => k.title).join(", ")}</p>}
    {step === "faktenpruefung" && <p>Der Kunde prüft den Berichtsentwurf.</p>}
    {step === "ueberarbeitung" && feedback && <section><h3>Rückmeldung des Kunden</h3>
      <p>{feedback.message || (feedback.confirmed ? "Sachverhalte bestätigt." : "")}</p>
      {feedback.corrections?.map((f,i) => <p key={i}><strong>{f.title}</strong><br />{f.proposed}</p>)}</section>}
    {["erhebung", "bewertung", "ueberarbeitung"].includes(step || "") && <button className="btn q" onClick={review}>Bewertungen öffnen</button>}
    {senior && ["erhebung", "bewertung"].includes(step || "") && findings.length > 0 && <div className="form">
      <label>Nachricht zur Faktenprüfung<textarea maxLength={2000} value={note} onChange={e => { setNote(e.target.value); show(null); }} /></label>
      {active ? <button className="btn p" disabled={busy} onClick={() => void run(async () => {
        update(await api<CaseResult>(endpoint(prefix + "process/send-draft"), "POST", { message: note, expected_revision: active.revision, preview_token: active.preview_token }));
        show(null);
      })}>Zur Faktenprüfung senden</button> : <button className="btn p" disabled={busy || note.trim().length < 8} onClick={() => void run(generate)}>Berichtsentwurf erstellen</button>}
    </div>}
    {senior && step === "ueberarbeitung" && <div className="form"><label>Wie wurde die Rückmeldung berücksichtigt?<textarea value={correction} maxLength={2000} onChange={e => record(e.target.value)} /></label>
      <button className="btn p" disabled={busy || !valid.length || correction.trim().length < 8} onClick={() => void run(async () => {
        update(await api<CaseResult>(endpoint(prefix + "process/submit-senior"), "POST", { expected_revision: c.revision, message: correction }));
      })}>Bericht zur Freigabe vorbereiten</button></div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
