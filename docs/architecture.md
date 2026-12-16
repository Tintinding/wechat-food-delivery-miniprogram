# Architecture

This document summarizes the domain model, order lifecycle, pricing rules, and cloud interfaces. It is a developer-oriented overview; the source files remain the final reference.

## 1. High-level design

- **Two native WeChat Mini Programs** share no runtime code directly. Shared JS lives in `packages/shared/` and is copied into each app's `lib/shared/` by `npm run sync`.
- **One domain core** (`packages/shared/`) owns all business rules as pure, dependency-free functions: money, pricing, cart, order state machine, display helpers, delivery status mapping, and seed data. Both Mini Programs and all cloud functions call the same functions.
- **Cloud functions are self-contained packages.** `npm run sync:cloud` copies `packages/shared` and `packages/cloud` into each function's `lib/` directory so each function can be uploaded and deployed on its own.
- **Money is always integer cents.** `packages/shared/money.js` handles parsing and rounding; display helpers format yuan.

## 2. Directory map

| Path | Responsibility |
| --- | --- |
| `customer/` | Customer Mini Program: menu, cart, checkout, addresses, orders, profile |
| `merchant/` | Merchant Mini Program: order desk, order detail, order management / after-sale, dishes, store settings, profile |
| `packages/shared/` | Domain core (see below) |
| `packages/cloud/` | Service layer (`services.js`), cloud DB adapter (`cloud-db.js`), Dada request signing and callback verification (`dada-sign.js`) |
| `cloudfunctions/` | Five cloud functions (`order`, `pay`, `merchant`, `delivery`, `timer`) |
| `scripts/` | `sync-shared.js`, `sync-cloud.js`, `gen-dishes.js`, `gen-tab-icons.py`, `check-project.js`, `check-cloud.js` |
| `tests/` | Node test suite: domain, page logic with `wx` / `Page` stubs, cloud service and function end-to-end with stubs, static checks |

### Shared modules

| Module | Contents |
| --- | --- |
| `constants.js` | Order status, delivery status, labels, cancel / refund reasons, tip options, payment timeout |
| `money.js` | Yuan ↔ cents conversion, rounding, formatting |
| `pricing.js` | Tiered delivery fee by distance, floating fee rules (fixed or percentage), large-order surcharge by total portions |
| `cart.js` | Cart line helpers |
| `order-rules.js` | `ACTIONS`, `applyAction` state machine, validation of allowed transitions |
| `order-service.js` | Order totals, line recomputation, snapshots |
| `order-display.js` | Tags, status summaries, after-sale aggregation, masked phone formatting |
| `delivery.js` | Provider registry, Dada status mapping, callback normalization, delivery event application, dispatch / cancel / tip request bodies, fee difference calculation |
| `demo-orders.js` | Seed orders covering every state for local demo mode |
| `seed.js` | Store settings, four categories, 24 products |
| `dish-art.js` | Build-time illustration generator (excluded from runtime sync) |

## 3. Order lifecycle

Order status and delivery status are stored and advanced separately (`order.status` vs `order.delivery.status`).

```
PENDING_PAY ──pay:success──▶ PENDING_ACCEPT ──merchant:accept──▶ PREPARING
     │                              │                                 │
     ├─ pay:timeout / cancel ──▶ CANCELLED ◀── merchant:reject ────────┤
     │                                                                ▼
     │                                                     merchant:ready  (READY)
     │                                                                │
     │                                      dispatchSuccess ──▶ WAITING_RIDER
     │                                      dispatchFail  ──▶ FAILED (可重新呼叫)
     │                                                                │
     │            rider:accept ─▶ RIDER_ACCEPTED ─▶ rider:arrive ─▶ RIDER_ARRIVED
     │                                                                │
     │                                              rider:pickup ─▶ PICKED_UP (order DELIVERING)
     │                                                                │
     │                                             rider:deliver ─▶ DELIVERED (order COMPLETED)
```

Key rules enforced by `applyAction` (a pure function that returns `{ ok: false, code, message }` for invalid transitions):

- **Customer cancel** — allowed directly while `PENDING_PAY` or `PENDING_ACCEPT`; after acceptance the customer submits a cancel request (`customer:requestCancel`) that the merchant approves or rejects. Rejection sets `cancelRejected`, preventing repeated requests.
- **Merchant cancel** — allowed while `PREPARING` or `READY` before rider pickup, with a reason and confirmation; cancels any active rider call and refunds in full. `PENDING_ACCEPT` uses reject; `DELIVERING` and `COMPLETED` cannot be cancelled by the merchant.
- **Rider progress** — `rider:pickup` moves the order to `DELIVERING`, `rider:deliver` to `COMPLETED`.
- **Refunds** — only `COMPLETED` orders accept a refund request; approval marks `refundInfo.status = APPROVED`, rejection allows a new request later.
- **Rider tip** — `merchant:addRiderTip` only while `READY` with delivery `WAITING_RIDER`; values 100 / 200 / 300 / 500 cents, cumulative cap defaults to 500 cents. Tips never change the customer's total.
- **Auto-ready** — `shouldAutoReady` uses the store's `autoReadyMinutes`; paused while a cancel request is pending. The `timer` function moves due orders to `READY` and reports them in `needDispatch`.

