import PDFDocument from "pdfkit";
import type { CatalogLanguage } from "../shared/catalogEnglish.ts";
import { reportText } from "./report-locale.ts";

// The released report of an existing XPORTAL case as the PDF the customer downloads.
// The portal stores the bytes once; their SHA-256 is the fingerprint the assessor anchors.
type Review = {
  fulfillment?: string;
  finding_title?: string;
  finding?: string;
  rationale?: string;
  question_results?: {
    question: string; fulfillment: string; finding: string; rationale: string;
    evidence_reference: string; knowledge_reference: string; recommendation: string;
    source_quotes?: { label: string; quote: string }[];
  }[];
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
  criteria_snapshot?: { id: string; title: string }[];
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
  doc.moveDown().fillColor("#102117").fontSize(28).text(t("Prüfbericht", "Assessment report"));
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
  if (r.objective) body(t("Ziel: ", "Objective: ") + r.objective);

  const names = new Map((r.criteria_snapshot ?? []).map((c) => [c.id, c.title]));
  const reviews = Object.entries(r.reviews ?? {});
  title(t("Ergebnis", "Results"));
  for (const [id, v] of reviews)
    body(id + " " + label(names.get(id)) + " – " + (label(v.fulfillment) || "–"));
  if (r.open_criteria?.length)
    body(t("Nicht bewertet: ", "Not assessed: ") + r.open_criteria.join(", "));

  const recommendations = r.preassessment?.recommendations ?? [];
  if (recommendations.length) {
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
    title(t("Bewertung", "Assessment"));
    body(label(v.fulfillment) || "–");
    if (v.question_results?.length) {
      for (const q of v.question_results) {
        title(label(q.question));
        body(label(q.fulfillment) + " · " + q.finding);
        body(q.rationale);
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
