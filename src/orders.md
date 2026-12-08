# Request order details

Clients can request detailed information for existing orders by sending a NIP-44 direct message (kind `14`) with the action `orders`. This is useful for refreshing stale UI state or restoring a session from the mnemonic seed on a new device.

## Request message

The client sends a message where the payload object includes an `ids` array of order IDs. Provide at least one ID and no more than the instance’s [per-request limit](#per-request-limit).

```json
[
  {
    "order": {
      "version": 2,
      "request_id": 8721,
      "action": "orders",
      "payload":  {
        "ids": [
          "c7dba9db-f13f-4c3f-a77f-3b82e43c2b1a",
          "751bc178-801a-4cc4-983c-68682e6fb6af"
        ]
      }
    }
  },
  null,
  null
]
```

Field:
- `ids`: Array of order ids exactly as published in the order event `d` tag.

The client only can request their own orders; mostrod will not provide information about any ID if it does not belong to the requesting party.

## Mostro response

Mostro replies with the same action and includes a structured payload describing each order that could be resolved, here is how the message look like:

```json
[
  {
    "order": {
      "version": 2,
      "request_id": 8721,
      "action": "orders",
      "payload": {
        "orders": [
          {
            "id": "c7dba9db-f13f-4c3f-a77f-3b82e43c2b1a",
            "kind": "sell",
            "status": "active",
            "amount": 3307,
            "fiat_code": "ARS",
            "min_amount": 1000,
            "max_amount": 5000,
            "fiat_amount": 5000,
            "payment_method": "Mercado Pago,Lemon",
            "premium": 2,
            "buyer_trade_pubkey": "<trade pubkey>",
            "seller_trade_pubkey": "<trade pubkey>",
            "created_at": 1758889527,
            "expires_at": 1758975927
          },
          {
            "id": "751bc178-801a-4cc4-983c-68682e6fb6af",
            "kind": "sell",
            "status": "fiat-sent",
            "amount": 1201,
            "fiat_code": "ARS",
            "min_amount": null,
            "max_amount": null,
            "fiat_amount": 2000,
            "payment_method": "MODO",
            "premium": 0,
            "buyer_trade_pubkey": "<trade pubkey>",
            "seller_trade_pubkey": "<trade pubkey>",
            "created_at": 1759168820,
            "expires_at": 1759255220
          }
        ]
      }
    }
  },
  null,
  null
]
```

Orders that are missing or do not belong to the requesting user are omitted from a successful response. If no requested order can be returned, Mostrod replies with `cant-do` / `not_found`.

## Per-request limit

The instance advertises `max_orders_per_response` in its [info event (kind 38385)](./other_events.md). Despite its name, current Mostrod uses it as a limit on the number of entries in the request's `ids` array. The default daemon configuration is 10; use the value advertised by the instance rather than assuming the default.

An oversized request is rejected in full with `cant-do` / `too_many_requests`. It does not return the first allowed entries. Split a longer list into requests no larger than the advertised limit, as described in [Fetching the restored orders](./restore_session.md#fetching-the-restored-orders).
