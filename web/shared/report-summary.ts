// The web report and the PDF read the same approved snapshots. No score, action,
// or positive assessment is inferred from questionnaire answers or model output.
export type ReportQuestion = {
  question_id?: string; code?: string; question: string; norm_element?: string;
  fulfillment: string; applicability?: string; scope_relation?: string;
  finding: string; rationale: string; check_limits?: string; evidence_level?: string;
  strength?: string; effectiveness?: string; evidence_reference?: string; knowledge_reference?: string;
  source_quotes?: { label: string; quote: string }[];
  recommendation?: string; risk?: string; impact?: number; likelihood?: number; risk_score?: number;
  finding_criticality?: string; finding_target_date?: string; finding_verification?: string;
  measure_minimum?: string;
};
type Review = {
  state?: string; needs_review?: boolean; fulfillment?: string;
  question_results?: ReportQuestion[];
};
export type ReportInput = {
  criteria?: {id: string; title: string; subquestions?: {id: string; code?: string; question?: string}[]}[];
  reviews?: Record<string, Review>;
  findings?: (Review & {criterion_id: string; title?: string})[];
  openCriteria?: string[];
};
export type Outcome = "met" | "partial" | "missing" | "unclear" | "pending" | "na" | "outside";
type Line = {
  code: string; title: string; topic: string; status: Outcome; review?: ReportQuestion;
};
export function outcome(q?: ReportQuestion): Outcome {
  if (!q) return "pending";
  if (q.scope_relation === "außerhalb") return "outside";
  if (q.applicability === "nicht anwendbar") return "na";
  if (q.scope_relation === "ungeklärt" || q.applicability === "ungeklärt") return "unclear";
  if (q.fulfillment === "nicht erfüllt") return "missing";
  if (q.fulfillment === "teilweise erfüllt") return "partial";
  if (q.fulfillment === "erfüllt" && ["E3","E4"].includes(q.evidence_level || "") &&
      (!q.strength || q.strength === "ausreichend")) return "met";
  return "unclear";
}

export function riskScore(q: ReportQuestion) {
  const {impact, likelihood, risk_score} = q;
  if (!impact || !likelihood || ![1,2,3,4].includes(impact) || ![1,2,3].includes(likelihood) ||
      risk_score !== impact * likelihood) return undefined;
  return risk_score;
}

export function summarizeReport({criteria=[], reviews={}, findings, openCriteria=[]}: ReportInput) {
  const source: Record<string, Review> = findings ? Object.fromEntries(findings.map(f=>[f.criterion_id,f])) : reviews;
  const lines: Line[] = [];
  const topics = new Map(criteria.map(c=>[c.id,c]));
  for (const id of [...Object.keys(source), ...openCriteria]) {
    if (!topics.has(id)) topics.set(id,{id, title:findings?.find(f=>f.criterion_id===id)?.title || id});
  }
  for (const [id, topic] of topics) {
    const review = source[id];
    const valid = !openCriteria.includes(id) && !review?.needs_review && (!review?.state || review.state === "freigegeben");
    const results = valid ? review?.question_results ?? [] : [];
    if (topic.subquestions?.length) {
      for (const q of topic.subquestions) {
        const matches = results.filter(r=>r.question_id === q.id);
        const answer = matches.length === 1 ? matches[0] : undefined;
        lines.push({code:q.code || answer?.code || q.id, title:q.question || answer?.question || topic.title,
          topic:topic.title, status:outcome(answer), review:answer});
      }
    } else if (results.length) {
      for (const r of results) lines.push({code:r.code || r.question_id || id, title:r.question, topic:topic.title, status:outcome(r), review:r});
    } else lines.push({code:id, title:topic.title, topic:topic.title, status:"pending"});
  }
  const counts: Record<Outcome,number> = {met:0,partial:0,missing:0,unclear:0,pending:0,na:0,outside:0};
  for(const row of lines) counts[row.status]++;
  const gaps=lines.filter(x=>x.status==="missing"||x.status==="partial")
    .sort((a,b)=>(riskScore(b.review!)??0)-(riskScore(a.review!)??0) ||
      (a.review?.finding_target_date || "~").localeCompare(b.review?.finding_target_date || "~"));
  const open=lines.filter(x=>x.status==="unclear"||x.status==="pending");
  const met=lines.filter(x=>x.status==="met");
  const excluded=lines.filter(x=>x.status==="na"||x.status==="outside");
  return {counts, gaps, open, met, excluded, lines};
}

type Summary = ReturnType<typeof summarizeReport>;
type Translate = (de:string,en:string)=>string;
export function statusLabels(t: Translate): Record<Outcome,string> {
  return {
    met:t("Erfüllt","Met"), partial:t("Teilweise erfüllt","Partly met"), missing:t("Nicht erfüllt","Not met"),
    unclear:t("Nicht ausreichend beurteilbar","Insufficient evidence"), pending:t("Nicht bewertet","Not assessed"),
    na:t("Nicht anwendbar","Not applicable"), outside:t("Außerhalb des Auftrags","Out of scope"),
  };
}
export function nextStep({gaps,open,met}:Summary,t:Translate) {
  const max = gaps.length ? riskScore(gaps[0].review!) ?? 0 : 0;
  if(max >= 9)return t("Kritisches Risiko. Vor dem Produktivstart beheben und unabhängig nachprüfen lassen.",
    "Critical risk. Resolve before go-live and arrange an independent recheck.");
  if(max >= 6)return t("Hohes Risiko. Vor dem Einsatz eine wirksame Ersatzkontrolle nachweisen oder den Start verschieben.",
    "High risk. Demonstrate an effective compensating control before use or postpone go-live.");
  if(gaps.length)return t("Abweichungen beheben und die Umsetzung nachweisen.",
    "Address the findings and provide evidence of completion.");
  if(open.length)return t("Die Prüfung ist lückenhaft. Offene Punkte klären, bevor Sie eine Entscheidung treffen.",
    "Assessment incomplete. Resolve the outstanding items before making a decision.");
  if(met.length)return t("Für die geprüften, anwendbaren Punkte sind keine Abweichungen dokumentiert.",
    "No gaps were documented for the applicable items assessed.");
  return t("Keine bewerteten, anwendbaren Punkte. Eine Gesamtaussage ist nicht möglich.",
    "No applicable items were assessed. An overall conclusion is unavailable.");
}
export function riskLabel(q:ReportQuestion,t:Translate) {
  const score=riskScore(q);
  if(!score)return t("Risiko nicht eingestuft","Risk not rated");
  const level=score>=9?t("Kritisch","Critical"):score>=6?t("Hoch","High"):score>=3?t("Mittel","Medium"):t("Niedrig","Low");
  return level+" · "+q.impact+" × "+q.likelihood+" = "+score+"/12";
}
export function evidenceLabel(q:ReportQuestion,t:Translate) {
  const labels: Record<string,string> = {
    E0:t("Kein Nachweis","No evidence"), E1:t("Selbstauskunft","Self-declaration"),
    E2:t("Beleg liegt vor","Evidence provided"), E3:t("Dokumentierte Prüfung","Documented examination"),
    E4:t("Bestätigte Begehung oder Beobachtung","Approved inspection or observation"),
  };
  return q.evidence_level ? labels[q.evidence_level] || "" : "";
}
