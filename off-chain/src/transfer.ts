import { KoiosProvider, TxBuilder, message, output, validity } from "@meshsdk/core";

// Plain Preprod transactions the portal prepares and a browser wallet signs.
// Nothing is locked in a script: no escrow.

function builder() {
  return new TxBuilder({ network: "preprod", provider: new KoiosProvider("preprod") });
}

/** The customer's fee: a plain payment from the customer's wallet, with a CIP-20 note. */
export async function planTransfer(from: string, to: string, lovelace: bigint, note: string[]) {
  if (lovelace <= 0n) throw new Error("Amount must be positive");
  const built = await builder().build([output({ address: to, value: { lovelace } }), message({ text: note }), validity({ until: Date.now() + 5 * 60_000 })], { payer: from });
  return { tx: built.tx, txHash: built.txHash };
}

/** The assessor's anchor: the report fingerprint as a CIP-20 note; the wallet pays only the network fee. */
export async function planAnchor(from: string, note: string[]) {
  const built = await builder().build([message({ text: note }), validity({ until: Date.now() + 5 * 60_000 })], { payer: from });
  return { tx: built.tx, txHash: built.txHash };
}
