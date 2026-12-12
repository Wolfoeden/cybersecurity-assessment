import React, { useState } from "react";
import { CheckCircle, Download, FileText, Landmark, Search, Wallet } from "lucide-react";
import { api, message, portalHeaders } from "./api";
import type { Fee, Invoice } from "./caseTypes";
import { t } from "./locale";
import { download } from "./Wallet";

const euro = (cents:number) => (cents/100).toLocaleString(t("de-DE","en-IE"), {style:"currency",currency:"EUR"});
const date = (s:string) => new Date(s+"T12:00:00Z").toLocaleDateString(t("de-DE","en-GB"),{dateStyle:"medium",timeZone:"UTC"});

export function FeeLabel({ fee }: {fee:Fee}) {
  const q = fee.quote;
  const cardano = fee.ada.toLocaleString(t("de-DE","en-GB"))+" tADA";
  return <strong>{q && <>{euro(q.totalCents)} {q.test ? t("Testrechnung","test invoice") : t("auf Rechnung","by invoice")}</>}
    {q && fee.cardano && t(" oder "," or ")}
    {fee.cardano !== false && cardano}</strong>;
}

type Endpoint=(path:string)=>string;
type Action=(work:()=>Promise<unknown>,done?:string)=>Promise<void>;
export function InvoicePayment({fee, endpoint, id, company, busy, act, setFee, children}:{
  fee:Fee; endpoint:Endpoint; id:string; company:string; busy:boolean; act:Action;
  setFee:(v:Fee)=>void; children:React.ReactNode;
}){
  const [method,choose]=useState<"invoice"|"cardano"|null>(null);
  const number=fee.invoice?.number;
  const refresh=async()=>setFee(await api<Fee>(endpoint("/fee/"+id)));
  const current=fee.invoice;
  if(current) return <section className="bill" aria-label={t("Rechnung","Invoice")}>
    <h3><FileText size={19}/>{current.test?t("Testrechnung","Test invoice"):t("Rechnung","Invoice")} {number}</h3>
    <div className="bill-row"><strong>{euro(current.totalCents)}</strong>
      <span>{current.paid?t("Bezahlt","Paid"):t("Fällig am ","Due ")+date(current.dueDate)}</span></div>
    <p role="status">{current.paid?t("Zahlung bestätigt. Ihr Prüfbericht ist freigeschaltet.","Payment confirmed. Your report is ready to download.")
      :current.test?t("Testbetrieb. Bitte kein Geld überweisen. Die Administration kann den Zahlungseingang simulieren.","Test mode. Do not send money. An administrator can simulate receipt.")
      :t("Überweisen Sie den Betrag an die IBAN auf der Rechnung. Geben Sie die Rechnungsnummer als Verwendungszweck an. Nach Prüfung des Zahlungseingangs wird die PDF hier freigeschaltet.","Transfer the amount to the IBAN on the invoice. Use the invoice number as your payment reference. The report will be available here once receipt is verified.")}</p>
    <div className="bill-actions">
      <button className="btn" disabled={busy} onClick={()=>void act(()=>download(endpoint("/invoice/"+id+"/pdf"),portalHeaders()))}>
        <Download size={16}/>{t("Rechnung herunterladen","Download invoice")}</button>
      {!current.paid && <button className="btn q" disabled={busy} onClick={()=>void act(refresh)}>{t("Status prüfen","Check status")}</button>}
    </div>
    {current.paid && children}
  </section>;
  const q = fee.quote;
  if(!q || fee.state!=="open")return <>{children}</>;
  const useBank = fee.cardano===false || method==="invoice";
  return <section className="bill">
    <h3>{t("Prüfbericht bezahlen","Pay for your report")}</h3>
    {fee.cardano && <div className="bill-options" role="group" aria-label={t("Zahlungsart","Payment method")}>
      <button type="button" aria-pressed={useBank} disabled={busy} onClick={()=>choose("invoice")}>
        <Landmark size={20}/><span>{t("Rechnung · IBAN","Invoice · IBAN")}<small>{euro(q.totalCents)}{q.test && t(" · Test"," · Test")}</small></span></button>
      <button type="button" aria-pressed={method==="cardano"} disabled={busy} onClick={()=>choose("cardano")}>
        <Wallet size={20}/><span>Cardano<small>{fee.ada} tADA · Preprod</small></span></button>
    </div>}
    {useBank && <form className="form" onSubmit={event=>{
      event.preventDefault();
      const f=new FormData(event.currentTarget);
      void act(async()=>{
        const invoice=await api<Invoice>(endpoint("/invoice/"+id),"POST",{
          name:f.get("name"),address:f.get("address"),pdfConsent:f.has("pdf"),quoteId:q.quoteId,
        });
        setFee({...fee,invoice,cardano:false,hash:null,state:invoice.paid?"paid":"invoice"});
      });
    }}>
      {q.test && <p className="lbl">{t("Testrechnung. Bitte kein Geld überweisen.","Test invoice. Do not send money.")}</p>}
      <label>{t("Rechnungsempfänger","Bill to")}<input name="name" required minLength={2} maxLength={120} defaultValue={company} autoComplete="organization"/></label>
      <label>{t("Vollständige Rechnungsanschrift","Full billing address")}
        <textarea name="address" required rows={3} minLength={6} maxLength={220} placeholder={t("Straße und Hausnummer, PLZ, Ort, Land","Street and number, postcode, city, country")}/>
        <small>{t("Maximal vier Zeilen.","Up to four lines.")}</small></label>
      <div className="bill-row"><span>{t("Netto","Net")}</span><span>{euro(q.netCents)}</span></div>
      <div className="bill-row"><span>{t("Umsatzsteuer","VAT")} · {q.vatBps/100} %</span><span>{euro(q.taxCents)}</span></div>
      {q.taxNote && <small>{q.taxNote}</small>}
      <div className="bill-row"><strong>{t("Gesamtbetrag","Total")}</strong><strong>{euro(q.totalCents)}</strong></div>
      <p>{t("Zahlungsziel ","Payment terms ")}{q.days}{t(" Tage. Sobald die Rechnung erstellt ist, gilt die Banküberweisung für diesen Bericht."," days. Once issued, this report must be paid for by bank transfer.")}</p>
      <label className="check"><input name="pdf" type="checkbox" required/><span>{t("Die Angaben stimmen. Ich möchte die Rechnung als PDF erhalten.","The billing details are correct. I agree to receive the invoice as a PDF.")}</span></label>
      <button type="submit" className="btn p big" disabled={busy}><FileText size={17}/>{q.test?t("Testrechnung erstellen","Create test invoice"):t("Rechnung erstellen","Create invoice")}</button>
    </form>}
    {!useBank && method==="cardano" && children}
  </section>;
}

