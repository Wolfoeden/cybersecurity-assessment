import {
  TxBuilder, deserializeAddress, guard, mConStr, mConStr0, mPubKeyAddress,
  output, spend, validity, type NetworkInput, type TxWallet, type UTxO,
} from "@meshsdk/core";
import { bundledBlueprint, findValidator, type GiftCardProvider } from "./contract.js";

export interface AssessmentOrder {
  reference: string;
  customer: string;
  assessor: string;
  arbitrator: string;
  deliverBy: number;
  acceptBy: number;
  lovelace: bigint;
}

function paymentAddress(address: string) {
  const { pubKeyHash, stakeCredentialHash, scriptHash, stakeScriptCredentialHash } = deserializeAddress(address);
  if (!pubKeyHash || scriptHash || stakeScriptCredentialHash) throw new Error("Expected a payment-key wallet");
  return mPubKeyAddress(pubKeyHash, stakeCredentialHash || undefined);
}

function orderDatum(order: AssessmentOrder, fingerprint: string) {
  return mConStr0([order.reference, paymentAddress(order.customer), paymentAddress(order.assessor),
    deserializeAddress(order.arbitrator).pubKeyHash, order.deliverBy, order.acceptBy, fingerprint]);
}

export class AssessmentEscrow {
  readonly builder: TxBuilder;
  readonly script;
  readonly address: string;

  constructor(network: NetworkInput, provider: GiftCardProvider) {
    if (!bundledBlueprint) throw new Error("Build the on-chain component first");
    this.builder = new TxBuilder({ network, provider });
    this.script = { code: findValidator(bundledBlueprint, "assessment.spend"), version: "V3" as const };
    this.address = this.builder.scriptAddress(this.script);
  }

  private lockedOutput(order: AssessmentOrder, hash: string) {
    return output({ address: this.address, value: { lovelace: order.lovelace },
      datum: { type: "inline", data: orderDatum(order, hash) } });
  }

  async fund(order: AssessmentOrder, wallet: TxWallet | string) {
    const keys = [order.customer, order.assessor, order.arbitrator].map(a => deserializeAddress(a).pubKeyHash);
    if (new Set(keys).size !== 3 || !keys.every(key => /^[0-9a-f]{56}$/.test(key))) throw new Error("Three distinct signing keys required");
    if (!/^[0-9a-f]{64}$/.test(order.reference) || order.lovelace <= 0n ||
        !Number.isSafeInteger(order.deliverBy) || !Number.isSafeInteger(order.acceptBy) || order.acceptBy <= order.deliverBy) {
      throw new Error("Invalid assessment order");
    }
    return this.builder.build([guard.pubKey({ keyHash: keys[0] }), this.lockedOutput(order, "")], { payer: wallet });
  }

  async deliver(order: AssessmentOrder, input: UTxO, fingerprint: string, wallet: TxWallet) {
    if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error("A SHA-256 fingerprint is required");
    return this.builder.build([
      spend.plutus({ utxo: input, script: this.script, redeemer: { data: mConStr0([fingerprint]) } }),
      guard.pubKey({ keyHash: deserializeAddress(order.assessor).pubKeyHash }),
      validity({ until: order.deliverBy }), this.lockedOutput(order, fingerprint),
    ], { payer: wallet });
  }

  async settle(order: AssessmentOrder, input: UTxO, decision: keyof typeof settlements, wallet: TxWallet | string) {
    const { action, signer, beneficiary } = settlements[decision];
    const bounds = decision === "accept" ? { until: order.acceptBy } :
      { from: (decision === "refundLate" ? order.deliverBy : order.acceptBy) + 1000 };
    return this.builder.build([
      spend.plutus({ utxo: input, script: this.script, redeemer: { data: mConStr(action, []) } }),
      guard.pubKey({ keyHash: deserializeAddress(order[signer]).pubKeyHash }), validity(bounds),
      output({ address: order[beneficiary], value: { lovelace: order.lovelace } }),
    ], { payer: wallet });
  }
}

const settlements = {
  accept: { action: 1, signer: "customer", beneficiary: "assessor" },
  refundLate: { action: 2, signer: "customer", beneficiary: "customer" },
  awardAssessor: { action: 3, signer: "arbitrator", beneficiary: "assessor" },
  awardCustomer: { action: 4, signer: "arbitrator", beneficiary: "customer" },
} as const;
