import { citationText, knowledgeTitle, trainingLabel } from "./knowledgeLabels";
import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BookOpen, Check, Sparkles } from "lucide-react";
import { DeskDialog } from "./DeskActions";
import { api, message } from "./api";
import { caseText } from "./caseText";
import { catalog } from "./catalog";
import { t } from "./locale";
import type { CaseRecord, CaseResult, Question, QuestionRun } from "./caseTypes";
import "./question-serafin.css";

type Props = {
  result: CaseResult;
  endpoint: (path: string) => string;
  update: (r: CaseResult) => void;
  criterion: string;
  question: Question;
  answer: string;
  note: string;
  editRun: (r: QuestionRun, replace: boolean) => void;
  hasReview: boolean;
  status: string;
  knowledgeCount: number | null;
  knowledgeError: boolean;
};
type Preview = {
  preview_token: string;
  request: { model: string; input: string };
  revision: number;
  selection: object;
};

// Render the request returned by the server, never the editable selection.
type ModelInput = {
  criterion:string;
  assessment_question:{text:string;expected_evidence:string;control_reference:string};
  knowledge?:{key:string;source_title:string;ref:string;heading:string;page:number;text?:string}[];
  sources:{source_id:string;segments:{text:string}[]}[];
};
function PreviewContent({request,record}:{request:Preview["request"];record:CaseRecord}){
  const input:ModelInput=JSON.parse(request.input);
  const q=input.assessment_question;
  return <>
    <p>{t("Diese Daten erhält OpenAI mit dem Modell ","OpenAI will receive these data using ")}<b>{request.model}</b>.</p>
    <div className="sf-context">
      <small>{input.criterion} · {q.control_reference}</small>
      <p>{q.text}</p>
      {!!q.expected_evidence&&<p><b>{t("Erwarteter Nachweis","Expected evidence")} · </b>{q.expected_evidence}</p>}
    </div>
    {input.sources.map(s=><section className="sf-quote" key={s.source_id}>
      <strong>{sourceLabel(record,s.source_id)}</strong>
      <p>{s.segments.map(part=>part.text).join("")}</p>
    </section>)}
    <section className="sf-quote"><strong>{t("Wissensbasis","Knowledge base")}</strong>
      {input.knowledge?.length?input.knowledge.map(k=><div key={k.key}>
        <p>{knowledgeTitle(k)}</p>
        <small>{k.heading}</small>
        {k.text?<p>{k.text}</p>:<small> · {t("Nur Quellenangaben","Reference only")}</small>}
      </div>):<p>{t("Keine passende Fundstelle. Es wird kein Wissenstext übermittelt.","No matching reference. No knowledge text will be sent.")}</p>}
    </section>
    <details><summary>{t("Vollständiger API-Auftrag mit Modellanweisungen","Full API request including model instructions")}</summary>
      <pre className="sf-payload">{JSON.stringify(input,null,2)}</pre>
      <pre className="sf-payload">{JSON.stringify(request,null,2)}</pre>
    </details>
  </>;
}

export function QuestionSerafin(props: Props) {
  const {result, question} = props;
  const [open, toggle] = useState(false);
  const c = result.case;
  const grant = c.question_source_approvals?.[question.id];
  const approval = grant && grant.scope_version === c.scope_version && !grant.revoked_at ? grant : undefined;
  const run = approval && c.agent_runs?.findLast(r => r.question_review && r.question_id === question.id &&
    !r.direct_draft && r.approval_id === approval.id && (r.scope_version === undefined || r.scope_version === c.scope_version));
  return <>
    <button type="button" className="btn sf-trigger" aria-haspopup="dialog" onClick={()=>toggle(true)}>
      <Sparkles size={16} aria-hidden="true"/>
      {run ? t("Bisherigen Entwurf ansehen", "View earlier draft") : result.viewer.case_role==="senior"
        ? (approval?t("Junior-Freigabe verwalten","Manage junior approval"):t("Für Junior freigeben","Approve for junior"))
        : t("Mit Serafin bewerten", "Review with Serafin")}
    </button>
    {open && <Session {...props} approval={approval} run={run} close={()=>toggle(false)} />}
  </>;
}

type Active = Props & { approval?: {id:string; reference:string}; run?: QuestionRun; close:()=>void };