type OpenInvoice = Pick<Invoice,"number"|"dueDate"|"totalCents"|"test"> & {
  caseId:string; customerName:string; paidOn:string|null;
};
function cents(raw:string){
  const match=/^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(raw.trim());
  return match?Number(match[1])*100+Number((match[2]||"").padEnd(2,"0")):-1;
}

export function InvoiceInbox({endpoint}:{endpoint:Endpoint}) {
  const [rows,list]=useState<OpenInvoice[]|null>(null);
  const [busy,lock]=useState(false),[error,fail]=useState(""),[paid,confirmed]=useState("");
  const [selected,select]=useState("");
  async function act(work:()=>Promise<void>){
    if(busy)return;
    lock(true);fail("");confirmed("");
    try{await work()}catch(e){fail(message(e))}finally{lock(false)}
  }
  async function load(filter=""){
    select("");list(null);
    const url=new URL(endpoint("/invoices"),location.origin);
    if(filter.trim())url.searchParams.set("number",filter.trim().toUpperCase());
    list(await api<OpenInvoice[]>(url.pathname+url.search));
  }
  return <details className="card sheet bill-inbox" onToggle={e=>{if(e.currentTarget.open)void act(()=>load())}}>
    <summary><Landmark size={18}/>{t("Rechnungen und Zahlungseingänge","Invoices and bank receipts")}</summary>
    <div className="bill">
      <form className="bill-search" onSubmit={e=>{e.preventDefault();const n=new FormData(e.currentTarget).get("number");void act(()=>load(String(n||"")))}}>
        <label>{t("Rechnungsnummer","Invoice number")}<input name="number" placeholder={t("Offene Rechnungen","Unpaid invoices")} maxLength={32}/></label>
        <button className="btn" disabled={busy}><Search size={16}/>{t("Suchen","Search")}</button>
      </form>
      {paid && <p role="status"><CheckCircle size={16}/> {paid} · {t("Zahlung bestätigt. Bericht freigeschaltet.","Payment confirmed. Report unlocked.")}</p>}
      {error && <p role="alert">{error}</p>}
      {busy && <p>{t("Wird verarbeitet …","Working…")}</p>}
      {rows?.length===0 && <p>{t("Keine passenden Rechnungen.","No matching invoices.")}</p>}
      {rows?.map(row=><section className="bill-entry" key={row.number}>
        <div className="bill-row">
          <div><strong>{row.number} · {row.customerName}</strong><p>{row.caseId} · {euro(row.totalCents)} · {row.paidOn?t("Bezahlt am ","Paid on ")+date(row.paidOn):t("Fällig am ","Due ")+date(row.dueDate)}</p></div>
          {!row.paidOn && <button className="btn" disabled={busy} onClick={()=>{fail("");select(selected===row.number?"":row.number)}}>{selected===row.number?t("Schließen","Close"):t("Zahlung abgleichen","Review payment")}</button>}
        </div>
        {selected===row.number && !row.paidOn && <form className="form" onSubmit={e=>{
          e.preventDefault();
          const f=new FormData(e.currentTarget);
          void act(async()=>{
            const amountCents=cents(String(f.get("amount")));
            if(amountCents!==row.totalCents)throw Error(t("Der Betrag muss exakt mit der Rechnung übereinstimmen.","The amount must match the invoice exactly."));
            await api(endpoint("/invoices/receipt"),"POST",{number:row.number,amountCents,received:f.get("received"),bankReference:f.get("reference"),verified:f.has("checked")});
            confirmed(row.number);
            select("");list(rows.filter(i=>i.number!==row.number));
          });
        }}>
          {row.test&&<p>{t("Testrechnung. Nur einen Testeingang erfassen.","Test invoice. Record a simulated receipt only.")}</p>}
          <div className="bill-fields">
            <label>{t("Gutschrift in EUR","Amount received in EUR")}<input name="amount" inputMode="decimal" required placeholder="0,00"/></label>
            <label>{t("Buchungsdatum","Booking date")}<input name="received" type="date" required/></label>
            <label>{t("Bankreferenz der Buchung","Bank transaction reference")}<input name="reference" minLength={4} maxLength={100} required autoComplete="off"/></label>
          </div>
          <label className="check"><input type="checkbox" name="checked" required/><span>{t("Ich habe Rechnungsnummer und vollständigen Zahlungseingang auf dem Konto geprüft.","I have checked the invoice number and verified full receipt in the bank account.")}</span></label>
          <button type="submit" className="btn p" disabled={busy}>{t("Zahlung bestätigen und Bericht freischalten","Confirm payment and unlock report")}</button>
        </form>}
      </section>)}
    </div>
  </details>
}
