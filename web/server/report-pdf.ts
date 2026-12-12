import PDFDocument from "pdfkit";
import type { CatalogLanguage } from "../shared/catalogEnglish.ts";
import { reportText } from "./report-locale.ts";
import { evidenceLabel, nextStep, outcome, riskLabel, statusLabels, summarizeReport, type ReportQuestion } from "../shared/report-summary.ts";

// The released report of an existing XPORTAL case as the PDF the customer downloads.
// The portal stores the bytes once; their SHA-256 is the fingerprint the assessor anchors.
type Review = {
  fulfillment?: string;
  finding_title?: string;
  finding?: string;
  rationale?: string;
  question_results?: ReportQuestion[];
};
export type ReleasedReport = {
  id: string;
  at?: string;
  assessor?: string;
  senior_approved_by?: string;
  senior_approved_at?: string;
  scope?: string;
  exclusions?: string;
  objective?: string;
  product?: string;
  company?: { client?: string };
  assessment_profile?:{methodology?:string};
  criteria_snapshot?: { id: string; title: string; subquestions?:{id:string;code?:string;question?:string;norm_element?:string;min_evidence_level?:number}[] }[];
  reviews?: Record<string, Review>;
  open_criteria?: string[];
  preassessment?: {
    recommendations?: {
      id?: string;
      title?: string;
      recommendation?: string;
      priority?: string;
      target_date?: string;
    }[];
  };
  warning?: string;
};

