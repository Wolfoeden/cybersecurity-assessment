import PDFDocument from "pdfkit";
import type { CaseView, Review } from "../shared/model.ts";
export function makeReport(
  c: CaseView,
  reviews: Record<string, Review>,
  released: string,
): Promise<Buffer> {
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
  title("Prüfumfang");
  body(c.profile.scope);
  body(c.profile.version);
  body(
    "Version 1 · " +
      c.senior +
      " · " +
      new Intl.DateTimeFormat("de-DE", {
        dateStyle: "long",
        timeZone: "Europe/Berlin",
      }).format(new Date(released)),
  );
  title("Ergebnis");
  for (const q of c.profile.questions)
    body(q.topic + " – " + reviews[q.id].rating);
  title("Offene Punkte und Empfehlungen");
  const open = c.profile.questions.filter(
    (q) => reviews[q.id].rating !== "Erfüllt",
  );
  if (!open.length)
    body(
      "Für den vereinbarten Umfang wurden keine offenen Punkte festgestellt.",
    );
  for (const q of open) body(q.topic + " – " + reviews[q.id].recommendation);
  for (const q of c.profile.questions) {
    doc.addPage();
    title(q.topic);
    doc.fontSize(18).fillColor("#102117").text(q.title);
    const answer = c.answers[q.id],
      review = reviews[q.id];
    title("Selbstauskunft");
    body(answer.choice);
    if (answer.note) body(answer.note);
    title("Fallnachweis");
    body(
      answer.evidence
        ? answer.evidence.name + "\n" + answer.evidence.text
        : "Kein Nachweis eingereicht.",
    );
    title("Prüfkriterium");
    body(q.source + "\n" + q.guidance);
    title("Feststellung · " + review.rating);
    body(review.finding);
    title("Empfehlung");
    body(review.recommendation);
  }
  doc.end();
  return done;
}
