// The case API stores the sent terms with the version the customer accepts.
// Preserve the original wording in the case. Localize the exact matching fee
// separately in the UI, leaving all free text untouched.
type Quote = {totalCents:number; test:boolean};

export function offerFee(quote: Quote|null|undefined, ada: number) {
  return quote ? "Honorar: " + (quote.totalCents/100).toFixed(2) + " EUR" +
    (quote.test ? " (Testrechnung) / " + ada + " tADA (Preprod)" : " (Rechnung)")
    : "Honorar: " + ada + " tADA, zu überweisen beim Download des Prüfberichts.";
}

export function withoutFeeLine(message: string, line: string) {
  if(message === line)return "";
  return message.endsWith("\n\n"+line) ? message.slice(0,-line.length-2) : message;
}

export function acceptsInvoice(message:string|null|undefined, quote:Quote) {
  const line=message?.trimEnd().split("\n").at(-1) || "";
  // Legacy orders can simulate payment only. Never bill those orders in EUR.
  if(quote.test) {
    if(!/^Honorar: .* EUR /.test(line))return true;
    return line.startsWith("Honorar: "+(quote.totalCents/100).toFixed(2)+" EUR (Testrechnung) / ");
  }
  return line===offerFee(quote,0);
}
