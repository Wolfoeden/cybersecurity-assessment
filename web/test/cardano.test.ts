import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as C from "@emurgo/cardano-serialization-lib-nodejs";
import Fastify from "fastify";
import { connect } from "../server/db.ts";
import { assessorRoutes, type CaseApi } from "../server/assessor.ts";
import { feeRoutes, feeConfig } from "../server/fee.ts";
import { addWitness, onChain } from "../server/wallet.ts";
import { matchesFingerprint } from "../src/PdfProof.tsx";

function walletFixture() {
  const sk = C.PrivateKey.generate_ed25519();
  const address = C.EnterpriseAddress.new(0, C.Credential.from_keyhash(sk.to_public().hash())).to_address();
  const inputs = C.TransactionInputs.new(), outputs = C.TransactionOutputs.new();
  inputs.add(C.TransactionInput.new(C.TransactionHash.from_hex("01".repeat(32)), 0));
  outputs.add(C.TransactionOutput.new(address, C.Value.new(C.BigNum.from_str("5000000"))));
  const body = C.TransactionBody.new_tx_body(inputs, outputs, C.BigNum.from_str("175000"));
  const unsigned = C.Transaction.new(body, C.TransactionWitnessSet.new()).to_hex();
  const hash = C.FixedTransaction.from_hex(unsigned).transaction_hash();
  const witnesses = C.TransactionWitnessSet.new(), keys = C.Vkeywitnesses.new();
  keys.add(C.make_vkey_witness(hash, sk));
  witnesses.set_vkeys(keys);
  return { unsigned, hash: hash.to_hex(), witness: witnesses.to_hex(), address: address.to_bech32(), key: sk.to_public().hash().to_hex() };
}

test("CIP-30 requires a signature from the planned key on exactly this body", () => {
  const a = walletFixture(), b = walletFixture();
  assert.throws(() => addWitness(a.unsigned, b.witness, a.key));
  assert.throws(() => addWitness(a.unsigned, b.witness, b.key));
  const tx = C.FixedTransaction.from_hex(addWitness(a.unsigned, a.witness, a.key));
  assert.equal(tx.transaction_hash().to_hex(), a.hash);
});

test("Cardano confirmation binds delivery, fee and exact PDF bytes to the case", async (t) => {
  const db = await connect("memory://");
  const app = Fastify();
  t.after(async () => { await app.close(); await db.close(); });
  const a = walletFixture(), b = walletFixture(), id = "3PA-2026-777";
  const pdf = Buffer.from("%PDF-1.7\nXPORTAL\n%%EOF");
  const digest = createHash("sha256").update(pdf).digest("hex");
  let role = "senior", step = "freigegeben", version = "V1", accepted = "", deliveries = 0;
  const cases: CaseApi = async <T>(_req: unknown, path: string) => {
    if (path.endsWith("gate-preview")) return { revision: 1, preview_token: "test" } as T;
    if (path.endsWith("deliver-report")) { step = "bericht_uebermittelt"; deliveries++; }
    return { case: { id, tenant_id:"tenant_a", process: { step }, reports: [{ id: version }], revision: 1 }, viewer: { tenant_id:"tenant_a",case_role: role } } as T;
  };
  assessorRoutes(app, db, cases);
  feeRoutes(app, db, cases);
  const post = (path: string, payload: object = {}) => app.inject({ method:"POST", url:"/api/assessment/"+path, payload });
  const get = (path: string) => app.inject({ method:"GET", url:"/api/assessment/"+path });
  const release = "release/"+id, fee = "fee/"+id, download = "report/"+id;
  await db.rows("INSERT INTO portal_report(case_id,report_id,pdf,fingerprint,signer,hash,unsigned) VALUES($1,'V1',$2,$3,$4,$5,$6)",
    [id, pdf, digest, a.address, a.hash, a.unsigned]);
  t.mock.method(globalThis, "fetch", async () => Response.json([{ tx_hash: accepted, num_confirmations: 1 }]));
  await assert.rejects(onChain(a.hash));
  assert.equal((await post(release+"/witness", a)).statusCode, 200);
  assert.equal((await post(release+"/deliver")).statusCode, 409);
  assert.equal(deliveries, 0);
  accepted = a.hash;
  version = "V2";
  assert.equal((await post(release+"/deliver")).statusCode, 409);
  version = "V1";
  role = "customer";
  assert.equal((await post(fee+"/plan", {address: b.address})).statusCode, 409);
  assert.equal((await post(release+"/deliver")).statusCode, 403);
  role = "senior";
  assert.equal((await post(release+"/deliver")).statusCode, 200);
  assert.equal(deliveries, 1);
  role = "customer";
  assert.equal((await get(download)).statusCode, 402);
  await db.rows("INSERT INTO portal_fee(case_id,payer,lovelace,hash,unsigned) VALUES($1,$2,$3,$4,$5)",
    [id, b.address, String(feeConfig().lovelace), b.hash, b.unsigned]);
  assert.equal((await post(fee+"/witness", b)).statusCode, 200);
  assert.equal((await get(fee)).json().state, "pending");
  const retry = await post(fee+"/plan", {address: b.address});
  assert.equal(retry.json().hash, b.hash);
  assert.ok(retry.json().signed);
  assert.equal((await get(download)).statusCode, 402);
  accepted = b.hash;
  assert.equal((await get(fee)).json().state, "paid");
  assert.equal((await post(fee+"/plan", {address:b.address})).statusCode, 409);
  const file = await get(download);
  assert.equal(file.statusCode, 200);
  assert.equal(await matchesFingerprint(new Blob([new Uint8Array(file.rawPayload)]), digest), true);
  assert.equal(await matchesFingerprint(new Blob([new Uint8Array(file.rawPayload), "x"]), digest), false);
});
