import React, { useRef, useState } from "react";
import type { Anchor } from "./caseTypes";

export async function matchesFingerprint(file: Blob, fingerprint: string) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  return hex === fingerprint;
}

export function PdfProof({ report }: { report: NonNullable<Anchor["report"]> }) {
  const selection = useRef(0);
  const [result, setResult] = useState("");
  const confirmed = report.state === "anchored" && !!report.hash;
  async function check(file?: File) {
    const current = ++selection.current;
    if (!file) return setResult("");
    if (file.size > 64 * 1024 * 1024) return setResult("Die Datei ist größer als 64 MB.");
    setResult("Datei wird geprüft …");
    try {
      const match = await matchesFingerprint(file, report.fingerprint);
      if (current === selection.current) setResult(match
        ? "Die Datei stimmt mit dem auf Cardano bestätigten Prüfbericht überein."
        : "Die Datei stimmt nicht mit diesem Prüfbericht überein.");
    } catch {
      if (current === selection.current) setResult("Datei konnte nicht gelesen werden.");
    }
  }
  return <details className="proof-details">
    <summary>{confirmed ? "PDF auf Echtheit prüfen" : "Fingerprint der PDF"}</summary>
    {confirmed && <>
      <p className="lbl note">Wählen Sie Ihren Bericht aus. Die Datei bleibt auf Ihrem Gerät.</p>
      <input type="file" accept=".pdf,application/pdf" aria-label="PDF zum Vergleich auswählen"
        onChange={event => void check(event.target.files?.[0])} />
      <p role="status">{result}</p>
    </>}
    <span className="lbl">SHA-256</span><code>{report.fingerprint}</code>
    {report.signer && <><span className="lbl">Signierende Wallet</span><code>{report.signer}</code></>}
  </details>;
}
