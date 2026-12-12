# Health event

Kind `38389` is reserved for the **health event**: a signed report, republished every
minute, of whether a Mostro instance is not just *running* but *working*: whether its
Lightning node is synced, whether buyers are being paid, whether it reaches its relays
and its database.

The [info event](./other_events.md#mostro-instance-status) (kind `38385`) answers "is
this instance alive and how is it configured". The health event answers "can this
instance do its job right now". An instance can keep publishing a perfectly normal info
event while every buyer payout fails, so the info event alone can't answer the second
question.

The same kind also carries the heartbeat of a **watcher**, a monitoring tool such as
mostro-watchdog, so that the watcher itself can be watched. See
[Watcher heartbeat](#watcher-heartbeat).

## Why a Nostr event

The reasoning is the same as for [Announcement events](./announcement_event.md#why-a-nostr-event).
The event is signed with the instance's key, so a relay can withhold it or serve a stale
copy but can't forge one. Nobody has to expose an HTTP endpoint, open an account or run
central monitoring: any instance can be watched by anyone who can read a relay, the same
way order and info events are already consumed. Because the event is addressable, relays
keep only the latest one per instance.

## The event

An [addressable event](https://github.com/nostr-protocol/nips/blob/master/01.md#kinds)
published by the Mostro daemon with its own key:

```json
[
  "EVENT",
  "RAND",
  {
    "id": "<Event id>",
    "pubkey": "<Mostro's pubkey>",
    "created_at": 1792000000,
    "kind": 38389,
    "tags": [
      ["d", "<Mostro's pubkey>"],
      ["y", "mostro", "[Mostro instance name]"],
      ["z", "health"],
      ["status", "down"],
      ["check", "lnd_sync", "fail", "1791952200"],
      ["check", "payouts", "fail", "1791959400"],
      ["check", "relays", "ok", "1791900000"],
      ["check", "database", "ok", "1791900000"],
      ["escrow_mode", "lightning"],
      ["lnd_block_height", "971349"],
      ["lnd_synced_to_chain", "false"],
      ["lnd_network", "mainnet"],
      ["maintenance_mode", "true"],
      ["mostro_version", "0.19.3"],
      ["interval", "60"],
      ["seq", "1532"],
      ["p", "<Watchdog's pubkey>"],
      ["expiration", "1792000180"]
    ],
    "content": "<NIP-44 v2 payload encrypted to the `p` pubkey>",
    "sig": "<Mostro's signature>"
  }
]
```

### Tags

Every value is a string, as in all Nostr tags. "Integer" below means a base-10 integer
with no sign, no leading zeros and no fraction, for example `"971349"`. "Unix seconds" is
an integer number of seconds since 1970-01-01T00:00:00Z.

| Tag | Required | Value |
|---|---|---|
| `d` | yes | the publisher's own pubkey, lowercase hex, equal to the event's `pubkey`. Same convention as the info event: one health event per instance |
| `y` | yes | `["y", "mostro"]`, optionally with the instance name as a third element, exactly as in the info event |
| `z` | yes | `health` |
| `status` | yes | the daemon's self-assessed overall state: `ok`, `degraded` or `down`. See [Deriving `status`](#deriving-status) |
| `check` | yes, one per check | `["check", <name>, <state>, <since>]`. See [Checks](#checks) |
| `escrow_mode` | yes | `lightning` or `cashu`, same values as in the info event |
| `lnd_block_height` | see below | integer, the block height LND reports in `GetInfo` |
| `lnd_synced_to_chain` | see below | `true` or `false`, as LND reports it in `GetInfo` |
| `lnd_network` | see below | the Bitcoin network LND reports in `GetInfo` (the `network` of its `chains` entry): `mainnet`, `testnet`, `testnet4`, `signet`, `regtest` or `simnet` |
| `maintenance_mode` | yes | `true` or `false`, same meaning as in the [info event](./other_events.md#maintenance-mode-tag) |
| `mostro_version` | yes | the daemon version, same value as in the info event |
| `interval` | yes | integer seconds between publications, between `30` and `3600` inclusive. Default `60` |
| `seq` | yes | integer between `1` and `9007199254740991` (2<sup>53</sup> − 1). See [`seq`](#seq) |
| `p` | no | lowercase hex pubkey the encrypted `content` is addressed to. Present if and only if `content` is not empty. At most one `p` tag |
| `expiration` | yes | [NIP-40](https://github.com/nostr-protocol/nips/blob/master/40.md) unix seconds, **exactly** `created_at + 3 × interval` |

Every tag in this table appears **at most once**, except `check`, which appears once per
check name and never twice with the same name. A tag marked "yes" appears exactly once. A
reader rejects an event that repeats any other tag or repeats a check name: Nostr allows
repeated tags, and parsers that read the first or the last occurrence would otherwise
disagree on its freshness, order or state.

`lnd_block_height`, `lnd_synced_to_chain` and `lnd_network` are present when `escrow_mode` is
`lightning` and the last `GetInfo` call succeeded. They are omitted when `escrow_mode` is
`cashu` (there is no LND node) or when LND could not be reached. In that second case the
`lnd_sync` check is `unknown`. A Lightning instance that omits them is therefore saying
"I can't reach my node", not "I have none".

The block height is public on purpose: it is what an outside observer needs to
[cross-check](#what-a-reader-owes) the instance against a public block explorer or
against other instances, and it reveals nothing that the chain doesn't.

### Checks

Each `check` tag reports one aspect of the instance:

- `<name>` is one of the names below.
- `<state>` is one of `ok`, `warn`, `fail`, `unknown`.
- `<since>` is the unix seconds at which the check entered its current state. It lets a
  reader tell "failing for three minutes" from "failing for 21 hours" without keeping
  any history. A publisher that doesn't know when the state began, for example right
  after a restart, uses the moment it first observed it. `<since>` is never later than
  the event's `created_at`.

`unknown` means the publisher could not evaluate the check. It never means "probably
fine".

Each check appears at most once per event. Which checks a publisher emits depends on
`escrow_mode`:

| Check | `lightning` | `cashu` |
|---|---|---|
| `lnd_sync` | yes | no |
| `payouts` | yes | no |
| `cashu_mint` | no | yes |
| `relays` | yes | yes |
| `database` | yes | yes |

This list is closed for this version of the event: a publisher MUST NOT emit other
names. A reader MUST ignore names it doesn't know, so that later versions can add
checks without breaking anyone, and MUST treat a state value it doesn't know as
`unknown`.

The thresholds in the rules below are defaults. A daemon MAY let its operator change
them. What each state means does not change.

#### `lnd_sync`

From LND's `GetInfo`:

| State | When |
|---|---|
| `ok` | `synced_to_chain` is `true`, or has been `false` for less than 60 seconds without interruption |
| `warn` | `synced_to_chain` has been `false` for 60 seconds or more, and less than 600, without interruption |
| `fail` | `synced_to_chain` has been `false` for 600 seconds or more without interruption |
| `unknown` | the `GetInfo` call failed or timed out |

LND reports `synced_to_chain = false` for a few seconds whenever a new block arrives, so
a short `false` is normal and stays `ok`: it says nothing about the node, and a reader
that showed it would warn at every block. The 60-second threshold is when mostrod stops
sending payouts and waits for LND, so `warn` means payouts are being held back. For that
60-second threshold only, time in which the `GetInfo` call failed counts as time `false`,
since payouts wait just the same: a node that answers `false` after an outage warns once
the outage and the `false` answers together reach 60 seconds. The 600-second threshold
runs in wall time from the first `false` answer of the run, which is also
[`lnd.unsynced_since`](#encrypted-content). Only a `true` answer ends the run: an outage
after that first `false` neither pauses nor resets it (the check is `unknown` while the
calls fail, and `fail` if the next answer is still `false` once 600 seconds have passed),
and an outage before it is not part of it. A publisher that cannot tell how long
`synced_to_chain` has been `false` (when it has just started, for example) MUST report
`warn` at once, as if 60 seconds had passed, since an unknown duration is never read as a
short one; the first `false` it saw starts the run, so it reports `fail` 600 seconds
later. The 600-second threshold is the same one that turns on
[automatic maintenance](#relation-to-maintenance-mode) in mostrod.

#### `payouts`

About **buyer payouts**: the Lightning payments the daemon makes to the buyer's invoice
or Lightning address after the seller releases, including retries. Dev-fee payments and
bond payouts are not buyer payouts and are not counted here.

A **payout attempt** is one payment to the buyer that reached a final state in LND,
succeeded or failed. A payout the daemon deferred without sending it, for example
because LND was not synced, is not an attempt.

A **settled unpaid order** is an order in status `settled-hold-invoice` (the seller's
hold invoice was settled, the buyer has not been paid yet) that the daemon is still
trying to pay. Orders for which the daemon has used up its payment attempts and asked
the buyer for a new invoice are counted separately (`awaiting_buyer_invoice_orders`
[below](#encrypted-content)) and are not settled unpaid orders: they are waiting on the
buyer, not on the daemon.

A settled unpaid order is **waiting on the payee** when the daemon has done its part and
the payment is stuck on the buyer's side:

1. **in flight past the daemon's node:** its payout has an HTLC that left the daemon's
   node and is not resolved yet (LND reports the payment, and at least one of its HTLC
   attempts, in flight). The HTLC is held downstream, usually by the buyer's LSP while it
   tries to reach a mobile wallet that is offline. Where it is held does not matter: once
   an HTLC has left its node the daemon can neither retry nor cancel it. It stays in
   flight until it resolves, and its CLTV expiry is not a deadline for that; or
2. **failed at the payee's end:** its most recent payout attempt failed at the payee's
   node (the final hop of the route) or at the hop just before it (the payee's LSP or
   channel peer), with a failure code that says that node could not or would not take
   the payment: the payee does not accept the payment (`incorrect_or_unknown_payment_details`),
   or the hop before it could not forward over the payee's channel
   (`temporary_channel_failure`, `unknown_next_peer`, `channel_disabled`). The failure
   source must be known (not an unreadable failure) and must not be the daemon's own
   node, so a direct channel to the payee never makes the daemon's node "the hop before
   the payee". Codes that can come from how the daemon built or paid the route
   (`mpp_timeout`, `expiry_too_soon`, `incorrect_cltv_expiry`, `fee_insufficient`,
   `amount_below_minimum`, and any other) count against the instance wherever they come
   from. `incorrect_or_unknown_payment_details` also covers an amount or a final CLTV
   the payee rejects; it is the payee's only when the daemon paid the amount the invoice
   asks for (for an invoice without an amount, the amount the buyer is owed) with at
   least the invoice's final CLTV delta. Paying the invoice as written,
   as LND does with the payment request, meets that; or
3. **unreachable beyond its LSP:** its most recent payout attempt failed because no
   route was found before any HTLC was sent, the invoice carries a route hint of exactly
   one hop, and the daemon's node finds a route to that hop's node under the payout's own
   constraints: for the payout amount plus the hinted hop's fee (base and proportional),
   with a routing fee limit of the payout's own less that hinted fee, and with the
   invoice's final CLTV delta, within the payout's timelock limit less the hinted hop's
   CLTV delta. A hint whose fee exceeds the payout's fee limit, or whose CLTV delta
   leaves no more than the final CLTV delta under the timelock limit, could not have
   carried the payout and is not probed. That node is the payee's LSP and its hinted
   channel reaches the payee, so the node can
   reach the LSP and the gap is on the payee's last channel. A route hint of several
   hops shows nothing about where the gap is and is not probed; or
4. **held back for the payee:** the daemon has not sent its payout because the payouts
   already in flight to the same payee reach the daemon's limit per destination, and
   those are waiting on the payee by 1.

Each failed payout attempt is classified once, when it reaches its final state, and
keeps that classification: an attempt that meets 2 or 3 is a **payee-side failure**, and
a later attempt for the same order does not change it. The order itself is judged by its
most recent attempt at the time the event is built. Anything else counts against the
instance: an unreadable failure, one at the daemon's node or at a hop in the middle of
the route, one with a code from the list above, insufficient balance, no route with no
reachable single-hop route hint, or an attempt whose failure source the daemon does not
know. A case the daemon can't classify is never read as the payee's. A publisher that
does not keep the classification across restarts treats every attempt and order it
knows nothing about as counting against the instance, which can only make the check
stricter.

| State | When |
|---|---|
| `fail` | (a) there is at least one settled unpaid order, not waiting on the payee, older than 7200 seconds, and no payout attempt succeeded in the last 7200 seconds; **or** (b) leaving out payee-side failures, at least 3 payout attempts reached a final state in the last 3600 seconds and more than half of them failed |
| `warn` | not `fail`, and there is at least one settled unpaid order, not waiting on the payee, older than 1800 seconds |
| `ok` | neither of the above, including when there were no payouts at all |
| `unknown` | the publisher could not evaluate the rules, for example because the database query failed |

The age of a settled unpaid order is measured from the moment its hold invoice was
settled. The `warn` threshold is half an hour because a buyer whose wallet is offline or
unreachable keeps the daemon retrying for a while with nothing wrong on its side; a
shorter one would report every such buyer as the instance being degraded.

Orders waiting on the payee and payee-side failures are left out because the `status`
is public: a buyer whose wallet can't receive, by accident or on purpose, must not be
able to make an instance look unable to pay. A buyer can take a small order and keep
their wallet offline at no cost, since the daemon keeps retrying until they are back.
The operator still sees every such order in the encrypted content
(`waiting_on_payee_orders`, `payee_side_failed_1h`).

#### `cashu_mint`

Cashu instances only. The daemon can't escrow anything when the mint is down, even though
its relays and database are fine. The mints probed are the union of the daemon's mint
allowlist and the distinct mints that currently hold escrow for an order (orders past
the escrow step), so a mint removed from the allowlist while it still holds escrow keeps
being probed. The mints of pending orders are never probed: anyone can publish a pending
order naming any mint, and an unreachable one there must not make the instance look
down. A mint is reachable when it answers
its NUT-06 info endpoint (`GET /v1/info`) with a success status within 10 seconds.

| State | When |
|---|---|
| `ok` | every probed mint is reachable, or there is no mint to probe (an empty allowlist and no escrow held at any mint) |
| `warn` | at least one probed mint is reachable and at least one is not |
| `fail` | at least one mint was probed and none of them is reachable |
| `unknown` | the daemon could not determine which mints to probe |

#### `relays`

Over the relays the daemon is configured to publish to. A daemon with no configured relay
can't publish at all, so a published event always has at least one: `relays.configured`
is never `0`.

| State | When |
|---|---|
| `ok` | every configured relay is connected; or at least one is, and the current spell with some of them disconnected began less than 300 seconds ago |
| `warn` | at least one is connected, and the current spell with some of them disconnected began 300 seconds ago or more |
| `fail` | none is connected |

A spell with some relay disconnected begins when a configured relay is not connected and
ends only when every one is connected again; losing all of them in between does not end
it. Relays drop and reconnect on their own, and the event keeps going out through the
others meanwhile, so a short spell is not a warning. A publisher that cannot tell when the
current spell began MUST treat it as 300 seconds old or more.

While no relay is connected nothing can be published, so a `fail` normally never reaches
readers: they see the event go stale and report the instance as unknown, which is the
right signal. When a relay is back, the check reflects the current connections again,
and the outage is reported through `relays.last_outage_started_at` and
`relays.last_outage_ended_at` in the [encrypted content](#encrypted-content), which the
daemon persists so that it survives a restart during the outage.

#### `database`

| State | When |
|---|---|
| `ok` | a trivial query (such as `SELECT 1`) succeeded within 5 seconds |
| `fail` | it failed or took longer |

### Deriving `status`

`status` is a function of the checks and of `maintenance_mode`, applied in this order:

1. `down` if any of these holds: `lnd_sync` is `fail` or `unknown`; `cashu_mint` is
   `fail`; `database` is `fail`; `relays` is `fail`. The instance cannot do its basic job: escrow and pay
   out, or even talk to its users.
2. Otherwise `degraded` if any check is `warn`, `fail` or `unknown`, or
   `maintenance_mode` is `true`. The instance works, but something needs attention or it
   is deliberately not taking new trades.
3. Otherwise `ok`.

A reader can recompute `status` from the tags, so it never needs to trust it more than
the checks it summarises. Recomputing can only make the result worse, never better: when
the event carries a check name the reader doesn't know, a later version may have added a
check that drove `status` down, so the reader keeps the worse of the published `status`
and its own result (`down` is worse than `degraded`, which is worse than `ok`).

### `seq`

`seq` increases strictly on every publication by a given key, across restarts, and never
goes down. It can be a persisted counter, or a timestamp in milliseconds, as long as it
increases strictly. A reader uses it to discard an older revision a relay may still
serve. See [What a reader owes](#what-a-reader-owes).

### Encrypted content

When the operator configures a recipient, usually their own watchdog, `content` is a
[NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md) version 2 payload,
encrypted with the conversation key of the Mostro private key and the `p` pubkey. When no
recipient is configured, `content` is the empty string `""` and there is no `p` tag.

There is exactly one recipient. NIP-44 is one-to-one, and one event per recipient would
break "one addressable event per instance". An operator who runs several watchdogs gives
them the same *decryption* key (the private key of the `p` pubkey), or has one forward
to the others. Each watchdog still signs its own [heartbeat](#watcher-heartbeat) with a
distinct key of its own: heartbeats from a shared key would share one addressable
coordinate, a live watchdog's heartbeat would replace a dead one's, and neither could keep
`seq` and `created_at` monotonic for the key.

The plaintext is a JSON object, UTF-8, no larger than 32 KiB:

```json
{
  "v": 1,
  "generated_at": 1792000000,
  "lnd": {
    "reachable": true,
    "synced_to_chain": false,
    "unsynced_since": 1791951600,
    "block_height": 971349,
    "best_header_timestamp": 1791951597,
    "peers": 19,
    "channels_active": 8,
    "channels_inactive": 1,
    "channels_pending": 0,
    "outbound_liquidity_sats": 52341870,
    "inbound_liquidity_sats": 13874104,
    "pending_htlcs": 37,
    "nearest_htlc_expiry_blocks": 291
  },
  "payouts": {
    "window_secs": 3600,
    "payouts_succeeded_1h": 0,
    "payouts_failed_1h": 37,
    "failure_reasons_1h": {
      "incorrect_payment_details": 31,
      "no_route": 6
    },
    "last_payout_success_at": 1791950000,
    "settled_unpaid_orders": 4,
    "oldest_settled_unpaid_order_age_secs": 61200,
    "awaiting_buyer_invoice_orders": 2,
    "waiting_on_payee_orders": 1,
    "payee_side_failed_1h": 31
  },
  "dev_fee": {
    "pending": 12,
    "failed_1h": 410
  },
  "relays": {
    "configured": 4,
    "connected": 4,
    "last_outage_started_at": null,
    "last_outage_ended_at": null
  },
  "maintenance": {
    "enabled": true,
    "reason": "lnd_unsynced"
  }
}
```

The values in both examples are illustrative.

Every top-level field below is required in a version-1 payload. A nested field
(`lnd.*`, `payouts.*`, `dev_fee.*`, `relays.*`, `maintenance.*`) is required when its
parent object is present and not `null`; when the parent is `null`, it has no fields. A
value that is unknown is `null`, never omitted and never `0`: `0` is a measurement,
`null` is "I don't know". The exception is a field the table marks as *added later*: a
publisher written before it does not send it, and a reader treats a missing one as
`null`.

| Field | Type | Meaning |
|---|---|---|
| `v` | integer | schema version, `1` |
| `generated_at` | unix seconds | when the values were collected. Equal to or slightly earlier than the event's `created_at` |
| `lnd` | object or `null` | an object when `escrow_mode` is `lightning`, `null` when it is `cashu`. A Lightning instance that can't reach its node still sends the object, with `reachable` = `false` |
| `lnd.reachable` | boolean | `false` when the last `GetInfo` call failed. Every other `lnd` field is then `null` |
| `lnd.synced_to_chain` | boolean or `null` | from `GetInfo` |
| `lnd.unsynced_since` | unix seconds or `null` | when the current uninterrupted run of `synced_to_chain = false` began; `null` while synced |
| `lnd.block_height` | integer or `null` | from `GetInfo` |
| `lnd.best_header_timestamp` | unix seconds or `null` | from `GetInfo` |
| `lnd.peers` | integer or `null` | number of connected Lightning peers |
| `lnd.channels_active` | integer or `null` | from `GetInfo` |
| `lnd.channels_inactive` | integer or `null` | from `GetInfo` |
| `lnd.channels_pending` | integer or `null` | from `GetInfo` |
| `lnd.outbound_liquidity_sats` | integer or `null` | sum of `local_balance` over **active** channels, in sats |
| `lnd.inbound_liquidity_sats` | integer or `null` | sum of `remote_balance` over **active** channels, in sats |
| `lnd.pending_htlcs` | integer or `null` | number of pending HTLCs over all channels |
| `lnd.nearest_htlc_expiry_blocks` | integer or `null` | minimum of `expiration_height − block_height` over all pending HTLCs, in blocks. `null` when there are no pending HTLCs. Zero or negative when an HTLC has already reached its expiry |
| `payouts` | object or `null` | an object when `escrow_mode` is `lightning`, `null` when it is `cashu`. When the daemon can't compute its payout metrics (the `payouts` check is `unknown`), the object is still sent and each metric it couldn't compute is `null` |
| `payouts.window_secs` | integer | the window of the `_1h` fields: always `3600` in version 1 |
| `payouts.payouts_succeeded_1h` | integer or `null` | payout attempts that succeeded in the last `window_secs` |
| `payouts.payouts_failed_1h` | integer or `null` | payout attempts that failed in the last `window_secs` |
| `payouts.failure_reasons_1h` | object or `null` | failed attempts in the window by reason: key = reason, value = count. Keys with a zero count MAY be omitted, so `{}` means no failures |
| `payouts.last_payout_success_at` | unix seconds or `null` | the last successful payout attempt, persisted across restarts. `null` if there was never one |
| `payouts.settled_unpaid_orders` | integer or `null` | settled unpaid orders, as defined [for the `payouts` check](#payouts) |
| `payouts.oldest_settled_unpaid_order_age_secs` | integer or `null` | age of the oldest settled unpaid order, in seconds. `null` when there are none |
| `payouts.awaiting_buyer_invoice_orders` | integer or `null` | orders in `settled-hold-invoice` for which the daemon used up its attempts and asked the buyer for a new invoice |
| `payouts.waiting_on_payee_orders` | integer or `null` | *added later.* Settled unpaid orders older than the lowest age threshold of the `payouts` check (1800 seconds with the default thresholds, the `warn` one) that are waiting on the payee, as defined [for the `payouts` check](#payouts); younger orders can't affect the check, so they are not looked up. They are counted in `settled_unpaid_orders` too. `null` when the publisher could not classify every such order |
| `payouts.payee_side_failed_1h` | integer or `null` | *added later.* Payee-side failures among `payouts_failed_1h` |
| `dev_fee` | object or `null` | `null` when the instance pays no dev fee |
| `dev_fee.pending` | integer or `null` | completed orders whose dev fee is not paid yet |
| `dev_fee.failed_1h` | integer or `null` | dev-fee payment attempts that failed in the last 3600 seconds |
| `relays` | object | always present, never `null` |
| `relays.configured` | integer | relays the daemon is configured to publish to |
| `relays.connected` | integer | of those, how many are connected |
| `relays.last_outage_started_at` | unix seconds or `null` | when the daemon last lost its last connected relay, persisted across restarts. `null` if that never happened |
| `relays.last_outage_ended_at` | unix seconds or `null` | when a relay was connected again after that outage. `null` if there was no outage, or while it is still going on (which a published event can't show) |
| `maintenance` | object | always present, never `null` |
| `maintenance.enabled` | boolean | same value as the `maintenance_mode` tag |
| `maintenance.reason` | string or `null` | why maintenance is on. `null` when it is off or no reason was given. `lnd_unsynced` is reserved for maintenance the daemon turned on by itself because LND was not synced; any other value was set by the operator |

Failure reason keys are LND's `PaymentFailureReason` values, lowercase, without the
`FAILURE_REASON_` prefix: `timeout`, `no_route`, `error`, `incorrect_payment_details`,
`insufficient_balance`, `canceled`. A failure the daemon cannot map to one of them is
counted under `other`. A reader MUST accept a `failure_reasons_1h` key it doesn't
recognize, from a newer LND or daemon: it counts it as `other` or ignores it, and never
rejects the payload because of it.

A reader:

- MUST ignore fields it doesn't know.
- MUST ignore the whole payload, and use only the public tags, when `v` is not a
  version it knows, the payload doesn't decrypt or the JSON doesn't parse.
- MUST NOT trust the payload over the public tags when they disagree. They are produced
  together, so a disagreement is a bug to report, not a fact to act on.

### Relation to maintenance mode

The `maintenance_mode` tag has the same meaning as in the info event. A daemon may turn
maintenance on by itself, with reason `lnd_unsynced`, when its `lnd_sync` check reaches
`fail`. It turns it off again only if the reason is still `lnd_unsynced`, so that it
never lifts maintenance an operator set. The tag and `maintenance.reason` let a reader
tell the two apart.

## Publishing

- The daemon publishes the event every `interval` seconds, to the same relays as its
  info event. `interval` defaults to `60`.
- It MAY also republish immediately when `status`, the state of any check or
  `maintenance_mode` changes, but not more often than once every 10 seconds. Every
  publication, scheduled or immediate, gets a new `seq` and a new `expiration`.
- `created_at` is the publisher's clock at publication time, but never lower than the
  `created_at` of its previous publication plus one. The publisher persists the last
  `created_at` it used, alongside `seq`. Relays keep the latest revision of an
  addressable event by `created_at` (NIP-01), not by `seq`, so a clock that steps back
  (an NTP correction, a restored VM, a reboot with a wrong clock) would otherwise make
  relays keep serving the previous revision.
- Whenever that rule overrides the clock (the clock is behind the previous `created_at`),
  the publisher logs an error, because its clock moved backwards and the operator has to
  look at it. It still publishes. What readers see depends on which clock was wrong:
  - If the publisher's clock had been running ahead and stepped back to the right time,
    the previous `created_at` was already in readers' future. Readers ignore the new
    events while they are more than 300 seconds ahead (rule 3 of
    [What a reader owes](#what-a-reader-owes)).
  - If the publisher's clock stepped back behind the right time, `created_at` starts
    close to the real time, but then advances by only one second per publication while
    real time advances by `interval`. Readers soon find the event older than
    `3 × interval` and treat it as stale (rule 4).

  Either way the instance shows as unknown until the publisher's clock is correct again,
  which is the right signal for a host whose clock can't be trusted. Catching up with its
  last `created_at` is not enough on its own: a clock that is still behind real time by
  more than `3 × interval` keeps producing events that readers find stale, so the
  operator has to fix the clock (for example with NTP).

Because `expiration` is exactly three intervals ahead, a daemon that stops publishing
stops being shown as healthy within three intervals, even by a reader that does no
freshness check of its own. Relays that honour NIP-40 drop the event at that point.

## What a reader owes

A missing health event must never look like a healthy instance. Clients, status pages
and watchdogs:

1. **Verify before reading.** Check the signature (NIP-01), that `pubkey` is the instance
   you meant to watch, that `kind` is `38389`, that `z` is `health`, that `d` equals
   `pubkey`, and that every required tag is present and well-formed as described in
   [Tags](#tags). In particular, `interval` must be within `30`–`3600` and `expiration`
   must equal `created_at + 3 × interval`. Ignore anything else.
2. **Take the newest valid revision.** Query every relay you use. Among the events that
   pass these rules, keep the one with the highest `seq`. Ignore an event whose `seq` is
   not greater than the highest `seq` already accepted from that pubkey. A reader that
   runs continuously, such as a watcher, MUST persist, per pubkey, the highest accepted
   `seq` together with the `id` of the event that carried it, and restore both before
   processing events after a restart. After a restart it accepts an event with that same
   `seq` only if its `id` matches the persisted one (the revision it had already
   accepted, which restores the current state at once), and rejects any lower `seq`, so
   that an older event that has not expired yet is not accepted again. A stateless reader, such as a
   status page loaded in a browser, can't keep it; rule 4 then limits a replay to an
   event at most `3 × interval` seconds old.
3. **Tolerate clock skew, but not much.** Ignore an event whose `created_at` is more than
   300 seconds in the future.
4. **Treat absence and staleness as unknown, never as `ok`.** The instance's state is
   **unknown** when:
   - no valid health event was found;
   - the current time is at or past its `expiration`;
   - its `created_at` is more than `3 × interval` seconds in the past.
5. **Don't take `status = ok` as proof.** The daemon can only report what its own node
   tells it, and a node on a stale chain doesn't necessarily know it is stale. Watchers
   SHOULD compare `lnd_block_height` with an independent reference: one or more public
   block explorers, or the median `lnd_block_height` of other instances' fresh health
   events. A lag of 3 blocks or more that lasts is a failure whatever `status` says.
   Heights are only comparable within one chain: use an explorer for the instance's
   `lnd_network`, and take the median only over instances with the same `lnd_network`.
   The median MUST only include instances the reader trusts, such as a list its operator
   configured, never every instance it discovered: anyone can publish validly signed
   health events with made-up heights and steer a median of strangers. Explorers queried
   directly are the preferred reference.
   When there is no independent reference for that network (for example `regtest`),
   skip the cross-check rather than compare against another chain.
6. **Show the age.** Display when the last valid event was seen, not just its state.

A reader that discovers instances, for example a status page listing every Mostro
instance, filters on the `z` tag (`{"kinds": [38389], "#z": ["health"]}`) so that
watcher heartbeats are not taken for instances.

## Watcher heartbeat

A monitoring tool publishes its own event of kind `38389`, with its own key, so that its
liveness can be checked the same way. Two watchers on different machines can then watch
each other, and the watcher can use its own heartbeat as a relay round-trip probe: if it
can't read back the event it just published, the relay is the problem, not the instance
it watches.

```json
[
  "EVENT",
  "RAND",
  {
    "id": "<Event id>",
    "pubkey": "<Watcher's pubkey>",
    "created_at": 1792000000,
    "kind": 38389,
    "tags": [
      ["d", "<Watcher's pubkey>"],
      ["y", "mostro-watchdog"],
      ["z", "watcher"],
      ["watching", "<Mostro's pubkey>"],
      ["interval", "60"],
      ["seq", "88213"],
      ["expiration", "1792000180"]
    ],
    "content": "",
    "sig": "<Watcher's signature>"
  }
]
```

| Tag | Required | Value |
|---|---|---|
| `d` | yes | the watcher's own pubkey, equal to the event's `pubkey` |
| `y` | yes | the name of the monitoring software, for example `mostro-watchdog` |
| `z` | yes | `watcher` |
| `watching` | no | lowercase hex pubkey of a Mostro instance this watcher monitors, one tag per instance. Optional, because it publicly links the watcher to the instances |
| `interval`, `seq`, `expiration` | yes | same rules as for the instance's health event |

A watcher sets `created_at` with the same rule as the daemon (see [Publishing](#publishing)):
never lower than its previous heartbeat's `created_at` plus one, persisted with `seq`, so
that relays keep its newest heartbeat after a clock step.

`content` is the empty string. A watcher heartbeat carries no `status` and no `check`
tags: it only says "this watcher is alive". Readers validate it against the table above,
not against the instance's [Tags](#tags) table: rule 1 of
[What a reader owes](#what-a-reader-owes) applies with `z` = `watcher` and with the
required tags of this table, so the instance-only tags (`status`, `check`,
`escrow_mode`, `maintenance_mode`, `mostro_version`) are neither required nor expected.
The uniqueness rule of [Tags](#tags) applies here too: `d`, `y`, `z`, `interval`, `seq`
and `expiration` appear exactly once, `watching` once per instance and never twice with
the same pubkey, and a reader rejects a heartbeat that repeats any of them.
Rules 2 to 4 (`seq`, clock skew and freshness) apply unchanged.

## Privacy

- The public tags say whether an instance is working, and nothing more: a coarse state
  per check, the block height and the maintenance flag. That is what a user or a status
  page needs.
- Liquidity, channel counts, failure rates and the number of stuck orders are
  operational detail. In the clear they would leak business information, volume and
  liquidity over time, and would tell an attacker exactly when an instance is weakest.
  They travel encrypted to the operator's own monitoring key.
- The `p` tag and the optional `watching` tag publicly link an instance to its
  watchdog's key. An operator who doesn't want that link can leave `content` empty and
  the `watching` tags out, and monitor from the public tags alone.
- An operator who wants more transparency can publish the numbers elsewhere. The
  protocol's default is coarse in public, detailed in private.

## Compatibility

The kind is new: existing clients, indexers and relays are unaffected, and the info
event does not change. Implementations that predate this page simply publish no health
event, which readers treat as **unknown**, never as `ok`.