function Session({result,endpoint,update,criterion,question,note,answer,editRun,hasReview,status,knowledgeCount,knowledgeError,
  approval,run,close}:Active) {
  const c = result.case, id = question.id, senior = result.viewer.case_role === "senior";
  const url = (suffix: string) => endpoint("/cases/" + c.id + suffix);
  const sourceUrl = (verb: string) => url("/ai-sources/" + criterion + "/" + verb);
  const assigned = (c.evidence ?? []).filter(e => e.question_ids?.includes(id));
  const files = assigned.filter(e => (e.extracted_text?.trim().length ?? 0) >= 20);
  const replies = (c.work_items ?? []).filter(w => w.question_id === id && w.scope_version === c.scope_version && !w.needs_review &&
    ["clarification","evidence_request"].includes(w.type ?? "") && ["Zur Pruefung","Abgeschlossen"].includes(w.status) && w.customer_note);
  const [reference, ref] = useState("");
  const [fileId, chooseFile] = useState(files.length === 1 ? files[0].id : "");
  const file = files.find(f=>f.id===fileId);
  const [excerpt, editExcerpt] = useState(file?.extracted_text?.slice(0,1500) ?? "");
  const [answerText, editAnswer] = useState(note.slice(0,700));
  const [replyId, chooseReply] = useState("");
  const [replyText, editReply] = useState("");
  const [preview, show] = useState<Preview|null>(null);
  const [view, change] = useState<"choose"|"preview"|"draft">(run?"draft":"choose");
  const [busy, lock] = useState(false), [error, fail] = useState(""), [replace, overwrite] = useState(false);
  const [checked, check] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  const invalid = !approval && !/^[\p{L}\p{N}][\p{L}\p{N} ._/-]{2,119}$/u.test(reference.trim());
  const invalidExcerpt = file && (excerpt.trim().length<20 || !file.extracted_text?.includes(excerpt.trim()));
  const active = approval && preview?.revision === c.revision ? preview : null;
  const step = view==="preview" && active ? 2 : view==="draft" && run ? 3 : 1;
  useEffect(()=>{
    const dialog = section.current?.closest("dialog");
    if (dialog) dialog.scrollTop=0;
    section.current?.focus({preventScroll:true});
  },[step]);
  async function perform(action:()=>Promise<void>){
    if(busy)return;
    lock(true);fail("");
    try { await action(); } catch(e) {show(null);fail(message(e));} finally {lock(false);}
  }
  async function approve(){
    const next=await api<CaseResult>(url("/question-approval/"+id+"/approve"),"POST",
      { expected_revision:c.revision, checked:true, reference:reference.trim() });
    update(next);
    return next.case.revision;
  }
  async function buildPreview(){
    let revision=approval ? c.revision : await approve();
    const ids:string[]=[];
    if(fileId){
      const body={expected_revision:revision,question_review:true,answer_question_id:id,evidence_id:fileId,excerpt:excerpt.trim(),checked:true};
      const next=await api<CaseResult>(sourceUrl("release"),"POST",body);
      update(next); revision=next.case.revision;
      const source=next.case.ai_source_releases?.findLast(s=>s.criterion_id===criterion && s.question_id===id &&
        s.evidence_id===fileId && s.scope_version===c.scope_version && !s.revoked_at && s.excerpt===body.excerpt);
      if(!source)throw new Error(t("Der Originalauszug ist nicht mehr verfügbar.","The selected original excerpt is no longer available."));
      ids.push(source.id);
    }
    const selection={question_review:true,expected_revision:revision,source_ids:ids,answer_question_id:id,
      answer_excerpt:answerText.trim(),answer_checked:true,...(replyId?{reply_id:replyId,reply_excerpt:replyText.trim()}:{})};
    const data=await api<Pick<Preview,"request"|"preview_token">>(sourceUrl("preview"),"POST",selection);
    show({...data,selection,revision});change("preview");
  }
  async function generate(){
    if(!active)return;
    const next=await api<CaseResult>(sourceUrl("generate"),"POST",{
      ...active.selection,preview_token:active.preview_token,preview_confirmed:true});
    update(next);show(null);change("draft");
  }
  function reset(){
    fail("");show(null);change("choose");check(false);overwrite(false);
  }
  const trusted = run?.knowledge_sources?.filter(s=>s.question_id===id && !trainingLabel(s.label))??[];
  const different = !!status && status!==run?.recommendation;
  const documentId = "sf-permission-"+id;
  return <DeskDialog title={t("Serafin · Bewertung","Serafin · Review")} close={close} busy={busy} wide>
    <div ref={section} className="sf-session" tabIndex={-1}>
      <div className="sf-steps" aria-label={t("Ablauf","Steps")}>
        {[t("Quellen","Sources"),t("OpenAI-Vorschau","OpenAI preview"),t("Entwurf","Draft")].map((label,i)=>
          <span key={i} aria-current={step===i+1 ? "step" : undefined} data-done={step>i+1}>{step>i+1?<Check size={14}/>:i+1} {label}</span>)}
      </div>
      <strong className="sf-question">{catalog(question.question)}</strong>
      {step===1 && <>
        {view==="preview" && !active && <p role="status">{t("Der Fall hat sich geändert. Prüfen Sie die Auswahl erneut.","The case has changed. Check your selection again.")}</p>}
        {!senior && !approval ? <>
          <p>{t("Für diese Frage steht die Senior-Freigabe aus.","Awaiting senior approval for this question.")}</p>
          <button type="button" className="btn q" disabled={busy} onClick={()=>perform(async()=>update(await api<CaseResult>(url(""))))}>{t("Freigabe aktualisieren","Refresh approval")}</button>
        </> : c.case_ai_available===false ?
          <p role="status">{t("Der Modellzugang ist auf diesem Server deaktiviert. Die interne Wissensbasis bleibt unter den Nachweisen verfügbar.","Model access is disabled on this server. You can still consult the internal knowledge base below the evidence.")}</p> :
          <form className="sf-form" onSubmit={e=>{e.preventDefault();if(checked && answer && !invalid && !invalidExcerpt)void perform(buildPreview)}}>
            <fieldset disabled={busy}>
              <section className="sf-context">
                <small>{t("Kundenantwort","Customer answer")}</small>
                <p>{answer || t("Keine Einzelantwort eingereicht","No individual answer submitted")}</p>
                <span><BookOpen size={16}/>{knowledgeError?t("Wissensbasis konnte nicht geladen werden","Couldn't load the knowledge base"):knowledgeCount===null?t("Wissensbasis wird geprüft","Checking the knowledge base"):knowledgeCount
                  ? t("Passende Fundstellen in der Wissensbasis","Matching knowledge references")+" · "+knowledgeCount
                  : t("Keine passende Fundstelle in der Wissensbasis","No matching knowledge reference")}</span>
              </section>
              {!!note&&<label>{t("Zusatz zur Kundenantwort","Customer comment")}
                <textarea maxLength={700} value={answerText} onChange={e=>{editAnswer(e.target.value);check(false)}} />
                {note.length>700&&<small>{t("Gekürzt auf 700 Zeichen. Sie können einen anderen Originalauszug wählen.","Shortened to 700 characters. You can choose another original excerpt.")}</small>}
              </label>}
              {!!replies.length&&<label>{t("Nachgereichte Antwort","Follow-up reply")}<select value={replyId} onChange={e=>{
                chooseReply(e.target.value);editReply(replies.find(w=>w.id===e.target.value)?.customer_note?.slice(0,700)||"");check(false);
              }}><option value="">{t("Keine mitsenden","Do not include")}</option>{replies.map(w=><option key={w.id} value={w.id}>{w.id} · {w.description}</option>)}</select></label>}
              {replyId&&<label>{t("Originalauszug der Rückmeldung","Original reply excerpt")}<textarea required maxLength={700} value={replyText} onChange={e=>{editReply(e.target.value);check(false)}}/>
                {(replies.find(w=>w.id===replyId)?.customer_note?.length??0)>700&&<small>{t("Gekürzt auf 700 Zeichen.","Shortened to 700 characters.")}</small>}</label>}
              {assigned.length>files.length && <small>{t("Kein auswertbarer Text (mindestens 20 Zeichen) in","No readable text (at least 20 characters) in")} {assigned.filter(f=>!files.includes(f)).map(f=>f.name).join(", ")}.</small>}
              {!!files.length&&<label>{t("Nachweis zur Frage","Evidence for this question")}<select value={fileId} onChange={e=>{
                chooseFile(e.target.value);editExcerpt(files.find(f=>f.id===e.target.value)?.extracted_text?.slice(0,1500)||"");check(false);
              }}><option value="">{t("Ohne Dokument","Without a document")}</option>{files.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>}
              {file ? <label>{t("Originalauszug","Original excerpt")}<textarea required minLength={20} maxLength={1500} value={excerpt} onChange={e=>{editExcerpt(e.target.value);check(false)}}/>
                {invalidExcerpt && <small role="alert">{t("Wählen Sie mindestens 20 zusammenhängende Zeichen aus dem Original.","Select at least 20 consecutive characters from the original.")}</small>}
                <small>{excerpt.length} / 1.500 {t("Zeichen","characters")}{(file.extracted_text?.length??0)>1500&&t(" · Gekürzt. Anderer Originalauszug möglich."," · Shortened. You can select a different excerpt.")}</small>
              </label> : <p className="lbl">{t("Ohne Dokument kann Serafin die Umsetzung nicht belegen. Sie kann offene Punkte und den fehlenden Nachweis benennen.","Without evidence, Serafin can identify gaps and suggest the proof you need, but cannot verify implementation.")}</p>}
              {approval ? <div className="sf-split"><small>{t("Freigabe","Approval")} · {approval.reference}</small>
                {senior&&<button type="button" className="desk-link" onClick={()=>perform(async()=>{
                  update(await api<CaseResult>(url("/question-approval/"+id+"/revoke"),"POST",{expected_revision:c.revision}));reset();
                })}>{t("Freigabe widerrufen","Revoke approval")}</button>}</div> :
                <label>{t("Verweis auf die KI-Freigabe","AI authorisation reference")}
                  <input id={documentId} placeholder={t("z. B. Aktenzeichen der Einwilligung","e.g. reference to the recorded consent")} minLength={3} maxLength={120} required value={reference} onChange={e=>{ref(e.target.value);check(false)}}/>
                  {invalid && (reference || checked) && <small role="alert">{t("Mindestens drei Zeichen. Beginnen Sie mit einem Buchstaben oder einer Ziffer. Erlaubt sind außerdem Leerzeichen, Punkt, Unterstrich, / und -.","Enter at least three characters starting with a letter or digit. Spaces, full stops, underscores, / and - are also allowed.")}</small>}
                  <small>{t("Die Freigabe gilt für diese Frage. Sie oder der zugeordnete Junior können nach Prüfung der Vorschau an OpenAI senden.","This approval covers this question. You or the assigned junior can send it to OpenAI after checking the preview.")}</small>
                </label>}
              <label className="check"><input type="checkbox" required checked={checked} onChange={e=>check(e.target.checked)}/>{t("Ich habe die Auswahl auf vertrauliche Angaben geprüft.","I have checked the selection for confidential information.")}</label>
              <div className="sf-actions">
                {senior&&!approval&&<button type="button" className="desk-link" disabled={!checked||invalid} onClick={e=>{
                  if(e.currentTarget.form?.reportValidity())void perform(async()=>{await approve();close()});
                }}>{t("Nur freigeben","Approve only")}</button>}
                {run&&<button type="button" className="desk-link" onClick={()=>change("draft")}>{t("Zum Entwurf","Back to draft")}</button>}
                <button className="btn p" disabled={!checked||!answer||invalid||!!invalidExcerpt}>{busy?t("Vorschau wird erstellt …","Preparing preview…"):approval?t("OpenAI-Vorschau ansehen","View OpenAI preview"):t("Freigeben und Vorschau öffnen","Approve and preview")} <ArrowRight size={16}/></button>
              </div>
              <small>{t("Bis zur Bestätigung der Vorschau bleiben alle Angaben bei XPORTAL.","All data stays with XPORTAL until you confirm the preview.")}</small>
            </fieldset>
          </form>}
      </>}
      {step===2 && active && <>
        <PreviewContent request={active.request} record={c} />
        <div className="sf-actions">
          <button type="button" className="desk-link" disabled={busy} onClick={reset}><ArrowLeft size={15}/>{t("Auswahl ändern","Edit selection")}</button>
          <button type="button" className="btn p" disabled={busy} onClick={()=>perform(generate)}>{busy?t("Serafin wertet aus …","Serafin is analysing …"):t("Vorschau bestätigen und an OpenAI senden","Confirm preview and send to OpenAI")}</button>
        </div>
      </>}
      {step===3 && run && <>
        <section className="sf-context">
          <small>{t("Empfehlung","Recommendation")} · {new Date(run.at).toLocaleString(t("de-DE","en-GB"))}</small>
          <strong>{caseText(run.recommendation)}</strong>
          {run.draft&&<><p>{run.draft.finding}</p><p>{run.draft.rationale}</p></>}
          {run.draft?.recommendation&&<p><b>{t("Nächster Schritt","Next step")} · </b>{run.draft.recommendation}</p>}
          {run.draft?.risk&&<p><b>{t("Risiko","Risk")} · </b>{run.draft.risk} {run.draft.impact&&run.draft.likelihood?`(${run.draft.impact} × ${run.draft.likelihood})`:""}</p>}
          {run.draft?.finding_verification&&<p><b>{t("Nachprüfung","Verification")} · </b>{run.draft.finding_verification}{run.draft.finding_target_date&&" · "+new Date(run.draft.finding_target_date+"T12:00:00").toLocaleDateString(t("de-DE","en-GB"))}</p>}
          {run.missing_information&&run.missing_information!==run.draft?.recommendation&&<p>{t("Offen","Open")} · {run.missing_information}</p>}
          <p>{t("Prüfplan","Review plan")} · {run.draft?.check_plan||run.review_plan}</p>
        </section>
        <div className="sf-citations"><strong>{t("Zitate aus dem Fall","Case evidence")}</strong>
          {run.claims?.map((claim,i)=><div key={i}><small>{sourceLabel(c,claim.source_id)}</small><blockquote>„{claim.quote}“</blockquote>{!run.draft&&<p>{claim.statement}</p>}</div>)}
          {!run.claims?.length&&<p>{t("Keine bestätigbare Textstelle.","No verifiable quote.")}</p>}
          <strong>{t("Fachliche Grundlage","Knowledge references")}</strong>
          {trusted.length?trusted.map(s=><p key={s.key}>{citationText(s.label)}</p>):<p>{t("Keine Fundstelle aus der Wissensbasis im Entwurf.","No knowledge reference in this draft.")}</p>}
        </div>
        {hasReview&&<label className="check"><input type="checkbox" checked={replace} onChange={e=>overwrite(e.target.checked)}/>{t("Vorhandene Entwurfsfelder ersetzen","Replace existing draft fields")}</label>}
        {different&&!replace&&<small>{t("Ihr Ergebnis weicht ab. Vergleichen Sie beide Bewertungen vor dem Ersetzen.","Your result differs. Compare both reviews before replacing yours.")}</small>}
        <div className="sf-actions">
          <button type="button" className="desk-link" onClick={reset}>{t("Quellen ändern","Change sources")}</button>
          <button type="button" className="btn p" disabled={different&&!replace} onClick={()=>{editRun(run,replace);close()}}>
            {hasReview&&!replace?t("Leere Felder füllen","Fill empty fields"):t("Entwurf übernehmen","Apply draft")}</button>
        </div>
        <small>{t("Sie können alle Vorschläge vor dem Speichern bearbeiten. Die Bewertung bestätigen Sie separat.","You can edit every suggestion before saving. Confirm the assessment separately.")}</small>
      </>}
      {error&&<p role="alert">{error} <button type="button" className="desk-link" disabled={busy} onClick={()=>perform(async()=>{update(await api<CaseResult>(url("")));reset()})}>{t("Fallstand aktualisieren","Refresh case")}</button></p>}
    </div>
  </DeskDialog>;
}
export function sourceLabel(c: CaseRecord, id: string, run?:QuestionRun) {
  if (id === "KUNDENANTWORT") return t("Kundenantwort", "Customer answer");
  if (id === "RUECKMELDUNG") return t("Kundenrückmeldung", "Customer feedback");
  const source = run?.direct_sources?.find(s => s.id===id && s.question_id===run.question_id) ?? c.ai_source_releases?.find(s => s.id === id);
  return c.evidence?.find(e => e.id === source?.evidence_id)?.name ?? source?.evidence_id ?? id;
}
