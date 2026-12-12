import { applySuggestions, suggestionKeys, suggestions, type SuggestedKey } from "./serafinFields";
import { DeskActions } from "./DeskActions";
import { Remediation } from "./Remediation";
import { reviewProgress } from "./ThirdPartyOverview";
import { catalog } from "./catalog";
import { caseText } from "./caseText";
import { t } from "./locale";
import React, { useEffect, useRef, useState } from "react";
import { api, message } from "./api";
import { QuestionRequests, requestsFor, waiting } from "./QuestionRequests";
import { QuestionSerafin, sourceLabel } from "./QuestionSerafin";
import type { CaseRecord, CaseResult, Criterion, Question, QuestionReview, QuestionRun, Task } from "./caseTypes";
import { Evidence } from "./EvidencePreview";
import { useDirectDraft, type DraftLock } from "./DirectDraft";
import { citationText, knowledgeTitle, trainingLabel } from "./knowledgeLabels";
import "./direct-draft.css";
export { Evidence };

type Props = { result: CaseResult; endpoint: (path: string) => string; update: (r: CaseResult) => void };
type Source = { id: number; source_title: string; ref: string; page: number | null; body: string };
const outcomes = ["erfüllt", "teilweise erfüllt", "nicht erfüllt", "nicht ausreichend beurteilbar"];
const checks = [
  ["check_object", "Was haben Sie geprüft?"], ["sample", "Stichprobe"],
  ["check_reference", "Fundort im Nachweis"], ["check_result", "Prüfergebnis"], ["check_limits", "Grenzen der Prüfung"],
] as const;
const submitted = (task?: Task) => ["eingereicht", "geprüft"].includes(task?.status || "");
const current = (r: QuestionReview | undefined, c: CaseRecord) => !!r && !r.needs_review && r.scope_version === c.scope_version;
const editable = (c: CaseRecord) => ["erhebung", "bewertung", "ueberarbeitung"].includes(c.process?.step || "");

