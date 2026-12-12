import React from "react";
import { ArrowRight, ArrowUpRight, CheckCircle2, ChevronRight, Paperclip, ShieldCheck, Timer, FileSearch } from "lucide-react";
import { t } from "./locale";
import type { CaseRecord, ThirdParty } from "./caseTypes";
import { catalog } from "./catalog";
import { choices } from "./ThirdPartyIntake";
import { requestsFor, waiting } from "./QuestionRequests";

const evidenceLevels = () => [
  t("Strukturierte Selbstauskunft","Structured self-declaration"),
  t("Dokumente, z. B. eine Richtlinie","Documents, such as a policy"),
  t("Betriebliche oder technische Belege","Operational or technical evidence"),
];

function companyDetails(p:ThirdParty) {
  const values=(id:string)=>{
    const rows:readonly (readonly string[])[]=choices[id as keyof typeof choices] ?? [];
    const given=p.intake[id];
    const keys=Array.isArray(given)?given:[given];
    return rows.filter(([key])=>keys.includes(key)).map(([,de,en])=>t(de,en)).join(", ");
  };
  const cia=p.intake["P0.2"];
  const levels=[t("Normal","Normal"),t("Hoch","High"),t("Sehr hoch","Very high")];
  const impact=(key:string)=>cia && typeof cia==="object" && !Array.isArray(cia) ? levels[cia[key]-1] : "";
  const team=p.intake["P0.10"];
  const size=team==="SOLO_DEV"?t("1 Person","1 person"):team==="SMALL_DEV_TEAM"?t("2–10 Personen","2–10 people"):t("Mehr als 10 Personen","More than 10 people");
  const fields: [string,string][]=[
    ["P0.1",t("Leistung","Service")],["P0.3",t("Daten und Vorgaben","Data and requirements")],
    ["P0.4",t("Zugriff","Access")],["P0.5",t("Zertifikate prüfen","Check certificates")],
    ["P0.6",t("Verarbeitungsorte","Processing locations")],["P0.7",t("Unterauftragnehmer","Subcontractors")],
    ["P0.8",t("KI-Einsatz","AI use")],["P0.9",t("Projektphase","Project stage")],
    ["P0.11",t("Cloud-Dienste","Cloud services")],["SD.3.2",t("Betrieb","Deployment")],
    ["P0.12",t("Datensicherung","Backups")],
  ];
  const pending=fields.filter(([key])=>p.triage.open_points?.includes(key)).map(([,label])=>label);
  return {size, pending, values, facts:[
    ...fields.filter(([key])=>p.intake[key]).map(([key,title])=>[title,values(key)]),
    ...[["CONFIDENTIALITY",t("Vertraulichkeit","Confidentiality")],["INTEGRITY",t("Integrität","Integrity")],["AVAILABILITY",t("Verfügbarkeit","Availability")]].map(([key,label])=>[label,impact(key)]),
  ]};
}

export function reviewProgress(c: CaseRecord) {
  const rows=(c.criteria??[]).flatMap(k=>{
    const task=c.tasks?.find(task=>task.criterion_id===k.id);
    if(!task || task.status==="Entwurf")return [];
    return (k.subquestions??[]).map(q=>{
      const review=c.question_reviews?.[q.id];
      const requests=requestsFor(c,q.id);
      const returned=requests.some(v=>!v.needs_review && v.status==="Zur Pruefung");
      const atCustomer= !["eingereicht","geprüft"].includes(task.status) || requests.some(waiting);
      const done=!!review && !review.needs_review && review.scope_version===c.scope_version && !returned && !atCustomer;
      return {id:q.id,done,atCustomer,returned};
    });
  });
  const first=rows.find(v=>v.returned&&!v.atCustomer)??rows.find(v=>!v.done&&!v.atCustomer);
  const completed=rows.filter(v=>v.done).length;
  return {rows,total:rows.length,completed,first,waiting:rows.filter(v=>v.atCustomer).length,
    ready:!!rows.length && completed===rows.length && !!c.criteria?.every(k=>{
      const r=c.reviews?.[k.id];
      return r?.state==="freigegeben" && !r.needs_review && r.scope_version===c.scope_version;
    })};
}

