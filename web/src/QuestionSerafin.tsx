import React, { useState } from "react";
import { api, message } from "./api";
import type { CaseRecord, CaseResult, Question, QuestionRun } from "./caseTypes";

type Props = { result: CaseResult; endpoint: (path: string) => string; update: (r: CaseResult) => void; criterion: string; question: Question; note: string;
  editRun: (r: QuestionRun) => void; hasReview: boolean };
type Preview = { preview_token: string; request: { model: string; input: string }; revision: number; selection: object };

export function QuestionSerafin({ result, endpoint, update, criterion, question, note, editRun, hasReview }: Props) {
  const c = result.case, id = question.id, role = result.viewer.case_role;
  const grant = c.question_source_approvals?.[id];
  const approved = !!grant && grant.scope_version === c.scope_version && !grant.revoked_at;
  const url = (suffix: string) => endpoint("/cases/" + c.id + suffix);
  const sourceUrl = (verb: string) => url("/ai-sources/" + criterion + "/" + verb);
  const [reference, ref] = useState(""), [fileId, chooseFile] = useState(""), [excerpt, editExcerpt] = useState("");
  const [answer, editAnswer] = useState(note.slice(0, 700));
  const [replyId, chooseReply] = useState(""), [replyText, editReply] = useState("");
  const [preview, show] = useState<Preview | null>(null), [busy, lock] = useState(false), [error, fail] = useState("");
  const files = (c.evidence ?? []).filter(e => e.question_ids?.includes(id) && e.extracted_text?.trim());
  const replies = (c.work_items ?? []).filter(w => w.question_id === id && w.scope_version === c.scope_version && !w.needs_review &&
    ["clarification", "evidence_request"].includes(w.type ?? "") && ["Zur Pruefung", "Abgeschlossen"].includes(w.status) && w.customer_note);
  const run = c.agent_runs?.findLast(r => r.question_review && r.question_id === id);
  const active = approved && preview?.revision === c.revision ? preview : null;
  async function perform(action: () => Promise<void>) {
    lock(true); fail("");
    try { await action(); } catch (e) { show(null); fail(message(e)); } finally { lock(false); }
  }
  async function buildPreview() {
    let revision = c.revision;
    const ids: string[] = [];
    if (fileId) {
      const body = { expected_revision: revision, evidence_id: fileId, excerpt: excerpt.trim(), checked: true };
      const next = await api<CaseResult>(sourceUrl("release"), "POST", body);
      update(next); revision = next.case.revision;
      const source = next.case.ai_source_releases?.find(s => s.criterion_id === criterion && s.evidence_id === fileId &&
        s.scope_version === c.scope_version && !s.revoked_at && s.excerpt === body.excerpt);
      if (!source) throw new Error("Der gewählte Originalauszug ist nicht mehr verfügbar.");
      ids.push(source.id);
    }
    const selection = { question_review: true, expected_revision: revision, source_ids: ids, answer_question_id: id,
      answer_excerpt: answer.trim(), answer_checked: true, ...(replyId ? { reply_id: replyId, reply_excerpt: replyText.trim() } : {}) };
    const data = await api<Pick<Preview, "request" | "preview_token">>(sourceUrl("preview"), "POST", selection);
    show({ ...data, selection, revision });
  }
  const refresh = () => perform(async () => { update(await api<CaseResult>(url(""))); });
  return <details className="serafin-question"><summary>Serafin zur Frage {run ? "· Entwurf ansehen" : ""}</summary>
    {run && <div className="block"><strong>Bewertungsentwurf · {run.recommendation}</strong>
      <p className="lbl">Stand {new Date(run.at).toLocaleString("de-DE")}{(!approved || run.approval_id !== grant?.id) && " · Frühere Freigabe"}</p>
      {run.claims?.map((claim, i) => <div key={i}><p>{claim.statement}</p><blockquote>{claim.quote}</blockquote>
        <small>{sourceLabel(c, claim.source_id)}</small></div>)}
      {run.missing_information && <p>Offen · {run.missing_information}</p>}{run.review_plan && <p>Nächster Prüfschritt · {run.review_plan}</p>}
      {approved && run.approval_id === grant.id && <button className="btn q" onClick={() => editRun(run)}>
        {hasReview ? "Bewertungsfelder mit Serafins Entwurf befüllen" : "Entwurf bearbeiten"}</button>}
    </div>}
    {role === "senior" && (approved ? <div className="block"><p>Diese Frage ist für den zugeordneten Junior freigegeben. Aktenzeichen · {grant.reference}</p>
      <button className="btn q" disabled={busy} onClick={refresh}>Entwurfsstand aktualisieren</button>
      <button className="btn q" disabled={busy} onClick={() => perform(async () => { update(await api<CaseResult>(url("/question-approval/" + id + "/revoke"), "POST", { expected_revision: c.revision })); })}>Freigabe widerrufen</button></div> :
      <form className="form" onSubmit={e => { e.preventDefault(); void perform(async () => { update(await api<CaseResult>(url("/question-approval/" + id + "/approve"), "POST",
        { expected_revision: c.revision, checked: true, reference })); }); }}>
        <p>Der Junior darf die Kundenantwort, eine Rückmeldung und einen ausgewählten Nachweisauszug dieser Frage nach eigener Prüfung an OpenAI senden.</p>
        <label>Aktenzeichen der dokumentierten Berechtigung<input required minLength={3} maxLength={120} value={reference} onChange={e => ref(e.target.value)} /></label>
        <button className="btn p" disabled={busy}>Diese Frage für OpenAI freigeben</button>
      </form>)}
    {role === "junior" && (!approved ? <><p>Für diese Frage steht die Senior-Freigabe aus.</p><button className="btn q" disabled={busy} onClick={refresh}>Freigabe aktualisieren</button></> :
      c.case_ai_available === false ? <p>Der Modellzugang ist auf diesem Server deaktiviert.</p> :
      active ? <div className="form"><h4>Vorschau für OpenAI · {active.request.model}</h4>
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(JSON.parse(active.request.input), null, 2)}</pre>
        <details><summary>Vollständiger API-Auftrag mit Modellanweisungen</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(active.request, null, 2)}</pre></details>
        <button className="btn p" disabled={busy} onClick={() => perform(async () => { update(await api<CaseResult>(sourceUrl("generate"), "POST", {
          ...active.selection, preview_token: active.preview_token })); show(null); })}>{busy ? "Serafin wertet aus …" : "Vorschau bestätigen und an OpenAI senden"}</button>
        <button className="btn q" disabled={busy} onClick={() => show(null)}>Auswahl ändern</button></div> :
      <form className="form" onSubmit={e => { e.preventDefault(); void perform(buildPreview); }}>
        <label>Auszug aus der Kundenantwort<textarea maxLength={700} value={answer} onChange={e => editAnswer(e.target.value)} /></label>
        {note.length > 700 && <small>Ausgewählt sind höchstens 700 Zeichen. Sie können einen anderen Originalausschnitt einsetzen.</small>}
        {!!replies.length && <label>Kundenrückmeldung<select value={replyId} onChange={e => {
          chooseReply(e.target.value); editReply(replies.find(w => w.id === e.target.value)?.customer_note?.slice(0, 700) || "");
        }}><option value="">Keine mitsenden</option>{replies.map(w => <option key={w.id} value={w.id}>{w.id} · {w.description}</option>)}</select></label>}
        {replyId && <label>Auszug aus der Rückmeldung (bis 700 Zeichen)<textarea required maxLength={700} value={replyText} onChange={e => editReply(e.target.value)} /></label>}
        <label>Nachweis zur Frage<select value={fileId} onChange={e => { chooseFile(e.target.value);
          editExcerpt(files.find(f => f.id === e.target.value)?.extracted_text?.slice(0, 1500) || ""); }}>
          <option value="">Ohne Dokument</option>{files.map(f => <option value={f.id} key={f.id}>{f.name}</option>)}</select></label>
        {fileId && <label>Originalauszug (20 bis 1.500 Zeichen)<textarea required minLength={20} maxLength={1500} value={excerpt} onChange={e => editExcerpt(e.target.value)} /></label>}
        <label className="check"><input type="checkbox" required key={[answer,replyId,replyText,fileId,excerpt].join("|")} />Auswahl auf vertrauliche Angaben geprüft</label>
        <button className="btn p" disabled={busy}>OpenAI-Vorschau ansehen</button>
      </form>)}
    {error && <p role="alert">{error} <button className="btn q" disabled={busy} onClick={refresh}>Fallstand aktualisieren</button></p>}
  </details>;
}

export function sourceLabel(c: CaseRecord, id: string) {
  if (id === "KUNDENANTWORT") return "Kundenantwort";
  if (id === "RUECKMELDUNG") return "Kundenrückmeldung";
  const source = c.ai_source_releases?.find(s => s.id === id);
  return c.evidence?.find(e => e.id === source?.evidence_id)?.name ?? source?.evidence_id ?? id;
}
