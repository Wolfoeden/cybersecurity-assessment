import { createHash } from "node:crypto";
import { z } from "zod";
import { problem } from "./wallet.ts";

export function berlinDate(date=new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone:"Europe/Berlin" }).format(date);
}

export const address = z.string().trim().min(6).max(220)
  .refine(s=>!/[^\x20-\x7e\u00a0-\u00ff\n€]/u.test(s) && s.split("\n").length<=4);
export const partyName = z.string().trim().min(2).max(120).regex(/^[\x20-\x7e\u00a0-\u00ff]+$/u);

export function validIban(input:string) {
  if(!/^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(input))return false;
  if(input.startsWith("DE") && !/^DE\d{20}$/.test(input))return false;
  let remainder=0;
  for(const char of input.slice(4)+input.slice(0,4)){
    const value=parseInt(char,36);
    remainder=(remainder*(value>=10?100:10)+value)%97;
  }
  return remainder===1;
}

// No default price, tax rate or bank details for real transfers.
export function billing() {
  const env=process.env;
  const mode=env.PORTAL_INVOICE_MODE?.trim();
  if(!mode || mode==="off")return null;
  const test=mode==="test";
  const config=z.object({
    mode:z.enum(["test","live"]),
    netCents:z.coerce.number().int().min(1).max(100_000_000),
    vatBps:z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().max(10000)),
    days:z.coerce.number().int().min(1).max(365),
    taxNote:z.string().trim().max(150),
    seller:z.object({
      name:partyName, address, bankName:partyName.max(100),
      email:z.email().max(120), taxId:z.string().trim().min(3).max(48),
      iban:z.string().refine(value=>test ? value==="TEST" : validIban(value)),
    }),
  }).safeParse({
    mode, netCents:env.PORTAL_INVOICE_NET_CENTS, vatBps:env.PORTAL_INVOICE_VAT_BPS,
    days:env.PORTAL_INVOICE_DAYS,
    taxNote:env.PORTAL_INVOICE_TAX_NOTE ?? "",
    seller:test ? {
      name:"XPORTAL Test",address:"Testweg 1\n10115 Berlin",bankName:"Testbank",email:"billing@example.invalid",
      taxId:"TEST",iban:"TEST"
    }:{
      name:env.PORTAL_INVOICE_SELLER,address:env.PORTAL_INVOICE_ADDRESS?.replaceAll("\\n","\n"),
      taxId:env.PORTAL_INVOICE_TAX_ID,iban:env.PORTAL_INVOICE_IBAN?.replace(/\s/g,"").toUpperCase(),
      bankName:env.PORTAL_INVOICE_BANK,email:env.PORTAL_INVOICE_EMAIL,
    }
  });
  if(!config.success || (!config.data.vatBps && !config.data.taxNote))
    throw problem("Die Rechnungsdaten sind unvollständig.",503);
  const {netCents,vatBps,days,seller,taxNote}=config.data;
  const taxCents=Math.floor((netCents*vatBps+5000)/10000);
  const quoteId=createHash("sha256").update(JSON.stringify(config.data)).digest("hex");
  return { seller, quote:{test,days,netCents,vatBps,taxCents,totalCents:netCents+taxCents,taxNote,quoteId} };
}
