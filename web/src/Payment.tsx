import { t } from "./locale";
import React, { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import type { CaseView } from "../shared/model";
import { api, message } from "./api";
interface WalletApi {
  getNetworkId(): Promise<number>;
  signTx(tx: string, partial: boolean): Promise<string>;
  submitTx(tx: string): Promise<string>;
}
type WalletEntry = { name: string; enable(): Promise<WalletApi> };
export function Payment({
  c,
  verified,
  onUpdate,
}: {
  c: CaseView;
  verified: boolean;
  onUpdate: (v: CaseView) => void;
}) {
  const wallets = Object.entries(
    (window as Window & { cardano?: Record<string, WalletEntry> }).cardano ||
      {},
  ).filter(([, w]) => typeof w?.enable === "function");
  const [wallet, select] = useState(""),
    [ack, accept] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [pending, track] = useState("");
  const awaiting = pending || c.paymentHash;
  useEffect(() => {
    if (!awaiting || c.chain.settlement) return;
    let active = true;
    const poll = async () => {
      try {
        const v = await api<CaseView>(
          "/api/cases/" + c.id + "/payment/confirm",
          "POST",
          { hash: awaiting },
        );
        if (active) onUpdate(v);
      } catch {
        /* Recheck until the signed transaction is indexed. */
      }
    };
    void poll();
    const timer = setInterval(poll, 7000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [awaiting, c.id, c.chain.settlement]);
  if (!c.chain.delivery || c.chain.settlement) return null;
  async function pay() {
    fail("");
    lock(true);
    try {
      const provider = wallets.find(
        ([k]) => k === (wallet || wallets[0]?.[0]),
      )?.[1];
      if (!provider)
        throw Error(t("Eine Cardano-Wallet für Preprod ist erforderlich.", "You need a Cardano Preprod wallet."));
      const w = await provider.enable();
      if ((await w.getNetworkId()) !== 0)
        throw Error(t("Bitte in der Wallet Cardano Preprod wählen.", "Select Cardano Preprod in your wallet."));
      const base = "/api/cases/" + c.id + "/payment/";
      const p = await api<{ hash: string; unsigned: string; signed?: string }>(
        base + "plan",
        "POST",
        {},
      );
      let signed = p.signed;
      if (!signed) {
        const sig = await w.signTx(p.unsigned, true);
        signed = (
          await api<{ signed: string }>(base + "witness", "POST", {
            hash: p.hash,
            witness: sig,
          })
        ).signed;
      }
      try {
        const confirmedHash = await w.submitTx(signed);
        if (confirmedHash !== p.hash)
          throw Error(t("Abweichende Transaktionskennung.", "Transaction ID mismatch."));
      } catch (e) {
        try {
          onUpdate(await api(base + "confirm", "POST", { hash: p.hash }));
          return;
        } catch {
          throw e;
        }
      }
      track(p.hash);
    } catch (e) {
      fail(message(e));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="sec">
      {pending ? (
        <p role="status">
          {t("Auszahlung gesendet. Die Bestätigung auf Preprod steht aus.", "Payout submitted. Awaiting confirmation on Preprod.")}
        </p>
      ) : (
        <>
          <label className="accept">
            <input
              type="checkbox"
              checked={ack}
              disabled={!verified || busy}
              onChange={(e) => accept(e.target.checked)}
            />
            {t("Ich nehme die Lieferung an", "I accept the delivery")}
          </label>
          <small>
            {verified
              ? t("5 tADA an die vereinbarte Prüfer-Wallet, zuzüglich Netzwerkgebühr.", "5 tADA to the agreed assessor wallet, plus the network fee.")
              : t("Bitte zuerst die heruntergeladene PDF prüfen.", "Check the downloaded PDF first.")}
          </small>
          {wallets.length > 1 && (
            <label>
              Wallet
              <select
                value={wallet || wallets[0][0]}
                onChange={(e) => select(e.target.value)}
              >
                {wallets.map(([k, w]) => (
                  <option key={k} value={k}>
                    {w.name || k}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="btn p"
            disabled={!ack || !verified || busy || !wallets.length}
            onClick={pay}
          >
            <Wallet />
            {t("Auszahlung mit Wallet freigeben", "Approve payout with wallet")}
          </button>
          {!wallets.length && (
            <small>{t("Öffnen Sie den Fall mit Ihrer Cardano-Preprod-Wallet.", "Open this case with your Cardano Preprod wallet.")}</small>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