export function reportPdf(caseId: string, r: ReleasedReport, language: CatalogLanguage = "de"): Promise<Buffer> {
  const { t, label, date } = reportText(language);
  const direct=r.assessment_profile?.methodology==="third-party";
  const statuses=statusLabels(t);
  const controls=new Map((r.criteria_snapshot||[]).flatMap(k=>k.subquestions||[]).map(q=>[q.id,q]));
  const released = r.senior_approved_at || r.at || new Date().toISOString();
  const doc = new PDFDocument({
    size: "A4",
    margin: 52,
    info: {
      Title: t("Prüfbericht ", "Assessment report ") + caseId + " · " + r.id,
      Author: r.assessor || "XPORTAL",
      CreationDate: new Date(released),
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const title = (label: string) =>
    doc
      .moveDown(0.6)
      .font("Helvetica-Bold")
      .fillColor("#17643b")
      .fontSize(13)
      .text(label)
      .moveDown(0.25);
  const body = (s: string) =>
    doc
      .font("Helvetica")
      .fillColor("#25332b")
      .fontSize(11)
      .text(s, { lineGap: 3 })
      .moveDown(0.3);
  doc.fillColor("#17643b").font("Helvetica-Bold").fontSize(15).text("XPORTAL");
  doc.moveDown().fillColor("#102117").fontSize(28).text(direct?t("Prüfbericht · 3PA","Third-party assessment"):t("Prüfbericht", "Assessment report"));
  body(r.company?.client || r.product || caseId);
  body(
    caseId +
      " · " +
      r.id +
      t(" · freigegeben von ", " · approved by ") +
      (r.senior_approved_by || r.assessor || "Senior Assessor") +
      t(" am ", " on ") +
      date(released),
  );
  title(t("Prüfumfang", "Scope"));
  body(r.scope || "–");
  if (r.exclusions) body(t("Ausgeschlossen: ", "Exclusions: ") + r.exclusions);
  if (r.objective && !direct) body(t("Ziel: ", "Objective: ") + r.objective);
  if(direct) {
    const evidence = [...controls.values()][0]?.min_evidence_level;
    const level = [t("Strukturierte Selbstauskunft","Structured self-declaration"),
      t("Dokumentierte Information","Documented information"),t("Betriebliche oder technische Belege","Operational or technical evidence")][(evidence||0)-1];
    if(level)body(t("Geforderte Nachweise","Evidence required")+" · "+level);
    const summary=summarizeReport({criteria:r.criteria_snapshot,reviews:r.reviews,openCriteria:r.open_criteria});
    const {counts,open,gaps,met,excluded}=summary;
    const space=(height:number)=>{ if(doc.y+height>doc.page.height-doc.page.margins.bottom)doc.addPage(); };
    space(155);
    title(t("Ergebnis und nächste Schritte","Outcome and next steps"));
    doc.font("Helvetica-Bold").fillColor("#102117").fontSize(13).text(nextStep(summary,t),{lineGap:2}).moveDown(.5);
    const stats=[
      [counts.met,statuses.met],[gaps.length,t("Abweichungen","Gaps")],
      [counts.unclear,t("Zu klären","Clarify")],[counts.pending,statuses.pending],[counts.na,statuses.na],
    ] as const;
    const x=doc.page.margins.left, y=doc.y, width=(doc.page.width-2*x)/stats.length;
    for (const [i,[count,name]] of stats.entries()) {
      const start=x+i*width;
      doc.roundedRect(start,y,width-4,56,6).fill(i===0?"#e6f4eb":"#f1f5f2");
      doc.font("Helvetica-Bold").fontSize(17).fillColor("#173c2b").text(String(count),start+7,y+8,{width:width-16});
      doc.font("Helvetica").fontSize(9).fillColor("#25332b").text(name,start+7,y+31,{width:width-16});
    }
    doc.x=x;
    doc.y=y+66;
    if(counts.outside)body(statuses.outside+" · "+counts.outside);
    body(t("Die Bewertung gilt für den beschriebenen Umfang am Prüfstichtag. Sie ersetzt weder eine Zertifizierung noch eine Entscheidung über die Beauftragung.",
      "The assessment covers only the stated scope at the review date. It does not certify the supplier or authorise an engagement."));
    if(met.length){
      space(62);
      title(t("Was belegt ist","What is supported by evidence"));
      for (const topic of new Set(met.map(row=>row.topic))) {
        body(label(topic)+" · "+met.filter(row=>row.topic===topic).map(row=>row.code).join(", "));
      }
    }
    if(gaps.length){
      space(130);
      title(t("Was zu beheben ist","What to address"));
      body(t("Risiko = Auswirkung (1–4) × Eintrittswahrscheinlichkeit (1–3). Höchste dokumentierte Risiken zuerst.",
        "Risk = impact (1–4) × likelihood (1–3). Highest documented risks first."));
      for (const gap of gaps) {
        const q=gap.review!;
        space(110);
        title(gap.code+" · "+label(gap.topic)+" · "+riskLabel(q,t));
        body(statuses[gap.status]+" · "+q.finding);
        if(q.risk)body(t("Risiko","Risk")+" · "+q.risk);
        body(t("Maßnahme","Action")+" · "+(q.measure_minimum || q.recommendation || t("Nicht dokumentiert","Not documented")));
        if(q.finding_target_date)body(t("Zieltermin","Due date")+" · "+date(q.finding_target_date));
        if(q.finding_verification)body(t("Nachprüfung","Verification")+" · "+q.finding_verification);
      }
    }
    if(open.length){
      space(80);
      title(t("Was noch offen ist","What remains open"));
      for(const row of open){
        space(54);
        body(row.code+" · "+statuses[row.status]+" · "+label(row.title));
        if(row.review)body(row.review.recommendation || row.review.check_limits || row.review.rationale || row.review.finding);
      }
    }
    if(excluded.length){
      space(65);
      title(t("Nicht einbezogene Punkte","Excluded items"));
      for(const row of excluded)body(row.code+" · "+statuses[row.status]+" · "+label(row.title));
    }
  }

  const names = new Map((r.criteria_snapshot ?? []).map((c) => [c.id, c.title]));
  const reviews = Object.entries(r.reviews ?? {});
  if(!direct){
    title(t("Ergebnis", "Results"));
    for (const [id, v] of reviews)
      body(id + " " + label(names.get(id)) + " – " + (label(v.fulfillment) || "–"));
    if (r.open_criteria?.length)
      body(t("Nicht bewertet: ", "Not assessed: ") + r.open_criteria.join(", "));
  }

  const recommendations = r.preassessment?.recommendations ?? [];
  if (recommendations.length && (!direct || !reviews.some(([,v])=>v.question_results?.length))) {
    title(t("Empfehlungen", "Recommendations"));
    for (const x of recommendations) {
      // The service only uses a catalogue title if the assessor supplied no title.
      const fromCatalog = x.id && x.title === names.get(x.id) && !r.reviews?.[x.id]?.finding_title;
      body(
        [x.id, fromCatalog ? label(x.title) : x.title].filter(Boolean).join(" ") +
          (x.priority ? " · " + label(x.priority) : "") +
          (x.target_date ? t(" · bis ", " · due ") + x.target_date : "") +
          "\n" +
          (x.recommendation || ""),
      );
    }
  }
  for (const [id, v] of reviews) {
    doc.addPage();
    title(id);
    doc
      .font("Helvetica-Bold")
      .fontSize(18)
      .fillColor("#102117")
      .text(label(names.get(id)) || id);
    if(!direct || !v.question_results?.length) {
      title(t("Bewertung", "Assessment"));
      body(label(v.fulfillment) || "–");
    }
    if (v.question_results?.length) {
      for (const q of v.question_results) {
        const item=direct && q.question_id?controls.get(q.question_id):undefined;
        if(direct && doc.y>doc.page.height-doc.page.margins.bottom-155)doc.addPage();
        title((item?.code?item.code+" · ":direct&&q.code?q.code+" · ":"")+label(q.question));
        if(item?.norm_element)body(label(item.norm_element));
        body((direct?statuses[outcome(q)]:q.applicability==="nicht anwendbar"?t("Nicht anwendbar","Not applicable"):label(q.fulfillment)) + " · " + q.finding);
        body(q.rationale);
        if(direct && evidenceLabel(q,t))body(t("Prüfbasis","Review basis")+" · "+evidenceLabel(q,t));
        if(q.check_limits)body(t('Prüfgrenzen','Review limits')+' · '+q.check_limits);
        for (const citation of q.source_quotes ?? []) body(citation.label + " · „" + citation.quote + "“");
        if (q.evidence_reference) body(t("Nachweis: ", "Evidence: ") + q.evidence_reference);
        if (q.knowledge_reference) body(t("Fundstelle: ", "Source: ") + q.knowledge_reference);
        if (q.recommendation) body(t("Empfehlung: ", "Recommendation: ") + q.recommendation);
      }
      continue;
    }
    if (v.finding) {
      title(t("Feststellung", "Finding"));
      body(v.finding);
    }
    if (v.rationale) {
      title(t("Begründung", "Rationale"));
      body(v.rationale);
    }
  }
  if (r.warning) {
    doc.moveDown();
    body(label(r.warning));
  }
  doc.end();
  return done;
}
