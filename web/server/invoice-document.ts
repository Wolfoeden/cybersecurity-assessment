import PDFDocument from "pdfkit";

export type InvoiceDocument = {
  number: string;
  caseId: string;
  issued: string;
  serviceDate: string;
  dueDate: string;
  language: "de" | "en";
  seller: {
    name: string;
    address: string;
    taxId: string;
    iban: string;
    bankName: string;
    email: string;
  };
  customer: { name: string; address: string };
  netCents: number;
  vatBps: number;
  taxCents: number;
  totalCents: number;
  taxNote: string;
  test: boolean;
};

const green = "#14663f";
const ink = "#15291e";
const secondary = "#476456";
const line = "#d4e4d9";
const tint = "#edf5ef";
const amber = "#854509";
const amberTint = "#fff2d9";

export async function invoicePdf(data: InvoiceDocument): Promise<Buffer> {
  const { seller, customer, netCents, taxCents, totalCents, vatBps } = data;
  if (![netCents, taxCents, totalCents, vatBps].every(v => Number.isSafeInteger(v) && v >= 0)
      || totalCents !== netCents + taxCents) {
    throw new Error("Invalid invoice amounts");
  }
  const en = data.language === "en";
  const t = (de: string, english: string) => en ? english : de;
  const singleLine = (value: string) => value.replace(/[\t\n\r]+/g, " ").trim();
  const locale = t("de-DE", "en-GB");
  const dateFormat = new Intl.DateTimeFormat(locale, {
    day: "2-digit", month: en ? "short" : "2-digit", year: "numeric", timeZone: "UTC",
  });
  const date = (value: string) => dateFormat.format(new Date(value + "T00:00:00Z"));
  const integers = new Intl.NumberFormat(locale);
  const money = (cents: number) => integers.format(Math.floor(cents / 100))
    + t(",", ".") + String(cents % 100).padStart(2, "0") + " EUR";
  const rate = new Intl.NumberFormat(locale, {
    style: "percent", maximumFractionDigits: 2,
  }).format(vatBps / 10000);
  const title = data.test ? t("Testrechnung", "Test invoice") : t("Rechnung", "Invoice");
  const doc = new PDFDocument({
    size: "A4", margin: 0, lang: locale,
    info: { Title: title + " " + data.number, Author: seller.name },
  });
  const left = 40, width = doc.page.width - 2 * left, right = left + width;
  const pieces: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => pieces.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(pieces)));
    doc.on("error", reject);
  });
  doc.on("pageAdded", () => { throw new Error("Invoice exceeds one A4 page"); });

  // Use measured line breaks for long organisation names, addresses and bank
  // details. PDFKit's fixed text height can silently discard overflowing lines.
  function measure(value: string, w: number, size: number, bold: boolean) {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
    return doc.heightOfString(value, { width: w, lineGap: 1.5 });
  }
  function text(value: string, x: number, y: number, w: number, h: number,
                size = 10.5, bold = false, colour = ink, align: "left" | "right" = "left") {
    for (let pt = size; pt >= 8; pt -= 0.25) {
      if (measure(value, w, pt, bold) <= h) {
        doc.fillColor(colour).text(value, x, y, { width: w, lineGap: 1.5, align });
        return;
      }
    }
    throw new Error("Invoice field exceeds its available space");
  }
  function rule(y: number, from = left, to = right) {
    doc.lineWidth(0.7).moveTo(from, y).lineTo(to, y).stroke(line);
  }

  doc.rect(0, 0, doc.page.width, 5).fill(green);
  text("XPORTAL", left, 32, 140, 27, 16, true, green);
  if (data.test) {
    doc.roundedRect(right - 290, 26, 290, 28, 6).fill(amberTint);
    text(t("TESTRECHNUNG  /  Keine Zahlungsaufforderung", "TEST INVOICE  /  No payment requested"),
      right - 280, 35, 267, 15, 10.5, true, amber, "right");
  }
  text(title, left, 71, 242, 40, 28, true);
  text(t("Rechnungsnummer", "Invoice number"), right - 243, 69, 243, 14, 9.5, false, secondary, "right");
  text(data.number, right - 243, 85, 243, 28, 13, true, green, "right");

  const columns = [
    [t("Rechnungsdatum", "Invoice date"), date(data.issued)],
    [t("Leistungsdatum", "Service date"), date(data.serviceDate)],
    [data.test ? t("Beispielfrist", "Sample due date") : t("Fällig am", "Due date"), date(data.dueDate)],
    [t("Prüfauftrag", "Assessment ID"), data.caseId],
  ];
  columns.forEach(([label, value], i) => {
    const x = left + 123 * i, w = i === 3 ? right - x : 118;
    text(label, x, 121, w, 14, 9.5, false, secondary);
    text(value, x, 137, w, 23, 11, true);
  });
  rule(163);

  const colWidth = (width - 30) / 2;
  const party = (label: string, party: InvoiceDocument["customer"], x: number) => {
    text(label, x, 179, colWidth, 14, 9.5, true, green);
    const name = singleLine(party.name);
    const address = party.address.replace(/\r\n?/g, "\n");
    for (let pt = 10.5; pt >= 8; pt -= 0.25) {
      const nameH = measure(name, colWidth, pt + 1, true);
      const addressH = measure(address, colWidth, pt, false);
      if (nameH + addressH > 168) continue;
      text(name, x, 196, colWidth, nameH + 0.1, pt + 1, true);
      text(address, x, 200 + nameH, colWidth, addressH + 0.1, pt);
      return 200 + nameH + addressH;
    }
    throw new Error("Invoice address exceeds its available space");
  };
  const lastLine = Math.max(
    party(t("Rechnung an", "Bill to"), customer, left),
    party(t("Rechnungssteller", "Issued by"), seller, right - colWidth),
  );

  const table = Math.max(302, lastLine + 20);
  doc.roundedRect(left, table, width, 28, 5).fill(green);
  text(t("Leistung", "Service"), left + 12, table + 9, 290, 15, 9.5, true, "#ffffff");
  text(t("Menge", "Quantity"), right - 212, table + 9, 53, 15, 9.5, true, "#ffffff", "right");
  text(t("Netto", "Net amount"), right - 148, table + 9, 136, 15, 9.5, true, "#ffffff", "right");
  text(t("Informationssicherheits-Assessment inkl. Prüfbericht", "Information security assessment including report"),
    left + 12, table + 44, 284, 28, 10.5, true);
  text("1", right - 212, table + 44, 53, 16, 10.5, false, ink, "right");
  text(money(netCents), right - 148, table + 44, 136, 16, 10.5, false, ink, "right");
  rule(table + 72);

  const totals = right - 263;
  if (data.taxNote) {
    text(t("Steuerhinweis", "Tax note"), left, table + 90, 229, 14, 9.5, true, green);
    text(singleLine(data.taxNote), left, table + 107, 229, 71, 9.5, false, secondary);
  }
  const amount = (label: string, y: number, cents: number, total = false) => {
    const colour = total ? green : ink;
    text(label, totals, y, 108, 18, total ? 12 : 10.5, total, colour);
    text(money(cents), right - 156, y, 144, 20, total ? 14 : 10.5, total, colour, "right");
  };
  amount(t("Nettobetrag", "Subtotal"), table + 89, netCents);
  amount(t("Umsatzsteuer ", "VAT ") + rate, table + 111, taxCents);
  rule(table + 133, totals);
  amount(t("Gesamtbetrag", "Total"), table + 145, totalCents, true);

  const bank = Math.max(520, table + 187);
  doc.roundedRect(left, bank, width, 126, 9).fill(data.test ? amberTint : tint);
  text(data.test
    ? t("Nur zur Ansicht. Bitte keine Zahlung veranlassen.", "For preview only. Do not send payment.")
    : t("Bitte überweisen Sie den Gesamtbetrag mit der Rechnungsnummer.",
        "Please transfer the total using the invoice number as your reference."),
    left + 16, bank + 15, width - 32, 17, 11, true, data.test ? amber : green);
  const field = (label: string, value: string, offset: number, height: number, strong = false) => {
    text(label, left + 16, bank + offset, 116, height, 10, false, secondary);
    text(value, left + 138, bank + offset, width - 154, height, 10.5, strong);
  };
  const iban = seller.iban.replace(/\s/g, "").replace(/(.{4})(?=.)/g, "$1 ");
  const bankName = singleLine(seller.bankName);
  const longName = measure(bankName, width - 154, 10.5, false) > 24;
  field("IBAN", iban, longName ? 39 : 44, 18, true);
  field("Bank", bankName, longName ? 61 : 72, longName ? 38 : 26);
  field(t("Verwendungszweck", "Payment reference"), data.number, 100, 24, true);
  text(data.test
    ? t("Im Kundenportal wird der PDF-Download nach simuliertem Zahlungseingang freigeschaltet.",
        "In the customer portal, the PDF download becomes available after a simulated payment.")
    : t("Nach Zahlungseingang können Sie den Prüfbericht im Kundenportal als PDF herunterladen.",
        "Once payment is received, you can download the assessment report as a PDF in the customer portal."),
    left, bank + 140, width, 27, 10, false, secondary);

  rule(752);
  text(t("Kontakt", "Contact"), left, 765, 97, 14, 9.5, true, green);
  const email = singleLine(seller.email);
  text(email, left + 102, 765, width - 102, 36, 9.5);
  const taxY = measure(email, width - 102, 9.5, false) > 18 ? 805 : 787;
  text(t("Steuernummer / ID", "Tax number / ID"), left, taxY, 97, 13, 9.5, true, green);
  text(singleLine(seller.taxId), left + 102, taxY, width - 102, 26, 9.5);
  doc.end();
  return done;
}
