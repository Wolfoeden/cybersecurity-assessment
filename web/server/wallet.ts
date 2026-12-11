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
  if (!r.ok) throw problem("Cardano Preprod ist gerade nicht erreichbar.", 503);
  const rows = await r.json() as { tx_hash: string; num_confirmations: number | null }[];
  if (!Array.isArray(rows) || rows.some(row => row.tx_hash !== hash))
    throw problem("Die Netzwerkantwort passt nicht zur Transaktion.", 503);
  return rows.some(row => Number.isSafeInteger(row.num_confirmations) && Number(row.num_confirmations) > 0);
}

// A timeout in the browser is not proof of failure. Keep the same transaction
// until its on-chain validity has ended and the index still reports no block.
export async function expiredUnconfirmed(unsigned: string, hash: string) {
  const expiry = C.Transaction.from_hex(unsigned).body().ttl_bignum();
  if (!expiry) return false;
  const tip = await fetch("https://preprod.koios.rest/api/v1/tip", {
    signal: AbortSignal.timeout(10000),
  });
  if (!tip.ok) return false;
  const [block] = await tip.json() as { abs_slot: number }[];
  return Number.isSafeInteger(block?.abs_slot) &&
    block.abs_slot > Number(expiry.to_str()) + 60 && !(await onChain(hash));
}