## 4. Pricing rules

`quoteDeliveryFee({ distanceKm, portions, shop, at })` returns the delivery fee breakdown:

- Out-of-range or missing tier returns a structured error code (`INVALID_DISTANCE`, `OUT_OF_RANGE`, `NO_TIER`).
- Tiers are closed intervals; boundary distances belong to the nearer tier (e.g. 1.5 km uses the first tier when the first tier ends at 1.5).
- **Floating rules** apply only when enabled and matching weekday / optional date range / time window (windows crossing midnight continue into the next day; the end time is exclusive). Each matching rule adjusts the base fee by a fixed amount or percentage; the highest resulting fee wins — rules do not stack. `appliedRuleId` records the winner.
- **Large-order surcharge** is computed from total cart portions after floating rules: portions up to the first tier's `from - 1` are free, then the matching tier adds a fixed amount. `suggestSplit` flags when a single order should be split.
- **Packaging fee** is a flat per-order fee set by the store.
- `previewTierFinalCents` is a settings-page preview that ignores the current time and takes the highest enabled rule per tier.

## 5. Cloud layer

`packages/cloud/services.js` receives a small DB adapter (`get / find / insert / update / remove`) so the same code runs against the in-memory test DB or `cloud-db.js` in WeChat Cloud Development.

Every cloud function uses `wx-server-sdk` to obtain the caller's `OPENID`, then delegates to `services`:

| Function | Actions |
| --- | --- |
| `order` | `submit` (server-side repricing and optional mock payment), `list`, `detail`, `cancel`, `requestCancel`, `withdrawCancel`, `requestRefund`, `withdrawRefund` |
| `pay` | `mockPay` (requires `MOCK_PAY=1`), `unifiedOrder` / `refund` (stubs for WeChat Pay) |
| `merchant` | `seed` (requires `SEED_TOKEN`), `list`, `detail`, `accept`, `reject`, `ready`, `cancelRiderCall`, `recallRider`, `cancel`, `approveCancel`, `rejectCancel`, `approveRefund`, `rejectRefund`, `addTip` |
| `delivery` | Dada callback via HTTP event or `{ action: 'callback', payload }`; `dispatchRequest` builds a signed dispatch envelope (does not send it) |
| `timer` | Per-minute trigger: expire unpaid orders, auto-ready due orders, report orders needing dispatch |

Authentication:

- Customers are identified by their WeChat `OPENID`; an order can only be read or modified by its owner.
- Merchant actions require the caller's `OPENID` to exist in the `staff` collection (owner whitelist for single-store deployments).
- Dada callbacks are verified with `dada-sign.js` (sorted parameters with app secret, MD5) and deduplicated through the `delivery_callbacks` collection before events are applied.

### Database collections

| Collection | Purpose |
| --- | --- |
| `shops` | Store profile, hours, delivery radius, tiers, fee rules, auto-ready settings |
| `categories` | Menu categories |
| `products` | Dishes, specs, prices, images |
| `orders` | Order snapshots, amounts, timestamps, status, cancel / refund info |
| `deliveries` | Dispatch records and fee differences (optional, planned) |
| `delivery_callbacks` | Idempotency log for provider callbacks |
| `staff` | OpenID whitelist with role and store id |
| `counters` | Order number sequences |
| `payments` | Payment records |

## 6. Extending the project

- **New business rule or fee change:** edit `packages/shared/`, run `npm run sync`, add or update tests in `tests/`, then `npm test` and `npm run check`.
- **New cloud function:** add it under `cloudfunctions/<name>/`, register the name in `scripts/sync-cloud.js` (`FUNCTIONS`), and run `npm run sync:cloud`.
- **Connect the frontends to the cloud:** add a `lib/api.js` in each Mini Program wrapping `wx.cloud.callFunction`, mirror the existing `store.js` method shapes, and hide demo-only controls when running in cloud mode.
- **Add another delivery provider:** extend `packages/shared/delivery.js` (`PROVIDERS`, status mapping, payload builders) and route dispatch through the adapter interface instead of calling a provider directly.
