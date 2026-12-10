import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { deserializeDatum, MeshWallet, YaciProvider, type BuiltTx } from "@meshsdk/core";
import { describe, it, expect } from "vitest";
import { AssessmentEscrow, type AssessmentOrder } from "./assessment.js";
import { reportFingerprint } from "./report-fingerprint.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import { chainTime } from "./settings.js";

const indexer = process.env.INDEXER_URL;
const admin = process.env.YACI_ADMIN_URL;
const suite = indexer && admin ? describe : describe.skip;

suite("Assessment escrow on Yaci", () => {
  it("binds the senior's PDF and settles acceptance, missed delivery and both arbitral outcomes", async () => {
    const provider = new YaciProvider(indexer!, admin!);
    async function participant() {
      const mnemonic = MeshWallet.brew();
      const wallet = new MeshWallet({ networkId: 0, fetcher: provider, submitter: provider,
        key: { type: "mnemonic", words: mnemonic } });
      await wallet.init();
      const address = await wallet.getChangeAddress();
      for (const amount of ["10", "200", "200"]) await provider.addressTopup(address, amount);
      return { wallet, address };
    }
    const customer = await participant();
    const assessor = await participant();
    const arbitrator = await participant();
    const network = await resolveNetwork({ network: "preview", networkId: 0,
      provider: { kind: "yaci", url: indexer!, adminUrl: admin }, mnemonic: [] }, provider);
    const escrow = new AssessmentEscrow(network, provider);
    const pdf = Uint8Array.from(await readFile("../devnet/fixtures/assessment-example.pdf"));
    const fingerprint = await reportFingerprint(pdf.buffer);
    const altered = pdf.slice();
    altered[12] ^= 1;
    expect(await reportFingerprint(altered.buffer)).not.toBe(fingerprint);
    async function confirm(built: BuiltTx) {
      await built.sign();
      await built.submit();
      await waitForTx(provider, built.txHash);
      return provider.fetchUTxOs(built.txHash);
    }
    for (const decision of ["accept", "refundLate", "awardAssessor", "awardCustomer"] as const) {
      const start = await chainTime(provider);
      const order: AssessmentOrder = { customer: customer.address, assessor: assessor.address,
        arbitrator: arbitrator.address, reference: randomBytes(32).toString("hex"),
        lovelace: 5_000_000n, deliverBy: start + (decision === "refundLate" ? 8000 : 75000),
        acceptBy: start + 90000 };
      const funding = await escrow.fund(order, customer.wallet);
      const locked = (await confirm(funding)).find(u => u.output.address === escrow.address)!;
      expect(locked.output.amount).toContainEqual(expect.objectContaining({ unit: "lovelace", quantity: "5000000" }));
      let state = locked;
      let delivery;
      if (decision !== "refundLate") {
        delivery = await escrow.deliver(order, locked, fingerprint, assessor.wallet);
        state = (await confirm(delivery)).find(u => u.output.address === escrow.address)!;
        const published = deserializeDatum(state.output.plutusData!);
        expect(published.fields[0].bytes).toBe(order.reference);
        expect(published.fields[6].bytes).toBe(fingerprint);
      }
      if (decision !== "accept") await waitUntil(provider,
        (decision === "refundLate" ? order.deliverBy : order.acceptBy) + 2000);
      const signer = decision.startsWith("award") ? arbitrator : customer;
      const beneficiary = decision === "accept" || decision === "awardAssessor" ? assessor : customer;
      const settlement = await escrow.settle(order, state, decision, signer.wallet);
      const outputs = await confirm(settlement);
      expect(outputs.some(u => u.output.address === beneficiary.address &&
        u.output.amount.some(asset => asset.unit === "lovelace" && asset.quantity === "5000000"))).toBe(true);
      console.log(JSON.stringify({ decision, funding: funding.txHash, delivery: delivery?.txHash,
        settlement: settlement.txHash, fingerprint: delivery && fingerprint, lovelace: String(order.lovelace) }));
    }
  }, 900_000);
});
