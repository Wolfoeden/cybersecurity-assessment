use aiken/collection/list
use aiken/interval
use aiken/primitive/bytearray
use cardano/address.{
  Address, VerificationKey, from_script, from_verification_key,
}
use cardano/assets
use cardano/transaction.{
  InlineDatum, Input, Output, OutputReference, Transaction, placeholder,
}
use helpers.{mock_output_reference}

pub type Order {
  reference: ByteArray,
  customer: Address,
  assessor: Address,
  arbitrator: ByteArray,
  deliver_by: Int,
  accept_by: Int,
  fingerprint: ByteArray,
}

pub type Decision {
  Deliver(ByteArray)
  Accept
  RefundLate
  AwardAssessor
  AwardCustomer
}

validator assessment {
  spend(
    datum: Option<Order>,
    action: Decision,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(order) = datum
    expect Some(own) = list.find(
      tx.inputs,
      fn(i) { i.output_reference == own_ref },
    )
    expect VerificationKey(buyer) = order.customer.payment_credential
    expect VerificationKey(seller) = order.assessor.payment_credential
    let signed = fn(key) { list.has(tx.extra_signatories, key) }
    let paid = fn(address) {
      list.any(
        tx.outputs,
        fn(o) {
          o.address == address && assets.lovelace_of(o.value) >= assets.lovelace_of(
            own.output.value,
          )
        },
      )
    }
    // Each payout satisfies one escrow. The wallet can add fee inputs.
    expect
      list.all(
        tx.inputs,
        fn(i) {
          when i.output.address.payment_credential is {
            VerificationKey(_) -> True
            _ -> i.output_reference == own_ref
          }
        },
      )
    expect
      own.output.value == assets.from_lovelace(
        assets.lovelace_of(own.output.value),
      )
    expect
      order.deliver_by < order.accept_by && bytearray.length(order.reference) == 32
    expect
      buyer != seller && buyer != order.arbitrator && seller != order.arbitrator
    expect bytearray.length(order.arbitrator) == 28
    let delivered = bytearray.length(order.fingerprint) == 32
    when action is {
      Deliver(hash) -> {
        expect order.fingerprint == #"" && bytearray.length(hash) == 32
        expect [next] = list.filter(
          tx.outputs,
          fn(o) { o.address == own.output.address },
        )
        let updated: Data = Order { ..order, fingerprint: hash }
        signed(seller) && interval.is_entirely_before(
          tx.validity_range,
          order.deliver_by,
        ) && next.datum == InlineDatum(updated) && next.value == own.output.value
      }
      Accept ->
        delivered && signed(buyer) && interval.is_entirely_before(
          tx.validity_range,
          order.accept_by,
        ) && paid(order.assessor)
      RefundLate ->
        order.fingerprint == #"" && signed(buyer) && interval.is_entirely_after(
          tx.validity_range,
          order.deliver_by - 1,
        ) && paid(order.customer)
      AwardAssessor ->
        delivered && signed(order.arbitrator) && interval.is_entirely_after(
          tx.validity_range,
          order.accept_by - 1,
        ) && paid(order.assessor)
      AwardCustomer ->
        delivered && signed(order.arbitrator) && interval.is_entirely_after(
          tx.validity_range,
          order.accept_by - 1,
        ) && paid(order.customer)
    }
  }

  else(_) {
    fail
  }
}

const customer_key = #"11111111111111111111111111111111111111111111111111111111"

const assessor_key = #"22222222222222222222222222222222222222222222222222222222"

const arbitrator_key =
  #"33333333333333333333333333333333333333333333333333333333"

const file_hash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

fn sample_order(fingerprint: ByteArray) -> Order {
  Order {
    reference: #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    customer: from_verification_key(customer_key),
    assessor: from_verification_key(assessor_key),
    arbitrator: arbitrator_key,
    deliver_by: 5000,
    accept_by: 10000,
    fingerprint,
  }
}

fn locked(order: Order) -> Output {
  Output {
    address: from_script(
      #"44444444444444444444444444444444444444444444444444444444",
    ),
    value: assets.from_lovelace(5000000),
    datum: InlineDatum(order),
    reference_script: None,
  }
}

fn attempt(
  order: Order,
  decision: Decision,
  signer: ByteArray,
  time: Int,
  out: Output,
) -> Bool {
  let ref = mock_output_reference(0)
  let tx = Transaction {
    ..placeholder,
    inputs: [Input { output_reference: ref, output: locked(order) }],
    outputs: [out],
    extra_signatories: [signer],
    validity_range: interval.between(time, time + 1),
  }
  assessment.spend(Some(order), decision, ref, tx)
}

test payout_requires_customer_signature_correct_payee_and_full_amount() {
  let order = sample_order(file_hash)
  let payout = Output { ..locked(order), address: order.assessor }
  and {
    attempt(order, Accept, customer_key, 6000, payout),
    !attempt(order, Accept, assessor_key, 6000, payout),
    !attempt(
      order,
      Accept,
      customer_key,
      6000,
      Output { ..payout, address: order.customer },
    ),
    !attempt(
      order,
      Accept,
      customer_key,
      6000,
      Output { ..payout, value: assets.from_lovelace(4999999) },
    ),
  }
}

test delivery_preserves_reference_and_obeys_deadline() {
  let order = sample_order(#"")
  let delivered = sample_order(file_hash)
  let wrong_order = Order {
    ..delivered,
    reference: #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  }
  and {
    attempt(order, Deliver(file_hash), assessor_key, 4900, locked(delivered)),
    !attempt(order, Deliver(file_hash), assessor_key, 4900, locked(wrong_order)),
    !attempt(order, Deliver(file_hash), assessor_key, 5000, locked(delivered)),
  }
}

test arbitration_begins_at_expiry_only_on_a_delivered_order() {
  let order = sample_order(file_hash)
  let payout = Output { ..locked(order), address: order.customer }
  and {
    attempt(order, AwardCustomer, arbitrator_key, 10000, payout),
    !attempt(order, AwardCustomer, arbitrator_key, 9998, payout),
    !attempt(order, AwardCustomer, customer_key, 10000, payout),
    !attempt(sample_order(#""), AwardCustomer, arbitrator_key, 10000, payout),
    !attempt(order, RefundLate, customer_key, 10000, payout),
  }
}
