import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronUp, Download } from "lucide-react";
import { message, portalHeaders } from "./api";
import type { CaseRecord } from "./caseTypes";
import { t } from "./locale";
import "./evidence-preview.css";

type Props = { file: NonNullable<CaseRecord["evidence"]>[number]; url: string; list?: boolean };

function extractionNote(limits: string) {
  const translated = limits
    .replace("Kein Textinhalt gefunden.", "No text found.")
    .replace(/Nur die ersten (\d+) Seiten wurden ausgelesen\./, "Only the first $1 pages were extracted.")
    .replace(/(\d+) Seite\(n\) ohne auslesbaren Text. OCR ist nicht eingerichtet\./,
      "$1 page(s) contain no readable text. OCR is unavailable.")
    .replace(/Text wurde auf ([\d.]+) Zeichen gekürzt\./, (_, n:string) =>
      "Text truncated to " + n.replaceAll(".", ",") + " characters.")
    .replace("Nur der Haupttext ist enthalten. Kopf- und Fußzeilen, Kommentare, Fußnoten und eingebettete Inhalte werden im Original geprüft.",
      "Body text only. Check the original for headers, footers, comments, footnotes and embedded material.")
    .replace("Das PDF ist passwortgeschützt.", "The PDF is password-protected.")
    .replace("Das PDF ist gegen das Kopieren von Text geschützt. Der Prüfer liest das Original.", "The PDF restricts copying. Check the original.");
  return t(limits, translated === limits ? "Text extraction was limited. Check the original file." : translated);
}

async function asPdf(blob: Blob) {
  const start = await blob.slice(0, 10).text();
  const end = await blob.slice(-1024).text();
  if (!["application/octet-stream", "application/pdf"].includes(blob.type) ||
      !/^%PDF-(?:1\.\d|2\.0)[\r\n]/.test(start) || !/%%EOF\s*$/.test(end)) {
    throw new Error(t("Diese Datei lässt sich nicht als PDF anzeigen.", "This file cannot be displayed as a PDF."));
  }
  return blob.slice(0, blob.size, "application/pdf");
}

export function Evidence({ file, url, list }: Props) {
  const [expanded, expand] = useState(false);
  const [error, fail] = useState("");
  const [loading, setLoading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const id = useId();
  const text = file.extracted_text?.trim() || "";
  const length = list ? 160 : 300;
  const clipped = text.length > length || text.split("\n", 6).length > 5;
  const compact = clipped ? text.replace(/\s+/g, " ") : text;
  const boundary = compact.lastIndexOf(" ", length);
  const snippet = compact.length > length
    ? compact.slice(0, boundary > length * 0.7 ? boundary : length).trimEnd() + "…"
    : compact;
  const pdf = /\.pdf$/i.test(file.name);
  const original = file.has_original !== false;
  useEffect(() => () => pending.current?.abort(), [url]);

  async function open(preview: boolean) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    fail("");
    setLoading(true);
    try {
      const response = await fetch(url, {headers: portalHeaders(), cache: "no-store",
        mode: "same-origin", redirect: "error", signal: controller.signal});
      if (!response.ok) throw new Error(t("Das Original konnte nicht geladen werden.", "Unable to load the original file."));
      const fileData = await response.blob();
      const data = preview ? await asPdf(fileData) : fileData;
      if (controller.signal.aborted) return;
      // The portal CSP disallows embedded PDF viewers. Only expose verified
      // PDF bytes to the native viewer, without credentials or an opener.
      const target = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = target;
      if (preview) { link.target = "_blank"; link.rel = "noopener noreferrer"; }
      else link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(target), 30_000);
    } catch (e) {
      if (!controller.signal.aborted) fail(message(e));
    } finally {
      pending.current = null;
      setLoading(false);
    }
  }
  return <article className="block ev-preview" aria-busy={loading}>
    <strong>{file.name}</strong>
    {!list && !file.question_ids?.length && <small>{t("Dem gesamten Thema zugeordnet", "Applies to the entire topic")}</small>}
    {text ? <div className="ev-text">
      <small>{t("Textauszug", "Text preview")}</small>
      <div id={id} className={expanded ? "ev-expanded" : undefined} tabIndex={expanded ? 0 : undefined}>
        {expanded ? text : snippet}
      </div>
      {clipped && <button type="button" className="desk-link" aria-expanded={expanded} aria-controls={id} onClick={() => expand(!expanded)}>
        {expanded ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
        {expanded ? t("Weniger anzeigen", "Show less") : t("Ausgelesenen Text anzeigen", "View extracted text")}
      </button>}
    </div> : <small>{t("Keine Textvorschau verfügbar.", "No text preview available.")}</small>}
    {file.extraction_limits && <small>{extractionNote(file.extraction_limits)}</small>}
    {original ? <div className="ev-actions">
      {pdf && typeof navigator !== "undefined" && navigator.pdfViewerEnabled && <button type="button" className="desk-link" disabled={loading} onClick={() => open(true)}>
        <ArrowUpRight size={16}/>{t("PDF in neuem Tab öffnen", "Open PDF in new tab")}
      </button>}
      <button type="button" className="desk-link" disabled={loading} onClick={() => open(false)}>
        <Download size={15}/>{t("Original herunterladen", "Download original")}
      </button>
    </div> : <small>{t("Kein Original hinterlegt.", "Original file unavailable.")}</small>}
    {loading && <small role="status">{t("Original wird geladen …", "Loading original…")}</small>}
    {error && <small role="alert">{error}</small>}
  </article>;
}
