import { catalog } from "./catalog";
import { ReportFinding } from "./ReportFinding";
import { caseText } from "./caseText";
import { t } from "./locale";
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
  const [note, setNote] = useState(() => t("Bitte prüfen Sie die Sachverhalte im Bericht und teilen Sie uns etwaige Korrekturen mit.", "Please check the facts in the report and let us know if any corrections are needed."));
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
  return <section className="card sheet assessor-detail"><h2>{released ? t("Prüfbericht", "Assessment report") : active ? t("Kundenvorschau", "Customer preview") : t("Berichtsentwurf", "Draft report")}</h2>
    {c.scope && <p><strong>{t("Prüfumfang", "Scope")}</strong><br />{c.scope}</p>}
    {!findings.length && <p>{t("Sobald die Fragen eines Themas bewertet sind, erscheinen dessen Feststellungen hier.", "Findings appear here once all questions in a topic have been reviewed.")}</p>}
    {findings.map(f => <details key={f.criterion_id} open={active ? true : undefined}>
      <summary>{catalog(f.title)} · {caseText(f.fulfillment) || t("Bewertet", "Reviewed")}</summary>
      <ReportFinding review={f} />
    </details>)}
    {pending.length > 0 && !released && <p>{t("Noch offen ·", "Pending ·")} {pending.map(k => catalog(k.title)).join(", ")}</p>}
    {step === "faktenpruefung" && <p>{t("Der Kunde prüft den Berichtsentwurf.", "The customer is checking the draft report.")}</p>}
    {step === "ueberarbeitung" && feedback && <section><h3>{t("Rückmeldung des Kunden", "Customer feedback")}</h3>
      <p>{feedback.message || (feedback.confirmed ? t("Sachverhalte bestätigt.", "Facts confirmed.") : "")}</p>
      {feedback.corrections?.map((f,i) => <p key={i}><strong>{f.title}</strong><br />{f.proposed}</p>)}</section>}
    {["erhebung", "bewertung", "ueberarbeitung"].includes(step || "") && <button className="btn q" onClick={review}>{t("Bewertungen öffnen", "Open reviews")}</button>}
    {senior && ["erhebung", "bewertung"].includes(step || "") && findings.length > 0 && <div className="form">
      <label>{t("Nachricht zur Faktenprüfung", "Fact-check message")}<textarea maxLength={2000} value={note} onChange={e => { setNote(e.target.value); show(null); }} /></label>
      {active ? <button className="btn p" disabled={busy} onClick={() => void run(async () => {
        update(await api<CaseResult>(endpoint(prefix + "process/send-draft"), "POST", { message: note, expected_revision: active.revision, preview_token: active.preview_token }));
        show(null);
      })}>{t("Zur Faktenprüfung senden", "Send for fact-checking")}</button> : <button className="btn p" disabled={busy || note.trim().length < 8} onClick={() => void run(generate)}>{t("Berichtsentwurf erstellen", "Create draft report")}</button>}
    </div>}
    {senior && step === "ueberarbeitung" && <div className="form"><label>{t("Wie wurde die Rückmeldung berücksichtigt?", "How did you address the feedback?")}<textarea value={correction} maxLength={2000} onChange={e => record(e.target.value)} /></label>
      <button className="btn p" disabled={busy || !valid.length || correction.trim().length < 8} onClick={() => void run(async () => {
        update(await api<CaseResult>(endpoint(prefix + "process/submit-senior"), "POST", { expected_revision: c.revision, message: correction }));
      })}>{t("Bericht zur Freigabe vorbereiten", "Prepare report for approval")}</button></div>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
