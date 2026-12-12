import React, { useState } from "react";
import { ArrowUpRight, FileText, Search } from "lucide-react";
import { t } from "./locale";
import { catalog } from "./catalog";
import { Evidence } from "./QuestionReviews";
import type { CaseRecord } from "./caseTypes";

export function CaseEvidence({c,endpoint,review}:{
  c:CaseRecord; endpoint:(path:string)=>string; review:(question:string)=>void;
}){
  const [query,search]=useState("");
  const files=(c.evidence??[]).map(file=>{
    const ids=file.question_ids?.length?file.question_ids:c.work_items?.filter(w=>w.evidence_ids?.includes(file.id)).map(w=>w.question_id);
    const matched=(c.criteria??[]).flatMap(k=>{
      const task=c.tasks?.find(task=>task.criterion_id===k.id);
      return (k.subquestions??[]).filter(q=>ids?.includes(q.id)).map(q=>({
        ...q,submitted:["eingereicht","geprüft"].includes(task?.status??""),
      }));
    });
    const topics=c.criteria?.filter(k=>file.criterion_ids?.includes(k.id)).map(k=>catalog(k.title));
    return {file,matched,topics};
  }).filter(({file,matched,topics})=>[file.name,...matched.flatMap(q=>[q.code,catalog(q.question)]),...(topics??[])]
    .join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="card sheet desk-files">
    <div className="desk-subhead"><h2>{t("Nachweise","Evidence")}</h2>
      {!!c.evidence?.length&&<label><Search size={16}/><input aria-label={t("Nachweise durchsuchen","Search evidence")}
        value={query} onChange={e=>search(e.target.value)} type="search" placeholder={t("Datei oder Frage","File or question")}/></label>}</div>
    {!c.evidence?.length?<p>{t("Noch keine Dateien eingereicht. Sie können Nachweise direkt an der jeweiligen Frage anfordern.","No files submitted yet. Request evidence on the relevant question.")}</p>:
      !files.length?<p>{t("Kein passender Nachweis.","No matching evidence.")}</p>:files.map(({file,matched,topics})=>
        <div key={file.id} className="desk-file"><FileText size={22}/>
          <Evidence file={file} url={endpoint("/cases/"+c.id+"/evidence/"+file.id+"/download")} list/>
          <div className="desk-matches">{matched.length?matched.map(q=>
            <button type="button" className="desk-link" disabled={!q.submitted} key={q.id} onClick={()=>review(q.id)}>
              <span><small>{q.code??q.id}</small> {catalog(q.question)}</span>{q.submitted&&<ArrowUpRight size={17}/>}
            </button>):<span>{topics?.join(", ")||t("Ohne direkte Fragenzuordnung","Not linked to an individual question")}</span>}
          </div>
        </div>)}
  </section>;
}
