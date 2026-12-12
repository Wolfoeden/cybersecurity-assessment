import React, { useRef, useState } from "react";
import { ChevronDown, LoaderCircle, Sparkles } from "lucide-react";
import { t } from "./locale";
import { caseText } from "./caseText";
import { api, message } from "./api";
import type { CaseRecord, CaseResult, QuestionRun, Task } from "./caseTypes";
import { citationText, trainingLabel } from "./knowledgeLabels";
import { sourceLabel } from "./QuestionSerafin";

type Selection = {
  note: string;
  evidence: {evidence_id:string;excerpt:string}[];
  reply_id?:string;
  reply_excerpt?:string;
};

function inputs(c:CaseRecord, task:Task, question:string){
  const followUps=(c.work_items??[]).filter(r=>r.question_id===question && r.criterion_id===task.criterion_id &&
    r.scope_version===c.scope_version && !r.needs_review && r.customer_submitted_at &&
    ["evidence_request","clarification"].includes(r.type??"") && ["Zur Pruefung","Abgeschlossen"].includes(r.status));
  const files = (c.evidence??[]).filter(f=>{
    if(!f.question_ids?.includes(question) || !f.criterion_ids?.includes(task.criterion_id) ||
      !(f.uploaded_by==="customer" || f.imported_by?.includes("customer")) || (f.extracted_text?.trim().length??0)<20) return false;
    const requested=c.work_items?.some(r=>r.question_id===question && r.evidence_ids?.includes(f.id));
    return !requested || followUps.some(r=>r.evidence_ids?.includes(f.id));
  });
  const replies=followUps.filter(r=>r.customer_note?.trim())
    .sort((a,b)=>b.customer_submitted_at!.localeCompare(a.customer_submitted_at!));
  const note=task.sub_answers?.[question]?.note??"";
  const recent = new Set(followUps.flatMap(r=>r.evidence_ids??[]));
  files.sort((a,b)=>Number(recent.has(b.id))-Number(recent.has(a.id)));
  const initial:Selection = {
    note:note.slice(0,700),
    evidence:files.slice(0,3).map(f=>({evidence_id:f.id,excerpt:f.extracted_text!.trim().slice(0,1500)})),
    ...(replies.length?{reply_id:replies[0].id,reply_excerpt:replies[0].customer_note!.slice(0,700)}:{})
  };
  return {files,replies,note,initial};
}

export type DraftLock={pending:string;start:(id:string)=>void;end:()=>void};

type Props = {
  record: CaseRecord;task:Task;question:string;lock:DraftLock;
  endpoint:(path:string)=>string; update:(r:CaseResult)=>void;
  apply:(r:QuestionRun,replace:boolean)=>void;origin?:string;status:string;
  disabled:boolean;hasReview:boolean;
};

