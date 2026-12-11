import PDFDocument from "pdfkit";

// The released report of an existing XPORTAL case as the PDF the customer downloads.
// The portal stores the bytes once; their SHA-256 is the fingerprint the assessor anchors.
type Review = {
  fulfillment?: string;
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

export function reportPdf(caseId: string, r: ReleasedReport): Promise<Buffer> {
  const released = r.senior_approved_at || r.at || new Date().toISOString();
  const doc = new PDFDocument({
    size: "A4",
    margin: 52,
    info: {
      Title: "Prüfbericht " + caseId + " · " + r.id,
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
  const date = new Intl.DateTimeFormat("de-DE", {
    dateStyle: "long",
    timeZone: "Europe/Berlin",
  }).format(new Date(released));

  doc.fillColor("#17643b").font("Helvetica-Bold").fontSize(15).text("XPORTAL");
  doc.moveDown().fillColor("#102117").fontSize(28).text("Prüfbericht");
  body(r.company?.client || r.product || caseId);
  body(
    caseId +
      " · " +
      r.id +
      " · freigegeben von " +
      (r.senior_approved_by || r.assessor || "Senior Assessor") +
      " am " +
      date,
  );
  title("Prüfumfang");
  body(r.scope || "–");
  if (r.exclusions) body("Ausgeschlossen: " + r.exclusions);
  if (r.objective) body("Ziel: " + r.objective);

  const names = new Map((r.criteria_snapshot ?? []).map((c) => [c.id, c.title]));
  const reviews = Object.entries(r.reviews ?? {});
  title("Ergebnis");
  for (const [id, v] of reviews)
    body(id + " " + (names.get(id) || "") + " – " + (v.fulfillment || "–"));
  if (r.open_criteria?.length)
    body("Nicht bewertet: " + r.open_criteria.join(", "));

  const recommendations = r.preassessment?.recommendations ?? [];
  if (recommendations.length) {
    title("Empfehlungen");
    for (const x of recommendations)
      body(
        [x.id, x.title].filter(Boolean).join(" ") +
          (x.priority ? " · " + x.priority : "") +
          (x.target_date ? " · bis " + x.target_date : "") +
          "\n" +
          (x.recommendation || ""),
      );
  }
  for (const [id, v] of reviews) {
    doc.addPage();
    title(id);
    doc
      .font("Helvetica-Bold")
      .fontSize(18)
      .fillColor("#102117")
      .text(names.get(id) || id);
    title("Bewertung");
    body(v.fulfillment || "–");
    if (v.question_results?.length) {
      for (const q of v.question_results) {
        title(q.question);
        body(q.fulfillment + " · " + q.finding);
        body(q.rationale);
        for (const citation of q.source_quotes ?? []) body(citation.label + " · „" + citation.quote + "“");
        if (q.evidence_reference) body("Nachweis: " + q.evidence_reference);
        if (q.knowledge_reference) body("Fundstelle: " + q.knowledge_reference);
        if (q.recommendation) body("Empfehlung: " + q.recommendation);
      }
      continue;
    }
    if (v.finding) {
      title("Feststellung");
      body(v.finding);
    }
    if (v.rationale) {
      title("Begründung");
      body(v.rationale);
    }
  }
  if (r.warning) {
    doc.moveDown();
    body(r.warning);
  }
  doc.end();
  return done;
}