function QuestionSheet({ result, endpoint, update, criterion, task, q, visible, advance, visited, toggle, draftLock }: Props & {
  advance:(value:CaseResult)=>void; criterion: Criterion; task: Task; q: Question; visible: boolean;
  visited:boolean; toggle:()=>void; draftLock:DraftLock;
}) {
  const c = result.case;
  const formId=React.useId();
  const saved = c.question_reviews?.[q.id];
  const draft = c.question_review_drafts?.[q.id];
  const previous = draft || saved;
  const [origin, link] = useState<{ run_id: string; indices: number[] } | null>(() => previous?.question_source ?? null);
  const linkedRun = c.agent_runs?.find(r => r.question_review && r.question_id === q.id && r.run_id === origin?.run_id);
  const [inserted,mark] = useState<SuggestedKey[]>([]);
  const [undo,setUndo] = useState<{before:QuestionReview;origin:typeof origin}|null>(null);
  const fields = useRef<HTMLFormElement>(null);
  function jump(key:SuggestedKey) {
    const control=fields.current?.elements.namedItem(key);
    if(control instanceof HTMLElement) {
      control.focus({preventScroll:true});
      control.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    }
  }
  useEffect(()=>{
    const marked:HTMLElement[]=[];
    for (const key of inserted) {
      const field=fields.current?.elements.namedItem(key);
      if(field instanceof HTMLElement){field.classList.add("sf-filled");marked.push(field);}
    }
    return ()=>marked.forEach(field=>field.classList.remove("sf-filled"));
  },[inserted]);
  const storedCitations = current(previous, c) ? previous?.confirmed_citations : null;
  const [picked, pick] = useState(() => ({ run: storedCitations?.run_id, keys: storedCitations?.items.map(s => s.key) || [] as string[] }));
  const [form, set] = useState<QuestionReview>(() => ({
    fulfillment: "", finding: "", rationale: "", scope_version: c.scope_version || 0, ...previous,
    ...(c.third_party && previous?.applicability==="nicht anwendbar" ? { fulfillment:"Nicht anwendbar" } : {}),
  }));
  const [sourceId, choose] = useState<number | null>(previous?.source && !trainingLabel(previous.source.label) ? previous.source.id : null);
  const [sources, found] = useState<Source[] | null>(null), [sourceError, sourceFail] = useState(""), [attempt, retry] = useState(0);
  const errorRef=useRef<HTMLParagraphElement>(null);
  const [error, fail] = useState(""), [busy, lock] = useState(false), [notice, notify] = useState("");
  useEffect(()=>{ if(error && visible) errorRef.current?.scrollIntoView({block:"center"}); },[error,visible]);
  const base = "/cases/" + c.id;
  const lookup = endpoint(base + "/assistant/" + criterion.id);
  const canEdit = editable(c) && ["senior", "junior"].includes(result.viewer.case_role);
  const answer = task.sub_answers?.[q.id];
  const analysis = c.ai_evaluations?.[criterion.id];
  const modelFinding = analysis?.stale === false && analysis.scope_version === c.scope_version
    ? analysis.questions.find(item => item.id === q.id) : undefined;
  const selected = picked.run === analysis?.run_id ? picked.keys : [];
  const files = (c.evidence ?? []).filter(e => {
    if (e.question_ids?.length) return e.question_ids.includes(q.id);
    const linked = c.work_items?.filter(w => w.question_id && w.evidence_ids?.includes(e.id));
    if (linked?.length) return linked.some(w => w.question_id === q.id);
    return e.criterion_ids?.includes(criterion.id);
  });
  const excluded=!!c.third_party && form.fulfillment==="Nicht anwendbar";
  const requirePlan = !!c.third_party && c.assessment_profile?.version===2;
  const evidenceRequired = form.fulfillment === "erfüllt";
  const deviation = ["teilweise erfüllt", "nicht erfüllt"].includes(form.fulfillment);
  useEffect(() => {
    if (!visible || !editable(c) || !["junior", "senior"].includes(result.viewer.case_role)) return;
    let active = true;
    sourceFail("");
    api<{ sources: Source[] }>(lookup, "POST", { question_id: q.id, purpose: "review", mode: "context" })
      .then(data => { if (active) found(data.sources); })
      .catch(e => { if (active) sourceFail(message(e)); });
    return () => { active = false; };
  }, [lookup, q.id, c.revision, attempt, result.viewer.case_role, visible]);
  function field(key: keyof QuestionReview, value: string | number | undefined) {
    set(f => ({ ...f, [key]: value })); notify(""); setUndo(null);
    if(inserted.some(k=>k===key))mark(keys=>keys.filter(k=>k!==key));
  }
  function editRun(run:QuestionRun,replace:boolean) {
    if(!replace && (origin || (form.fulfillment && form.fulfillment!==run.recommendation))){
      notify(t("Ihre Bewertung bleibt erhalten. Unter „Serafins Vorschlag“ können Sie sie ersetzen.","Your review is unchanged. Open Serafin’s suggestion to replace it."));
      return;
    }
    const {next,changed}=applySuggestions(form,run,replace,requirePlan);
    if(!changed.length && !replace){
      notify(t("Ihre Felder sind bereits ausgefüllt.","Your fields are already filled in."));
      return;
    }
    setUndo({before:form,origin});set(next);
    mark(origin?.run_id===run.run_id
      ? Array.from(new Set([...changed,...inserted.filter(k=>next[k])])) : changed);
    if(replace||!origin)link({run_id:run.run_id,indices:(run.claims??[]).map((_,i)=>i)});
    fail("");notify("");
    requestAnimationFrame(()=>{if(changed[0] && fields.current?.getClientRects().length)jump(changed[0])});
  }
  const hasReview=!!(origin||form.measure_minimum||suggestionKeys.some(k=>form[k]));
  const senior=canEdit && result.viewer.case_role==="senior";
  const directAllowed=senior && !!answer?.answer;
  const handoff=!senior || !!(c.team_assignment?.junior || c.process?.team?.junior || c.question_source_approvals?.[q.id]);
  const direct=useDirectDraft({record:c,task,question:q.id,lock:draftLock,endpoint,update,apply:editRun,
    origin:origin?.run_id,status:form.fulfillment,disabled:busy,hasReview});
  async function save(asDraft = false) {
    if(draftLock.pending || busy)return;
    lock(true); fail(""); notify("");
    try {
      const senior = result.viewer.case_role === "senior" && !asDraft;
      const r = await api<CaseResult>(endpoint(base + "/reviews"), "POST", {
        expected_revision: c.revision, criterion_id: criterion.id, question_id: q.id, source_id: sourceId,
        source_confirmation: origin && { run_id: origin.run_id, indices: origin.indices },
        citation_confirmation: modelFinding ? (selected.length ? { run_id: analysis!.run_id, keys: selected } : null)
          : picked.keys.length && storedCitations ? undefined : null,
        data: { ...form, scope_relation: "im Auftrag", applicability: excluded ? "nicht anwendbar":"anwendbar",
          fulfillment:excluded?"nicht ausreichend beurteilbar":form.fulfillment, decision: senior ? "freigeben" : "zurückstellen",
          implementation: evidenceRequired ? "umgesetzt" : form.fulfillment === "nicht erfüllt" ? "nicht umgesetzt" : form.fulfillment === "teilweise erfüllt" ? "teilweise" : "unbekannt",
          strength: evidenceRequired ? "ausreichend" : "ungeklärt",
          effectiveness: form.effectiveness || "nicht untersucht", method: form.method || "keine",
          recommendation: deviation || (requirePlan && !excluded && !evidenceRequired) ? form.recommendation : "",
          measure_minimum: deviation ? form.recommendation ?? form.measure_minimum : "",
          ...(requirePlan && !deviation ? {impact:undefined, likelihood:undefined, risk:undefined,
            finding_criticality:undefined,finding_verification:undefined, finding_target_date:undefined, risk_score:undefined} : {}),
        },
      });
      update(r);mark([]);setUndo(null);
      if(c.third_party && senior) advance(r);
      notify(senior ? origin ? "Bewertung für den Prüfbericht bestätigt." : "Bewertung gespeichert." : "Entwurf zur Prüfung gespeichert.");
    } catch (e) { fail(message(e)); } finally { lock(false); }
  }
  return <div className="review-row" id={"review-" + q.id}>
    <div className="sf-review-line">
      <button className="review-toggle" aria-expanded={visible} onClick={toggle}>
        <span><small>{catalog(criterion.title)}</small><strong>{catalog(q.question)}</strong></span>
        <span className="chip mute">{requestsFor(c, q.id).some(w => !w.needs_review && w.status === "Zur Pruefung") ? t("Antwort eingegangen", "Reply received") :
          requestsFor(c, q.id).some(waiting) ? t("Beim Kunden", "With the customer") :
          current(c.question_reviews?.[q.id], c) ? caseText(c.question_reviews![q.id].applicability==="nicht anwendbar"?"Nicht anwendbar":c.question_reviews![q.id].fulfillment) : c.question_reviews?.[q.id] ? t("Erneut prüfen", "Review again") : t("Offen", "Open")}</span></button>
      {directAllowed && direct.action}
    </div>
    {visited && <div hidden={!visible}>
    <div className={"form assessment-question"+(c.third_party?" direct-review":"")}>
    <div className={c.third_party?"direct-evidence":"legacy-evidence"}>
    {c.third_party && <span className="lbl">{q.code} · {catalog(q.norm_element)}</span>}
    <section><h3>{t("Kundenantwort", "Customer answer")}</h3><strong>{(answer?.answer || task.answer || "").split(" | ").map(v=>catalog(caseText(v))).join(" · ") || t("Keine Einzelantwort hinterlegt", "No individual answer recorded")}</strong>
      {answer?.answer==="Nicht anwendbar" && c.third_party && <p className="lbl">{t("Bitte prüfen Sie die Begründung und entscheiden Sie selbst, ob diese Frage zutrifft.","Check the explanation and decide whether this question applies.")}</p>}
      {(answer?.note || task.note) && <p className="prose">{answer?.note || task.note}</p>}</section>
    <section><h3>{t("Nachweise", "Evidence")}</h3>{files.length ? files.map(e => <Evidence key={e.id} file={e} url={endpoint(base + "/evidence/" + e.id + "/download")} />) : <p>{t("Zu dieser Frage liegt kein Nachweis vor.", "No evidence is available for this question.")}</p>}</section>
    <QuestionRequests c={c} criterion={criterion.id} question={q.id} canSend={canEdit && result.viewer.case_role === "senior"} endpoint={endpoint} update={update} />
    <section><h3>{t("Wissensbasis", "Knowledge base")}</h3>
      {modelFinding && <div className="block"><strong>{t("Serafins Auswertung dieser Antwort", "Serafin’s analysis of this answer")}</strong>
        <p>{modelFinding.observation}</p>{modelFinding.gap && <p>{t("Offener Punkt ·", "Open point ·")} {modelFinding.gap}</p>}
        {modelFinding.citations.filter(s=>!trainingLabel(s.ref)).map(ref => <label key={ref.key} className="check"><input type="checkbox"
          disabled={!canEdit} checked={selected.includes(ref.key)}
          onChange={e => pick({ run: analysis!.run_id, keys: e.target.checked ? [...selected, ref.key] : selected.filter(k => k !== ref.key) })} />
          <span><span>{citationText(ref.ref)}</span><small>{t("Für den Prüfbericht bestätigen", "Confirm for the assessment report")}</small></span></label>)}</div>}
      {!modelFinding && storedCitations && <div><strong>{t("Für den Prüfbericht bestätigte Zitate", "Citations confirmed for the report")}</strong>
        {picked.keys.length ? <>{storedCitations.items.map(s => <p key={s.key}>{citationText(s.ref)}</p>)}
          {canEdit && <button className="btn q" onClick={() => pick({ run: undefined, keys: [] })}>{t("Bestätigung zurücknehmen", "Withdraw confirmation")}</button>}</>
          : <p>{t("Die Bestätigung wird beim Speichern zurückgenommen.", "Saving will withdraw your confirmation.")}</p>}</div>}
      {previous?.source && <p>{t("Gespeicherte Fundstelle ·", "Saved reference ·")} {citationText(previous.source.label)}</p>}
      {sourceError ? <p role="alert">{sourceError} <button className="btn q" onClick={() => retry(n => n + 1)}>{t("Suche wiederholen", "Search again")}</button></p> : sources === null ? canEdit && <p>{t("Wissensbasis wird durchsucht …", "Searching the knowledge base …")}</p> :
      sources.length === 0 ? <p>{t("Die Wissensbasis liefert zu dieser Frage keine Fundstelle.", "The knowledge base has no reference for this question.")}</p> :
      sources.map((s, i) => <details key={s.id} open={!c.third_party && i === 0 || undefined}><summary>{knowledgeTitle(s)}</summary><p className="prose">{s.body}</p>
        {canEdit && <button className="btn q" aria-pressed={sourceId === s.id} onClick={() => choose(sourceId === s.id ? null : s.id)}>{sourceId === s.id ? t("Fundstelle entfernen", "Remove reference") : t("Im Bericht zitieren", "Cite in report")}</button>}</details>)}</section>
    </div>
    <div className={c.third_party?"direct-decision":"legacy-decision"}>
    {canEdit && <div className="sf-head">
      <h3>{t("Ihre Bewertung","Your review")}</h3>
      {handoff && <QuestionSerafin result={result} criterion={criterion.id} question={q} note={answer?.note||""}
        answer={answer?.answer||""} knowledgeCount={sources?.length??null} knowledgeError={!!sourceError} endpoint={endpoint} update={update}
        editRun={editRun} hasReview={hasReview} status={form.fulfillment}/>}
    </div>}
    {directAllowed && direct.info}
    {canEdit ? <form id={formId} ref={fields} className="form" onSubmit={e => {
      e.preventDefault(); void save((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "draft");
    }}>
      {draft && <p>{t("Prüfentwurf vorhanden", "Draft review available")}</p>}
      {saved?.question_source && current(saved, c) && <p className="lbl">{t("Für den Prüfbericht bestätigt", "Confirmed for the report")}{saved.assessor && t(" von ", " by ") + saved.assessor}{saved.at && t(" am ", " on ") + new Date(saved.at).toLocaleString(t("de-DE", "en-GB"))}</p>}
      {(inserted.length>0 || undo) && <div className="sf-applied" role="status">
        <div className="sf-split"><b>{t("Serafins Entwurf · bitte prüfen","Serafin’s draft · review before saving")}</b>
          {undo && <button className="desk-link" type="button" onClick={()=>{set(undo.before);link(undo.origin);setUndo(null);mark([])}}>{t("Rückgängig","Undo")}</button>}
        </div>
        {inserted.map(key=><button type="button" key={key} className="desk-link" onClick={()=>jump(key)}>{suggestions()[key]}</button>)}
      </div>}
      <label>{t("Ergebnis", "Result")}<select name="fulfillment" aria-label={t("Ergebnis", "Result")} required value={form.fulfillment} onChange={e => field("fulfillment", e.target.value)}><option value="">{t("Bitte wählen", "Select")}</option>{(c.third_party?[...outcomes,"Nicht anwendbar"]:outcomes).map(o => <option key={o} value={o}>{caseText(o)}</option>)}</select></label>
      {c.third_party && evidenceRequired && <p className="lbl">{t("Für „erfüllt“ dokumentieren Sie Ihre eigene Prüfung am Nachweis. Ohne ausreichenden Beleg können Sie nachfragen oder „nicht ausreichend beurteilbar“ wählen.","For a positive finding, document your own evidence review. If evidence is insufficient, request clarification or choose “insufficient information”.")}</p>}
      <label>{t("Feststellung", "Finding")}<textarea name="finding" aria-label={t("Feststellung", "Finding")} required maxLength={4000} value={form.finding} onChange={e => field("finding", e.target.value)} /></label>
      <label>{t("Begründung", "Rationale")}<textarea name="rationale" aria-label={t("Begründung", "Rationale")} required maxLength={4000} value={form.rationale} onChange={e => field("rationale", e.target.value)} /></label>
      {(form.review_plan!==undefined || origin) && <label>{t("Geplanter Prüfschritt", "Planned review step")}<textarea name="review_plan" maxLength={4000} value={form.review_plan??""} onChange={e=>field("review_plan",e.target.value)}/></label>}
      {origin && <fieldset><legend>{t("Zitate für den Prüfbericht", "Citations for the report")}</legend>
        {linkedRun?.claims?.map((claim, i) => <label key={i} className="check"><input type="checkbox" checked={origin.indices.includes(i)}
          onChange={e => { setUndo(null);link({ ...origin, indices: e.target.checked ? [...origin.indices, i].sort((a,b) => a-b) : origin.indices.filter(n => n !== i) })}} />
          <span><strong>{sourceLabel(c, claim.source_id, linkedRun)}</strong><br />„{claim.quote}“</span></label>)}
        {linkedRun?.knowledge_sources?.filter(s=>s.question_id===q.id&&!trainingLabel(s.label)).map(s=>
          <label key={s.key} className="check"><input type="radio" name="knowledge" checked={sourceId===s.id}
            onChange={()=>choose(s.id)}/><span><strong>{t("Im Bericht zitieren","Cite in report")}</strong><br/>{citationText(s.label)}</span></label>)}
        {sourceId!=null && <button type="button" className="desk-link" onClick={()=>choose(null)}>{t("Fundstelle entfernen","Remove reference")}</button>}
        <button type="button" className="btn q" onClick={() => {setUndo(null);link(null)}}>{t("Ohne Serafin-Zitate weiterbearbeiten", "Continue without Serafin’s citations")}</button>
      </fieldset>}
      {requirePlan && deviation && <Remediation review={form} field={field} />}
      {(deviation || (requirePlan && form.fulfillment==="nicht ausreichend beurteilbar")) && <label>{deviation?t("Empfohlene Maßnahme", "Recommended action"):t("Welche Klärung oder welcher Nachweis fehlt?", "What clarification or evidence is needed?")}<textarea name="recommendation" maxLength={4000} value={form.recommendation ?? form.measure_minimum ?? ""} onChange={e => field("recommendation", e.target.value)} /></label>}
      <details open={evidenceRequired || deviation || undefined}><summary>{t("Prüfung am Nachweis dokumentieren", "Document evidence review")}</summary>
        <label>{t("Prüfmethode", "Review method")}<select aria-label={t("Prüfmethode", "Review method")} value={form.method || "keine"} onChange={e => field("method", e.target.value)}><option value="keine">{t("Keine dokumentierte Prüfung", "No documented review")}</option><option value="Examine">{t("Dokumentenprüfung", "Document review")}</option><option>Interview</option></select></label>
        {checks.map(([key, title]) => <label key={key}>{caseText(title)}<input aria-label={caseText(title)} maxLength={key === "check_reference" || key === "check_limits" ? 600 : 4000} value={form[key] || ""} onChange={e => field(key, e.target.value)} /></label>)}
        <label>{t("Wirksamkeit", "Effectiveness")}<select aria-label={t("Wirksamkeit", "Effectiveness")} value={form.effectiveness || "nicht untersucht"} onChange={e => field("effectiveness", e.target.value)}>{["nicht untersucht", "nachgewiesen", "nicht nachgewiesen", "ungeklärt"].map(o => <option key={o} value={o}>{caseText(o)}</option>)}</select></label>
      </details>
      {visible && <DeskActions>
        {origin && result.viewer.case_role === "senior" && <button type="submit" form={formId} value="draft" className="btn q" disabled={busy||!!draftLock.pending}>{t("Als Entwurf speichern", "Save as draft")}</button>}
        <button type="submit" form={formId} className="btn p" disabled={busy||!!draftLock.pending}>{result.viewer.case_role === "senior" ? c.third_party ? t("Bewertung bestätigen und weiter","Confirm review and continue") : origin ? t("Bewertung für den Prüfbericht bestätigen", "Confirm review for the report") : t("Bewertung speichern", "Save review") : t("Entwurf speichern", "Save draft")}</button>
      </DeskActions>}
    </form> : saved && <section><h3>{caseText(saved.fulfillment)}</h3><p>{saved.finding}</p><p>{saved.rationale}</p></section>}
    {error && <p ref={errorRef} role="alert">{error}</p>}{notice && <p role="status">{caseText(notice)}</p>}
    </div>
    </div></div>}
  </div>;
}

export function QuestionReviews(props: Props & { report: () => void; focus?: { id: string } | null }) {
  const c = props.result.case;
  const rows = (c.criteria || []).flatMap(criterion => {
    const task = c.tasks?.find(t => t.criterion_id === criterion.id);
    return submitted(task) ? (criterion.subquestions || []).map(q => ({ criterion, q, task: task! })) : [];
  });
  const [success, say] = useState("");
  const [first] = useState(() => props.focus?.id || rows.find(r => !current(c.question_reviews?.[r.q.id], c))?.q.id || rows[0]?.q.id);
  const [opened, open] = useState<string | undefined>(first);
  const [visited, visit] = useState(new Set([first]));
  const [pending,processing]=useState("");
  const draftLock:DraftLock={
    pending,
    start(id){open(id);visit(v=>new Set([...v,id]));processing(id);say("")},
    end(){processing("")}
  };
  useEffect(() => {
    if (props.focus) {
      const id = props.focus.id;
      open(id); visit(v => new Set([...v, id]));
      document.getElementById("review-" + id)?.scrollIntoView({ block: "start" });
    }
  }, [props.focus]);
  function advance(r:CaseResult){
    const progress=reviewProgress(r.case);
    say(t("Bewertung für den Bericht bestätigt.","Review confirmed for the report."));
    if(progress.ready){props.report();return}
    const id=progress.first?.id;
    open(id);
    if(id)visit(prev=>new Set([...prev,id]));
    requestAnimationFrame(()=>document.getElementById(id?"review-"+id:"review-overview")?.scrollIntoView({block:"start"}));
  }
  return <section id="review-overview" className="card sheet assessor-detail"><h2>{t("Antworten bewerten", "Review answers")}</h2>
    {success && <p role="status" className="saved">{success}</p>}
    {!rows.length ? <p>{t("Sobald der Kunde Antworten einreicht, erscheinen sie hier mit den zugehörigen Nachweisen.", "Once the customer submits answers, they will appear here with their evidence.")}</p> : <>
      <p>{rows.filter(r => current(c.question_reviews?.[r.q.id], c)).length} {t("von", "of")} {rows.length} {t("eingereichten Fragen bewertet", "submitted questions reviewed")}</p>
      {editable(c) && props.result.viewer.case_role==="senior" && <p className="sf-hint">
        {t("Serafin sendet pro Klick die Antwort, ggf. den letzten Nachtrag und bis zu drei Nachweisauszüge dieser Frage an OpenAI. Die Auswahl können Sie in der Frage ändern.",
          "Each click sends the answer, latest follow-up if present and up to three evidence excerpts for that question to OpenAI. Adjust the selection within the question.")}
      </p>}
      {rows.map(row => <QuestionSheet key={row.q.id} {...props} {...row} advance={advance} visible={opened===row.q.id}
        visited={visited.has(row.q.id)} draftLock={draftLock}
        toggle={()=>{open(opened===row.q.id?undefined:row.q.id);visit(v=>new Set([...v,row.q.id]))}}/>)}
      {!c.third_party && <button className="btn p" onClick={props.report}>{t("Zum Bericht", "Go to report")}</button>}</>}
  </section>;
}
