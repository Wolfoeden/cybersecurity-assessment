import { catalog } from "./catalog";
import { DeskActions, DeskDialog } from "./DeskActions";
import { ReportSummary } from "./ReportSummary";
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
  const [compose, setCompose] = useState(false);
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
    {c.third_party && findings.length>0 && <ReportSummary criteria={released?.criteria_snapshot ?? c.criteria ?? []} findings={findings} openCriteria={released?.open_criteria ?? active?.preview.draft.open_criteria}/>}
    {!findings.length && <p>{t("Sobald die Fragen eines Themas bewertet sind, erscheinen dessen Feststellungen hier.", "Findings appear here once all questions in a topic have been reviewed.")}</p>}
    {findings.length>0&&c.third_party&&<h3>{t("Bewertungen nach Thema","Reviews by topic")}</h3>}
    {findings.map(f => <details key={f.criterion_id} open={active ? true : undefined}>
      <summary>{catalog(f.title)}{!c.third_party&&" · "+(caseText(f.fulfillment) || t("Bewertet", "Reviewed"))}</summary>
      <ReportFinding review={f} />
    </details>)}
    {pending.length > 0 && !released && <p>{t("Noch offen ·", "Pending ·")} {pending.map(k => catalog(k.title)).join(", ")}</p>}
    {step === "faktenpruefung" && <p>{t("Der Kunde prüft den Berichtsentwurf.", "The customer is checking the draft report.")}</p>}
    {step === "ueberarbeitung" && feedback && <section><h3>{t("Rückmeldung des Kunden", "Customer feedback")}</h3>
      <p>{feedback.message || (feedback.confirmed ? t("Sachverhalte bestätigt.", "Facts confirmed.") : "")}</p>
      {feedback.corrections?.map((f,i) => <p key={i}><strong>{f.title}</strong><br />{f.proposed}</p>)}</section>}
    {(step==="erhebung" || step==="bewertung") && (!c.third_party || !!pending.length) &&
      <DeskActions><button className="btn q" onClick={review}>{t("Bewertungen öffnen", "Open reviews")}</button></DeskActions>}
    {senior && ["erhebung", "bewertung"].includes(step || "") && (!c.third_party || !pending.length) && findings.length > 0 &&
      <DeskActions><button className="btn p" aria-haspopup="dialog" disabled={busy} onClick={()=>setCompose(true)}>
        {active?t("Zur Faktenprüfung senden", "Send for fact-checking"):t("Berichtsentwurf erstellen", "Create draft report")}
      </button></DeskActions>}
    {senior && step === "ueberarbeitung" &&
      <DeskActions><button className="btn p" aria-haspopup="dialog" disabled={busy || !valid.length || (!!c.third_party && !!pending.length)}
        onClick={()=>setCompose(true)}>{t("Bericht zur Freigabe vorbereiten", "Prepare report for approval")}</button></DeskActions>}
    {compose && <DeskDialog title={step==="ueberarbeitung"?t("Rückmeldung prüfen","Review feedback"):t("Faktenprüfung","Fact check")} close={()=>setCompose(false)}>
      {step==="ueberarbeitung"?<>
        <label>{t("Wie wurde die Rückmeldung berücksichtigt?", "How did you address the feedback?")}<textarea value={correction} maxLength={2000} onChange={e => record(e.target.value)} /></label>
        <button className="btn p" disabled={busy || !valid.length || (!!c.third_party && !!pending.length) || correction.trim().length<8}
          onClick={()=>void run(async()=>{
            update(await api<CaseResult>(endpoint(prefix+"process/submit-senior"),"POST",{expected_revision:c.revision,message:correction}));
            setCompose(false);
          })}>{t("Zur Freigabe vorbereiten","Prepare for approval")}</button>
      </>:<>
        <label>{t("Nachricht zur Faktenprüfung", "Fact-check message")}<textarea maxLength={2000} value={note} onChange={e=>{setNote(e.target.value);show(null)}}/></label>
        {active?<button className="btn p" disabled={busy} onClick={()=>void run(async()=>{
          update(await api<CaseResult>(endpoint(prefix+"process/send-draft"),"POST",{message:note,expected_revision:active.revision,preview_token:active.preview_token}));
          show(null);setCompose(false);
        })}>{t("Jetzt an das Unternehmen senden","Send to the company now")}</button>
        :<button className="btn p" disabled={busy||note.trim().length<8} onClick={()=>void run(async()=>{await generate();setCompose(false)})}>{t("Kundenvorschau öffnen","Open customer preview")}</button>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </DeskDialog>}
    {!compose && error && <p role="alert">{error}</p>}
  </section>;
}
