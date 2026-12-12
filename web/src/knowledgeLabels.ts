import { t } from "./locale";

// Some older citations contain the title twice and a clipped PDF suffix.
// Normalise the display only. Signed documents retain their original bytes.
export function citationText(label:string) {
  const parts=label.split(/\s+·\s+/);
  const items=parts.filter((p,i)=>parts.indexOf(p)===i && p!=="PDF-");
  return items.join(" · ");
}
export function knowledgeTitle(s:{source_title:string;ref:string;page?:number|null}) {
  const ref = s.ref.trim().replace(/(?:\s*·\s*)?PDF-Seite \d+$/u,"");
  const title = ref.startsWith(s.source_title) ? ref : [s.source_title,ref].filter(Boolean).join(" · ");
  return citationText(title)+(s.page?t(" · S. "," · p. ")+s.page:"");
}
export function trainingLabel(text:string) {
  return /\b(?:tuev-|TÜV[-\s])/iu.test(text);
}
