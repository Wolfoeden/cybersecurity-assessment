import {
  deserializeAddress,
  deserializeDatum,
  KoiosProvider,
  pubKeyAddress,
  serializeAddressObj,
} from "@meshsdk/core";
import { AssessmentEscrow } from "./assessment.js";

/** Rebuild the payment exclusively from the confirmed delivery, without a signing key. */
export async function planAcceptance(
  delivery: string,
  reference: string,
  digest: string,
  customerKey: string,
  assessorKey: string,
) {
  const provider = new KoiosProvider("preprod");
  const escrow = new AssessmentEscrow("preprod", provider);
  const outputs = await provider.fetchUTxOs(delivery);
  const input = outputs.find(
    (u) => u.output.address === escrow.address && u.output.plutusData,
  );
  if (!input) throw Error("Bestätigte Lieferung fehlt.");
  const { fields } = deserializeDatum(input.output.plutusData!);
  const customer = serializeAddressObj(fields[1], 0),
    assessor = serializeAddressObj(fields[2], 0);
  if (
    fields[0].bytes !== reference ||
    fields[6].bytes !== digest ||
    deserializeAddress(customer).pubKeyHash !== customerKey ||
    deserializeAddress(assessor).pubKeyHash !== assessorKey
  ) {
    throw Error("Lieferung passt nicht zum Fall.");
  }
  const amount = BigInt(
    input.output.amount.find((a) => a.unit === "lovelace")!.quantity,
  );
  const acceptBy = Number(fields[5].int);
  if (amount !== 5000000n || Date.now() >= acceptBy)
    throw Error("Annahmefrist oder Honorar stimmt nicht.");
  input.input.txHash = delivery;
  const order = {
    reference,
    customer,
    assessor,
    arbitrator: serializeAddressObj(pubKeyAddress(fields[3].bytes), 0),
    deliverBy: Number(fields[4].int),
    acceptBy,
    lovelace: amount,
  };
  return escrow.settle(order, input, "accept", customer);
}
