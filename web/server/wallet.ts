import * as C from "@emurgo/cardano-serialization-lib-nodejs";

export const problem = (message: string, statusCode = 409) =>
  Object.assign(new Error(message), { statusCode });

/** A Preprod payment address from a CIP-30 wallet (hex) or as bech32. */
export function preprodAddress(value: string) {
  try {
    const a = /^[0-9a-f]+$/i.test(value)
      ? C.Address.from_hex(value)
      : C.Address.from_bech32(value);
    const key = a.payment_cred()?.to_keyhash()?.to_hex();
    if (a.network_id() !== 0 || !key) return null;
    return { address: a.to_bech32(undefined), key };
  } catch {
    return null;
  }
}

/** Adds the wallet's signature for `key` to the unsigned transaction. */
export function addWitness(unsigned: string, witness: string, key: string) {
  const fixed = C.FixedTransaction.from_hex(unsigned),
    keys = C.TransactionWitnessSet.from_hex(witness).vkeys();
  for (let i = 0; keys && i < keys.len(); i++) {
    const w = keys.get(i),
      pk = w.vkey().public_key();
    if (
      pk.hash().to_hex() === key &&
      pk.verify(fixed.transaction_hash().to_bytes(), w.signature())
    ) {
      fixed.add_vkey_witness(w);
      return fixed.to_hex();
    }
  }
  throw problem("Die Wallet-Signatur fehlt.");
}

/** True once Preprod has the transaction in a block. */
export async function onChain(hash: string) {
  const r = await fetch("https://preprod.koios.rest/api/v1/tx_status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ _tx_hashes: [hash] }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) return false;
  const [s] = (await r.json()) as { num_confirmations?: number | null }[];
  return (s?.num_confirmations ?? 0) > 0;
}
