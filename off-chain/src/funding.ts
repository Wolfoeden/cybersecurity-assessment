import { KoiosProvider } from "@meshsdk/core";
import { AssessmentEscrow, type AssessmentOrder } from "./assessment.js";

/**
 * Build the customer's unsigned funding transaction on Preprod.
 * The customer's wallet address is the payer; the wallet signs it.
 */
export async function planFunding(order: AssessmentOrder) {
  const escrow = new AssessmentEscrow("preprod", new KoiosProvider("preprod"));
  const built = await escrow.fund(order, order.customer);
  return { address: escrow.address, tx: built.tx, txHash: built.txHash };
}
