# Admin order info

Defines the `admin-order-info` action, used by the Mostro admin or a solver to read the **real state of one order** of the node: what the node's database holds and what its Lightning node reports at that moment.

The public [order event](./order_event.md) only says `pending`, `in-progress`, `success` or `canceled`, and [`orders`](./orders.md) only answers for the caller's own orders. `admin-order-info` answers for any order of the node, in any status, with or without a dispute. It is read-only: Mostro writes nothing, publishes nothing and sends nothing to the parties of the order.

## Request

The admin or the solver sends an `order` message with the order `id` and no payload:

```json
[
  {
    "order": {
      "version": 2,
      "request_id": 123456,
      "id": "308e1272-d5f4-47e6-bd97-3504baea9c23",
      "action": "admin-order-info",
      "payload": null
    }
  },
  null,
  null
]
```

* `id` is required. A request without it is dropped without a reply.
* `payload` must be `null`. A request that carries a payload is dropped without a reply.
* `request_id` is optional; when present, Mostro echoes it in the response so the client can match it.

Most requests are a **first contact**: mine them at the `pow_first_contact` difficulty, not just `pow`, or the node drops them without any reply (see [Proof of work and the first-contact gate](./transport_migration.md#proof-of-work-and-the-first-contact-gate)). Being the admin or a solver does not make a key known:

* a solver key counts as known only while it is the `solver_pubkey` of an active dispute, i.e. when the solver sends from the key it took the dispute with. A solver sending from any other key always pays `pow_first_contact`;
* the admin key is in the same situation: it is known only while it is a party of an active trade or the solver of an active dispute.

## Response

Mostro answers with a direct message to the key that sent the request. The reply has the same `id` and `request_id`, and an `order_info` payload:

```json
{
  "order": {
    "version": 2,
    "request_id": 123456,
    "id": "308e1272-d5f4-47e6-bd97-3504baea9c23",
    "action": "admin-order-info",
    "payload": {
      "order_info": {
        "id": "308e1272-d5f4-47e6-bd97-3504baea9c23",
        "kind": "sell",
        "status": "settled-hold-invoice",
        "amount": 100000,
        "fee": 600,
        "routing_fee": 12,
        "fiat_code": "EUR",
        "fiat_amount": 50,
        "min_amount": null,
        "max_amount": null,
        "payment_method": "SEPA",
        "premium": 1,
        "range_parent_id": null,
        "created_at": 1700000000,
        "taken_at": 1700000100,
        "expires_at": 1700086400,
        "buyer_trade_pubkey": "<buyer trade pubkey>",
        "seller_trade_pubkey": "<seller trade pubkey>",
        "buyer_dispute": false,
        "seller_dispute": true,
        "buyer_cooperativecancel": false,
        "seller_cooperativecancel": false,
        "failed_payment": true,
        "payment_attempts": 2,
        "hold_settled_at": 1700000250,
        "hold_invoice": {
          "state": "settled",
          "held_at": 1700000200
        },
        "cashu_escrow": null,
        "payout": {
          "state": "failed",
          "failure_reason": "no-route",
          "resolved_at": 1700000300
        },
        "bonds": [
          {
            "role": "taker",
            "amount": 1000,
            "state": "pending-payout",
            "slash_reason": "lost-dispute",
            "kind": "bond",
            "root_order_id": null
          }
        ]
      }
    }
  }
}
```

Database values and Lightning values are reported side by side and never merged: when the status and the Lightning state disagree, both are shown. Seeing that is the point of the query.

### Order fields

These come from the database and are always answered.

* `id`, `kind` (`buy` or `sell`), `amount` (sats), `fee` (Mostro fee, sats), `routing_fee` (routing fee paid to reach the buyer, sats), `fiat_code`, `fiat_amount`, `payment_method`, `premium`: as in the order.
* `status`: the status stored in the database, in kebab-case. This is the real one, not the reduced status of the order event. Clients SHOULD show the raw text when they do not know the value.
* `min_amount`, `max_amount`: the fiat bounds of a range order; `null` for a fixed order.
* `range_parent_id`: the parent order id when the order is a slice of a range order; `null` otherwise.
* `created_at`, `expires_at`: Unix timestamps, sent as stored.
* `taken_at`: Unix timestamp of the take; `null` while nobody has taken the order (the node stores it as `0`).
* `buyer_trade_pubkey`, `seller_trade_pubkey`: the parties' **trade** pubkeys, when known. Never their identity pubkeys.
* `buyer_dispute`, `seller_dispute`: which party opened a dispute.
* `buyer_cooperativecancel`, `seller_cooperativecancel`: which party asked for a cooperative cancel.
* `failed_payment`: `true` if the latest payment to the buyer failed.
* `payment_attempts`: number of payment attempts to the buyer so far.
* `hold_settled_at`: Unix timestamp of the settlement of the seller's hold invoice, i.e. since when the node holds the sats owed to the buyer. `null` while the escrow is not settled, and on orders settled by a node that did not record it yet.

### Escrow and payout

* `hold_invoice`: the seller's hold invoice. `null` when the order has no hold invoice hash (none created yet, or a Cashu order).
  * `state`: its state at the Lightning node: `open` (not paid yet), `accepted` (paid, funds locked), `settled` (funds claimed), `canceled` (funds back to the seller), `not-found` or `unavailable` (see [below](#when-the-lightning-node-is-asked)).
  * `held_at`: Unix timestamp, from the database, when the seller paid it; `null` while unpaid (stored as `0`).
* `cashu_escrow`: the Cashu escrow of a Cashu order; `null` on a Lightning order. At most one of `hold_invoice` and `cashu_escrow` is present.
  * `mint_url`: the mint hosting the escrow.
  * `locked_at`: Unix timestamp when the escrow token was validated and locked; `null` until then.
* `payout`: the payment to the buyer. `null` when there is no payment in flight to ask about (see [below](#when-the-lightning-node-is-asked)).
  * `state`: `in-flight`, `succeeded`, `failed`, `not-found` or `unavailable`; `unknown` when the Lightning node itself reports the payment status as unknown.
  * `failure_reason`: why it failed, when the Lightning node reports a reason: `timeout`, `no-route`, `error`, `incorrect-payment-details`, `insufficient-balance` or `canceled`; `unknown` for a reason this node does not map. Only a `failed` payout carries one.
  * `resolved_at`: Unix timestamp when the payment reached its final state, when the Lightning node reports it.

### Bonds

`bonds` has one entry per reported bond row (see [Which bonds are reported](#which-bonds-are-reported)); it is empty when the order has none.

* `role`: `maker` or `taker`.
* `amount`: amount of this row, in sats.
* `state`:
  * `requested`: the bond hold invoice was created and is waiting to be paid.
  * `locked`: the bonded party paid; the bond is locked.
  * `released`: the bond went back to the bonded party.
  * `pending-settle`: the bond was slashed, but its hold invoice is not settled yet: Mostro keeps retrying. It moves on to `pending-payout`, or to `released` if the hold invoice expires first.
  * `pending-payout`: the bond was slashed and its payout to the counterparty is pending.
  * `slashed`: the bond was slashed and paid out.
  * `forfeited`: the bond was slashed and the counterparty never claimed the payout.
  * `failed`: the payout of a slashed bond failed after its retries. The recipient can still recover it: a new [`add-bond-invoice`](./add_bond_invoice.md) sent within `payout_claim_window_days` of the slash moves the row back to `pending-payout`. Past the claim window, the row stays `failed` and the operator has to pay the counterparty by hand.
* `slash_reason`: `lost-dispute` or `timeout`; `null` when the bond was not slashed, and always `null` on a `maker-refund` row (a refund is not a slash).
* `kind`: `bond` (the bond itself), `slice-slash` (a maker slash recorded against one slice of a range order) or `maker-refund` (the unslashed remainder returned to the maker of a range order).
* `root_order_id`: the root order id when the row belongs to the root of a range order and the requested order is one of its slices; `null` when the row belongs to the requested order.

### Unknown values

Every enum of the payload has an `unknown` fallback in [mostro-core](https://docs.rs/mostro-core/latest/mostro_core/order_info/index.html): a value added by a newer node reads as `unknown` in an older client instead of breaking the whole payload. Mostro also sends `unknown` itself when its Lightning node or its database holds a value it does not recognize: a payout status the Lightning node reports as unknown, a failure reason it does not map, or a stored bond `role`, `state` or `slashed_reason` it cannot parse (it logs a warning). `unknown` is not the same as `unavailable`, which means the node could not ask its Lightning node. Clients MUST also ignore payload fields they do not know.

## When the Lightning node is asked

Mostro asks its Lightning node by the hash it stored, not according to the order status: about the hold invoice when the order has a hold invoice hash, about the payout when a payment to the buyer is in flight. Each part has four outcomes:

| Outcome | In the reply |
| --- | --- |
| The order has no hash for that part | the part is `null` |
| The Lightning node answered | its state (`open`, `accepted`, `settled`, `canceled`; `in-flight`, `succeeded`, `failed`) |
| The Lightning node has no record of the hash | `not-found` |
| The Lightning node could not be asked (error, or no answer within 2 seconds) | `unavailable` |

The order fields are always answered: a Lightning node that is down or slow costs only its own part of the reply.

The marker of a payout in flight is cleared when the payout succeeds or fails, so after a failure `payout` is `null`, and `failed_payment` and `payment_attempts` tell what happened.

## Which bonds are reported

Bond rows are never deleted and every prospective taker of an order gets one, so the reply keeps only the rows that describe the trade as it stands:

* every `maker` row stored on the requested order: the maker bond, and on a range order its `maker-refund` (stored on the root) or a `slice-slash` (stored on the slice);
* the taker bond of a current party of the order;
* any row whose slash is still being worked out (`pending-settle`, `pending-payout` or `failed`), even the bond of a taker who is no longer a party: a taker slashed on a timeout is removed from the order and the order may be back in `pending`, but the slash is still owed.

The bonds of other takers who tried the order are left out.

Only the rows stored on the requested order are listed, plus one row from the root on a slice. On a range order this matters, because the rows are stored on different orders:

* a `slice-slash` row is stored on its slice. A query on the root does **not** list the slashes of its slices: ask about each slice to see them;
* the `maker-refund` row is stored on the root, so a query on the root lists it;
* a query on a slice lists that slice's own rows (its `slice-slash`, its taker bond) and also the maker bond of the root order, with `root_order_id` set.

## Errors

Mostro answers with [`cant-do`](./message_suggestions_for_actions.md#cant-do-reasons) instead of `admin-order-info`:

* `invalid_pubkey`: the sender is neither the Mostro admin nor a registered solver. This is checked before the order is looked up, so a stranger cannot learn which order ids exist.
* `not_found`: no order with that `id` on this node.

## Notes

* **Who may ask.** The Mostro admin key and any registered solver, with either permission level (see [Admin Add Solver](./admin_add_solver.md)): the action is read-only, so `read` is enough. Unlike `admin-settle` and `admin-cancel`, it is not tied to a dispute taken by the solver.
* **Privacy.** A solver can ask about any order of the node and gets the trade pubkeys of both parties and the amounts of the trade. The reply never carries a preimage (of the order or of a bond), the buyer's invoice, a bond payout invoice, a Cashu token, a payment hash or an identity pubkey: the payload has no field for any of them.
* **Retries.** The action is idempotent; a client may repeat it. Each reply is a snapshot taken when the request is processed.
* **Cashu mode.** A node in Cashu mode has no Lightning node. An order created in Cashu mode has no hold invoice or payout hash, so its reply carries `cashu_escrow` and no `hold_invoice` or `payout`. These parts follow the stored hashes, not the mode: an order that still holds a hold invoice or payout hash, for example one created before the node switched to Cashu mode, is answered with that part present and its state `unavailable`.

## Example

In a dispute, the buyer of a buy order says the trade is stuck and blames the seller. The solver sends `admin-order-info` for that order. The reply says `status: waiting-buyer-invoice` and `hold_invoice.state: accepted`, with a `held_at` an hour old: the seller paid the hold invoice an hour ago and the sats are locked, while the order is still waiting for the buyer's invoice. The solver asks the buyer for the invoice instead of chasing the seller.