export function useDirectDraft({record:c,task,question,lock,endpoint,update,apply,origin,status,disabled,hasReview}:Props){
  const {files,replies,note,initial}=inputs(c,task,question);
  const [picked,select]=useState<{selection:Selection;revision:number}>();
  const [error,fail]=useState("");
  const choice=picked?.selection??initial;
  const {evidence}=choice;
  const change=(patch:Partial<Selection>)=>{select({selection:{...choice,...patch},revision:c.revision});fail("")};
  const busy=lock.pending===question;
  const waiting=!!lock.pending || disabled;
  const sending=useRef(false);
  const details=useRef<HTMLDetailsElement>(null);
  const latest=useRef({record:c,apply,status,origin});
  latest.current={record:c,apply,status,origin};
  const run=c.agent_runs?.findLast(r=>r.direct_draft && r.question_review && r.question_id===question &&
    !r.stale && r.scope_version===c.scope_version);
  const canUse=!!run && !picked && !origin;
  const buttonTitle=busy?t("Serafin prüft …","Reviewing…"):canUse?t("Entwurf einsetzen","Apply draft"):
    run?t("Neu bewerten","Reassess"):t("Mit Serafin bewerten","Review with Serafin");
  function showError(text:string) {
    fail(text);
    if(details.current)details.current.open=true;
  }
  async function create(force=false){
    if(waiting || sending.current)return;
    if(!force && canUse && run){
      lock.start(question);
      latest.current.apply(run,false);
      lock.end();
      return;
    }
    if(picked && picked.revision!==c.revision){
      select(undefined);
      showError(t("Der Fall hat sich geändert. Die aktuelle Auswahl ist unten sichtbar. Bitte erneut starten.","The case changed. Check the updated selection below and start again."));
      lock.start(question);lock.end();
      return;
    }
    const invalid=evidence.some(s=>s.excerpt.trim().length<20 || !files.find(f=>f.id===s.evidence_id)?.extracted_text?.includes(s.excerpt.trim()));
    const reply=replies.find(r=>r.id===choice.reply_id);
    if(invalid || !note.includes(choice.note.trim()) || (choice.reply_id && (!choice.reply_excerpt?.trim()|| !reply?.customer_note?.includes(choice.reply_excerpt.trim())))){
      showError(t("Bitte wörtliche Auszüge verwenden. Für ein Dokument sind mindestens 20 Zeichen nötig.","Use verbatim excerpts of at least 20 characters for documents."));
      lock.start(question);lock.end();
      return;
    }
    sending.current=true;
    fail("");lock.start(question);
    try {
      const result=await api<CaseResult>(endpoint("/cases/"+c.id+"/ai-sources/"+task.criterion_id+"/draft"),"POST",{
        expected_revision:c.revision,action:"create_draft",answer_question_id:question,
        answer_excerpt:choice.note.trim(), evidence:evidence.map(s=>({...s,excerpt:s.excerpt.trim()})),
        ...(choice.reply_id?{reply_id:choice.reply_id,reply_excerpt:choice.reply_excerpt?.trim()}:{})
      });
      const generated=result.case.agent_runs?.findLast(r=>r.direct_draft && !r.stale && r.question_review && r.question_id===question &&
        r.request_revision===c.revision && r.scope_version===c.scope_version && r.requested_by===result.viewer.id);
      if(!generated?.draft || result.viewer.case_role!=="senior" || result.case.id!==c.id ||
        latest.current.record.revision!==c.revision) {
        throw new Error(t("Der Fall hat sich geändert. Bitte laden Sie die Bewertung neu.","The case has changed. Please reload the review."));
      }
      select(undefined);update(result);
      if(details.current)details.current.open=false;
      latest.current.apply(generated,false);
    } catch(e) {showError(message(e));}
    finally {sending.current=false;lock.end();}
  }
  const action=<button type="button" className="sf-direct" disabled={waiting || c.case_ai_available===false}
    aria-busy={busy} onClick={()=>void create()}
    title={c.case_ai_available===false?t("Serafin ist derzeit deaktiviert","Serafin is currently unavailable"):
      canUse?t("Gespeicherten Entwurf ohne neuen Modellaufruf einsetzen","Use the saved draft without another model call"):
        t("Auswahl dieser Frage an OpenAI senden und Entwurf einfügen","Send this question’s selection to OpenAI and insert a draft")}>
    {busy?<LoaderCircle size={16} aria-hidden/>:<Sparkles size={16} aria-hidden/>}{buttonTitle}</button>;
  const info=<div className="sf-inline">
    {busy && <p role="status">{t("Serafin gleicht die Antwort mit Nachweisen und ISO-Verweisen ab …","Serafin is comparing the answer, evidence and ISO references …")}</p>}
    {error && <p role="alert">{error}</p>}
    {c.case_ai_available===false && <p role="status">{t("Der Modellzugang ist deaktiviert.","Model access is disabled.")}</p>}
    <details ref={details}>
      <summary><ChevronDown size={16}/>{t("Auswahl für OpenAI","OpenAI selection")} · {t("Antwort","Answer")}{choice.reply_id?t(", Nachtrag",", follow-up"):""}{evidence.length?" + "+evidence.length+" "+(evidence.length===1?t("Auszug","excerpt"):t("Auszüge","excerpts")):""}</summary>
      <fieldset disabled={waiting}>
        <small>{t("Nur diese Angaben, die Frage und passende ISO-Verweise werden übertragen. Ändern Sie die Auszüge bei Bedarf vor dem Start.","Only this selection, the question and relevant ISO references are sent. Edit the excerpts before starting if needed.")}</small>
        <p>{task.sub_answers?.[question]?.answer}</p>
        {note && <label>{t("Erläuterung","Comment")}{note.length>700?t(" · gekürzt"," · shortened"):""}
          <textarea maxLength={700} value={choice.note} onChange={e=>change({note:e.target.value})}/></label>}
        {replies.length>0&&<label>{t("Nachgereichte Antwort","Follow-up reply")}
          <select value={choice.reply_id??""} onChange={e=>{
            const item=replies.find(r=>r.id===e.target.value);
            change({reply_id:item?.id,reply_excerpt:item?.customer_note?.slice(0,700)});
          }}>
            <option value="">{t("Ohne Nachtrag","No follow-up")}</option>
            {replies.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}
          </select>
          {choice.reply_id&&<textarea value={choice.reply_excerpt} maxLength={700} onChange={e=>change({reply_excerpt:e.target.value})}/>}
          {(replies.find(r=>r.id===choice.reply_id)?.customer_note?.length??0)>700&&<small>{t("Auf 700 Zeichen gekürzt","Shortened to 700 characters")}</small>}
        </label>}
        {files.length>3&&<small>{t("Höchstens drei Auszüge. Wählen Sie bei Bedarf eine andere Datei.","Up to three excerpts. Change the selected files as needed.")}</small>}
        {files.map(file=>{
          const selected=evidence.find(s=>s.evidence_id===file.id);
          return <div key={file.id}>
            <label className="check"><input type="checkbox" checked={!!selected} disabled={!selected && evidence.length>=3}
              onChange={()=>change({evidence:selected?evidence.filter(s=>s!==selected):[...evidence,{evidence_id:file.id,excerpt:file.extracted_text!.trim().slice(0,1500)}]})}/>
              {file.name}{file.extracted_text!.trim().length>1500?t(" · gekürzt"," · shortened"):""}</label>
            {selected&&<textarea aria-label={file.name} maxLength={1500} value={selected.excerpt}
              onChange={e=>change({evidence:evidence.map(s=>s===selected?{...s,excerpt:e.target.value}:s)})}/>}
          </div>
        })}
        {canUse && <button className="desk-link" type="button" onClick={()=>void create(true)}>{t("Mit OpenAI neu bewerten","Reassess with OpenAI")}</button>}
      </fieldset>
    </details>
    {run && <details>
      <summary><ChevronDown size={16}/>{t("Serafins Vorschlag","Serafin’s suggestion")} · {caseText(run.recommendation??"")}</summary>
      <div className="sf-suggestion">
        <p>{run.draft?.finding}</p><p>{run.draft?.rationale}</p>
        <p>{run.draft?.recommendation}</p>
        {run.draft?.risk&&<p>{run.draft.risk}</p>}
        {run.claims?.map((claim,i)=><div key={i}><strong>{sourceLabel(c,claim.source_id,run)}</strong><blockquote>„{claim.quote}“</blockquote></div>)}
        {run.knowledge_sources?.filter(k=>k.question_id===question&&!trainingLabel(k.label)).map(k=><small key={k.id}>{citationText(k.label)}</small>)}
        {!run.knowledge_sources?.length&&<small>{t("Keine ISO-Fundstelle im Entwurf.","No ISO reference in this draft.")}</small>}
        {hasReview && <button type="button" className="desk-link" disabled={waiting} onClick={()=>apply(run,true)}>{t("Eigene Entwurfsfelder ersetzen","Replace my draft fields")}</button>}
      </div>
    </details>}
  </div>;
  return {action,info,busy};
}
