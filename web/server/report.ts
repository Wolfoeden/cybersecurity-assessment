import PDFDocument from "pdfkit";
import type { CaseView, Review } from "../shared/model.ts";
import type { CatalogLanguage } from "../shared/catalogEnglish.ts";
import { reportText } from "./report-locale.ts";
export function makeReport(
  c: CaseView,
  reviews: Record<string, Review>,
  released: string,
  language: CatalogLanguage = "de",
): Promise<Buffer> {
  const { t, label, date } = reportText(language);
  const doc = new PDFDocument({
    size: "A4",
    margin: 52,
    info: { Title: "Preassessment – " + c.name, Author: c.senior },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (b) => chunks.push(b));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  function title(label: string) {
    doc
      .moveDown(0.6)
      .font("Helvetica-Bold")
      .fillColor("#17643b")
      .fontSize(13)
      .text(label)
      .moveDown(0.25);
  }
  function body(s: string) {
    doc
      .font("Helvetica")
      .fillColor("#25332b")
      .fontSize(11)
      .text(s, { lineGap: 3 })
      .moveDown(0.3);
  }
  doc.fillColor("#17643b").font("Helvetica-Bold").fontSize(15).text("XPORTAL");
  doc.moveDown().fillColor("#102117").fontSize(28).text("Preassessment");
  body(c.name);
  title(t("Prüfumfang", "Scope"));
  body(label(c.profile.scope));
  body(label(c.profile.version));
  body(
    "Version 1 · " +
      c.senior +
      " · " +
      date(released),
  );
  title(t("Ergebnis", "Results"));
  for (const q of c.profile.questions)
    body(label(q.topic) + " – " + label(reviews[q.id].rating));
  title(t("Offene Punkte und Empfehlungen", "Open issues and recommendations"));
  const open = c.profile.questions.filter(
    (q) => reviews[q.id].rating !== "Erfüllt",
  );
  if (!open.length)
    body(
      t("Für den vereinbarten Umfang wurden keine offenen Punkte festgestellt.",
        "No open issues were identified within the agreed scope."),
    );
  for (const q of open) body(label(q.topic) + " – " + reviews[q.id].recommendation);
  for (const q of c.profile.questions) {
    doc.addPage();
    title(label(q.topic));
    doc.fontSize(18).fillColor("#102117").text(label(q.title));
    const answer = c.answers[q.id],
      review = reviews[q.id];
    title(t("Selbstauskunft", "Self-assessment"));
    body(label(answer.choice));
    if (answer.note) body(answer.note);
    title(t("Fallnachweis", "Case evidence"));
    body(
      answer.evidence
        ? answer.evidence.name + "\n" + answer.evidence.text
        : t("Kein Nachweis eingereicht.", "No evidence submitted."),
    );
    title(t("Prüfkriterium", "Assessment criterion"));
    body(label(q.source) + "\n" + label(q.guidance));
    title(t("Feststellung · ", "Finding · ") + label(review.rating));
    body(review.finding);
    title(t("Empfehlung", "Recommendation"));
    body(review.recommendation);
  }
  doc.end();
  return done;
}