function QuestionSelection({c}: {c:CaseRecord}) {
  const selection=c.third_party?.triage.selection;
  if(!selection)return null;
  const shown=new Set(c.criteria?.flatMap(k=>k.subquestions?.map(q=>q.id)??[]));
  const inactive=selection.conditional.filter(q=>!shown.has(q.id)).map(q=>q.code);
  const reasons:Record<string,string>={
    INTAKE:t("Betriebsumgebung bereits beim Start angegeben","Deployment already specified at the start"),
    M_SMALL_DEV:t("Zusatzfragen für Teams bis zehn Personen","Additional questions for teams of ten or fewer"),
    M3_GDPR:t("Keine Verarbeitung personenbezogener Daten angegeben","No personal data processing declared"),
    M4_CLOUD:t("Kein Cloud-Dienst im Prüfumfang","No cloud service in scope"),
    M5_AI:t("Keine KI-Verarbeitung von Kundendaten angegeben","No AI processing of customer data declared"),
    CUSTOMER_OPERATION:t("Betrieb in der Umgebung des Kunden","Runs in the customer environment"),
    CUSTOMER_BACKUP:t("Der Kunde ist für Sicherungen zuständig","The customer manages backups"),
    NO_DATA:t("Keine zu sichernden Daten angegeben","No data requiring backup declared"),
    NO_SOFTWARE:t("Keine Softwareentwicklung oder Betriebsleistung","No software development or operations"),
    NO_SUBPROCESSOR:t("Keine Unterauftragnehmer mit Datenzugriff angegeben","No subcontractors with data access declared"),
    NO_TRANSFER:t("Kein Drittlandtransfer angegeben","No third-country transfer declared"),
    TIER:t("Erst ab erhöhtem Schutzbedarf vorgesehen","Only required for higher protection needs"),
    FOLLOW_UP:t("MFA-Verfahren nur bei bestätigtem Einsatz abfragen","MFA methods only asked about when use is confirmed"),
  };
  const excluded=Object.entries({...selection.excluded,...(inactive.length?{FOLLOW_UP:inactive}:{})});
  if(!shown.size || shown.size+excluded.flatMap(([,codes])=>codes).length!==selection.count)return null;
  return <details className="desk-disclosure">
    <summary>{t(`Warum ${shown.size} von ${selection.count} Fachfragen?`,`Why ${shown.size} of ${selection.count} controls?`)}</summary>
    <ul className="direct-reasons">{excluded.map(([reason,codes])=>
      <li key={reason}><strong>{codes.length}</strong><span>{reasons[reason]??reason}<small>{codes.join(" · ")}</small></span></li>)}</ul>
  </details>;
}

export function ThirdPartyOverview({c,review,report,senior,team,evidence}:{
  c: CaseRecord;review:(id:string)=>void;report:()=>void;senior:boolean;team:React.ReactNode;evidence:()=>void;
}){
  const p=c.third_party!;
  const {size,pending,facts,values}=companyDetails(p);
  const {rows,first,total,completed,waiting,ready}=reviewProgress(c);
  const step=c.process?.step;
  const reviewing=step==="erhebung" || step==="bewertung";
  const action=reviewing
    ? first ? first.returned?t("Rückmeldung prüfen","Review reply"):t("Nächste Antwort prüfen","Review next answer")
    : ready ? t("Zum Berichtsentwurf","Open draft report") : null
    : step==="ueberarbeitung"? t("Rückmeldung prüfen","Review feedback")
    : step==="freigegeben"?t("Bericht übermitteln","Send report")
    : step==="senior_pruefung"?t("Bericht prüfen und freigeben","Review and release report")
    : step==="gestoppt"?null:t("Bericht ansehen","View report");
  const status=reviewing ? (ready ? t("Alle Antworten sind bewertet.","All answers have been reviewed.")
    : first ? t("Antworten liegen zur Prüfung vor.","Answers are ready for review.")
    : waiting ? t("Das Unternehmen bearbeitet den Fragebogen.","The company is completing its questionnaire.")
    : t("Prüfstand kontrollieren","Check review status"))
    : step==="faktenpruefung"?t("Das Unternehmen prüft die Feststellungen.","The company is checking the findings.")
    : step==="ueberarbeitung"?t("Das Unternehmen hat geantwortet.","The company has responded.")
    : step==="freigegeben"?t("Freigabe erteilt. Übermittlung steht aus.","Report released. Delivery is pending.")
    : step==="gestoppt"?t("Auftrag gestoppt","Assessment stopped")
    : step==="bericht_uebermittelt"||step==="abgeschlossen"?t("Bericht übermittelt.","Report delivered.")
    : senior?t("Ihre Entscheidung zum Bericht steht aus.","The report needs your decision."):t("Der Senior prüft den Bericht.","The senior assessor is reviewing the report.");
  const topics=(c.criteria??[]).map(k=>{
    const ids=new Set(k.subquestions?.map(q=>q.id));
    const progress=rows.filter(q=>ids.has(q.id));
    const current=progress.find(q=>q.returned&&!q.atCustomer)??progress.find(q=>!q.done&&!q.atCustomer)??progress.find(q=>!q.atCustomer);
    const answered=progress.filter(q=>q.done).length;
    const all=answered===progress.length;
    return {k,progress,current,answered,all};
  }).filter(x=>x.progress.length);
  const next=topics.find(topic=>topic.k.subquestions?.some(q=>q.id===first?.id));
  const signals=[
    ["P0.11", t("Cloud","Cloud")],["P0.7",t("Unterauftragnehmer","Subcontractors")],["P0.8",t("KI","AI")],
    ["P0.12",t("Datensicherung","Backups")],
  ];
  return <div className="desk-overview">
    <section className="desk-work card">
      <div className="desk-next">
        <div><span className="desk-caption">{status}</span>
          <h2>{reviewing && first && next ? catalog(next.k.title) : reviewing && waiting ? t("Antworten ausstehend","Awaiting responses") : c.product || c.client}</h2>
          <div className="desk-meter">
            <progress max={total||1} value={completed} aria-label={t("Bewertete Fragen","Questions reviewed")}/>
            <span>{completed} {t("von","of")} {total} {t("bewertet","reviewed")}</span>
          </div>
        </div>
        {action && <button className="btn p" onClick={()=>reviewing && first?review(first.id):report()}>
          {!senior && !first?t("Bericht ansehen","View report"):action}<ArrowRight size={17}/></button>}
      </div>
      <div className="desk-subhead"><h2>{t("Prüfthemen","Assessment topics")}</h2>
        <button className="desk-link" onClick={evidence}><Paperclip size={15}/>{c.evidence?.length??0} {t(c.evidence?.length===1?"Nachweis":"Nachweise","evidence files")}<ArrowUpRight size={16}/></button>
      </div>
      <div className="desk-topics">{topics.map(({k,current,progress,answered,all})=>{
        const linked=progress.filter(q=>q.atCustomer).length;
        const Icon=all?CheckCircle2:!current?Timer:FileSearch;
        return <details key={k.id}>
          <summary>
            <Icon size={18} className={all?"desk-done":""}/>
            <span>{catalog(k.title)}{linked>0&&<small>{linked} {t("beim Kunden","with customer")}</small>}</span>
            <span className="desk-tally">{answered} / {progress.length}</span>
            <ChevronRight className="desk-expand" size={16}/>
          </summary>
          {k.subquestions?.map(q=>{
            const row=progress.find(r=>r.id===q.id);
            return <button type="button" className="desk-question" disabled={!row||row.atCustomer} key={q.id}
              onClick={()=>review(q.id)}><small>{q.code??q.id}</small><span>{catalog(q.question)}</span>
              {row?.atCustomer?<Timer size={15}/>:row?.done?<CheckCircle2 size={15}/>:<ArrowRight size={15}/>}</button>
          })}
        </details>;
      })}</div>
      <QuestionSelection c={c}/>
    </section>
    <aside className="desk-side">
      <section className="card sheet">
        <h2>{t("Auftrag","Engagement")}</h2>
        <p className="desk-service">{c.product || c.scope}</p>
        <p className="desk-firm">{p.legal_form==="SOLE_PROPRIETOR" && t("Einzelunternehmen · ","Sole proprietor · ")}{size}</p>
        <div className="desk-level"><ShieldCheck size={19}/><span><small>{t("Benötigter Nachweis","Evidence required")}</small>{evidenceLevels()[p.triage.min_evidence_level-1]}</span></div>
        <dl className="desk-facts">{signals.filter(([key])=>p.intake[key]).map(([key,title])=>
          <div key={key}><dt>{title}</dt><dd>{values(key)||t("Zu klären","To clarify")}</dd></div>)}</dl>
        {pending.length>0&&reviewing&&<p className="desk-check">{t("Bitte bei der Bewertung prüfen","Check during review")} · {pending.join(", ")}</p>}
        <details className="desk-disclosure"><summary>{t("Alle Unternehmensangaben","All company details")}</summary>
          <dl className="desk-facts">{facts.filter(([title])=>!signals.some(([,s])=>s===title)).map(([key,value])=>
            <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        </details>
      </section>
      {team}
    </aside>
  </div>;
}
