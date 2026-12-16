# WeChat Food Delivery Mini Program

A self-hosted food delivery template for small restaurants on WeChat: a **customer Mini Program** for ordering, a standalone **merchant Mini Program** for order fulfillment, a shared domain core, and ready-to-deploy **WeChat Cloud Development** functions with a third-party rider dispatch adapter (Dada).

The UI is in Simplified Chinese and targets single-store restaurants that want their own ordering channel without marketplace commissions. Demo data ships with a fictional 24-item noodle shop menu and hand-drawn SVG illustrations.

> **Status:** early stage (v0.1). Both Mini Programs run in a local demo mode today (seed data + on-device storage). Cloud functions, the service layer, and the Dada dispatch adapter are implemented and covered by Node tests using a stubbed `wx-server-sdk`, but they have **not** been deployed to a real cloud environment, wired to real WeChat Pay, or connected to the live Dada API yet.

## Features

**Customer app (`customer/`)**

- Menu browsing by category, product detail sheets, spec / add-on selection (single-select and multi-select groups), sold-out handling, cart
- Checkout with delivery address book (map picker, validation), tiered delivery fee, packaging fee, large-order surcharge, and fee rules
- Mock payment flow, order list with status tabs and sub-tags, order timeline
- Cancel / refund requests with withdraw support, reorder, demo controls for simulating merchant and rider progress

**Merchant app (`merchant/`)**

- Order desk with four live status cards, waiting-time highlights, new-order reminder strip, and after-sale badge
- Accept / reject, mark ready (auto-dispatches a rider), add a rider tip (¥1/2/3/5 up to a cap), cancel or re-call dispatch, auto-ready timer
- Order detail actions for the full lifecycle, after-sale review (approve / reject cancel and refund requests)
- Order archive and after-sale queue in a single **Order Management** page
- Dish management (categories, dishes, images, three-level spec editor) and store settings (business hours, minimum order, packaging fee, delivery radius, tiered fees, floating fee rules)

**Shared domain core (`packages/shared/`)**

- Integer-cent money helpers, pricing / delivery-fee rules, cart, order state machine, order service, display helpers, demo orders, delivery status mapping, seed data
- Single source of truth copied into both Mini Programs and all cloud functions by sync scripts

**Cloud backend (`packages/cloud/`, `cloudfunctions/`)**

- `order` — server-side repricing and order submission, listing, detail, cancel / refund requests
- `pay` — mock payment switch; WeChat Pay unified order / refund stubs
- `merchant` — staff whitelist auth, fulfillment actions, database seeding
- `delivery` — Dada callback verification, idempotent delivery events, dispatch request signing
- `timer` — per-minute trigger for unpaid-order expiry, auto-ready, and pending dispatch

## Architecture

```
 customer/ (Mini Program)        merchant/ (Mini Program)
   pages/  lib/store.js            pages/  lib/store.js
   lib/shared/  (synced)           lib/shared/  (synced)
          \                               /
           \                             /
            packages/shared/  (domain core: pure JS, no deps)
                    |
            packages/cloud/   (service layer, DB adapter, Dada signing)
                    |
      cloudfunctions/{order,pay,merchant,delivery,timer}
        index.js + generated lib/{shared,cloud}/
```

- Shared code is authored once in `packages/shared/` and copied to each Mini Program's `lib/shared/` by `npm run sync` (Mini Programs can only `require` files inside their own project directory).
- Cloud functions are self-contained packages; `npm run sync:cloud` copies `packages/shared` and `packages/cloud` into each function's `lib/` folder.
- All amounts are stored as integer cents. Every order state transition goes through the pure `applyAction` function in `packages/shared/order-rules.js`.

See [`docs/architecture.md`](docs/architecture.md) for the domain model, state machine, pricing rules, and cloud function actions.

## Repository layout

```
customer/               Customer Mini Program (WeChat native, no npm deps)
merchant/               Merchant Mini Program (WeChat native, no npm deps)
packages/shared/        Shared domain core (used by both apps and cloud functions)
packages/cloud/         Cloud service layer, cloud DB adapter, Dada signing
cloudfunctions/         Cloud functions: order, pay, merchant, delivery, timer
scripts/                Sync, asset generation, static project checks
tests/                  Node test suite (120 tests)
docs/                   Architecture notes
```

## Getting started

**Requirements:** Node.js 20+ (no third-party npm dependencies for development), and [WeChat DevTools](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html).

```bash
git clone https://github.com/Tintinding/wechat-food-delivery-miniprogram.git
cd wechat-food-delivery-miniprogram
npm install        # nothing to install today; kept for future tooling
npm test           # syncs shared code, regenerates assets, runs 120 tests
```

### Run the Mini Programs in WeChat DevTools

1. Open WeChat DevTools → **Import Project** → select the `customer/` folder.
2. For AppID, choose **Test Account** (测试号) — the checked-in `project.config.json` uses `touristappid`; DevTools will replace it with your test account ID locally.
3. Compile and preview: browse the menu, add items, checkout, pick an address, submit an order, simulate payment, then open the order detail and use the **Demo actions** buttons to simulate merchant / rider progress.
4. Import `merchant/` the same way and try the order desk, order detail demo buttons, after-sale review, order management, dish management, and store settings.

> Local demo mode keeps data on-device in each Mini Program; the two apps are **not connected** to each other. Test accounts do not support WeChat Cloud Development, so each app ships with its own seed orders and demo controls.
> On first import via the graphical UI, DevTools may rewrite `project.config.json` with your test AppID — that is expected; don't commit that change.

## Interactive prototypes

The original single-file HTML design prototypes are attached to the [v0.1.0 GitHub Release](https://github.com/Tintinding/wechat-food-delivery-miniprogram/releases/tag/v0.1.0) instead of being committed to the repository:

- `customer-prototype.html` — clickable customer flow: menu, product / spec sheets, cart, checkout, addresses, orders, and cancel / refund states
- `merchant-prototype.html` — clickable merchant flow: order desk, order detail actions, after-sale review, order management, dishes, and store settings

Download either file from the release assets and open it in a desktop browser. Both are self-contained (inline CSS, JS, and illustrations; no server or build step) and use fictional demo data. They are design references only — the Mini Program source in `customer/` and `merchant/` is the source of truth.

## Commands

| Command | What it does |
| --- | --- |
| `npm run sync` | Copy `packages/shared/*.js` into both apps' `lib/shared/` (run after editing shared code) |
| `npm run sync:cloud` | Copy `packages/shared` and `packages/cloud` into each cloud function's `lib/{shared,cloud}/` |
| `npm run gen:dishes` | Regenerate the 24 dish SVG illustrations in both apps from the shared seed |
| `npm run check` | Static checks: shared-file sync, JSON validity, page files, JS syntax, WXML tag balance, illustrations, cloud function entries and lib copies |
| `python scripts/gen-tab-icons.py` | Regenerate the bottom-tab icons (96×96 PNG, 14 files; requires Python + Pillow) |
| `npm test` | `pretest` runs sync, sync:cloud and gen:dishes, then executes all 120 tests with `node --test` |

## Testing

The test suite uses Node's built-in test runner and needs no browser, device, or cloud environment:

- **Domain tests** — money, pricing and floating fee rules, cart, order state machine, order service, display helpers, delivery mapping / signature / callbacks, seed data, dish specs
- **Page-logic tests** — customer and merchant page scripts executed against lightweight `wx` / `Page` stubs
- **Cloud tests** — service layer against an in-memory DB, cloud function entry points end-to-end against a `wx-server-sdk` stub
- **Static checks** — UI regression checks (custom tab bar, scroll-lock sheets, layout rules) and project structure validation

Run a single file with `node --test tests/pricing.test.js`.

## Deploying to WeChat Cloud Development

1. **AppIDs** — register a customer AppID and a merchant AppID under the same WeChat Open Platform entity so they can share one cloud environment (**cross-account environment sharing**). Replace `appid` in `customer/project.config.json` and `merchant/project.config.json`.
2. **Cloud environment** — create a Cloud Development environment and database collections: `shops`, `categories`, `products`, `orders`, `deliveries`, `delivery_callbacks`, `staff`, `counters`, `payments`. Set permissions so clients cannot write directly; all writes go through cloud functions.
3. **Deploy functions** — run `npm run sync:cloud`, then in DevTools upload and deploy each of `cloudfunctions/order`, `pay`, `merchant`, `delivery`, `timer` with **cloud-install dependencies**. `timer` includes a per-minute trigger in `config.json`.
4. **Seed data** — set `SEED_TOKEN` and call the `merchant` function once:
   `{ "action": "seed", "token": "<SEED_TOKEN>", "ownerOpenid": "<owner openid>" }`
   This creates the store, categories, products, owner staff record, and order counter.
5. **Environment variables**

   | Variable | Purpose |
   | --- | --- |
   | `MOCK_PAY=1` | Enable mock payment (disable once real WeChat Pay is connected) |
   | `SEED_TOKEN` | One-time seed token for the `merchant` function |
   | `DADA_APP_KEY` / `DADA_APP_SECRET` / `DADA_SOURCE_ID` | Dada developer credentials used for request signing |
   | `DADA_SHOP_NO` / `DADA_CITY_CODE` / `DADA_CALLBACK_URL` | Dada store number, city code, and callback URL (can also be stored on the `shops` document) |
   | WeChat Pay merchant ID, APIv3 key, certificates | Real payments and refunds (not wired yet) |

6. **Dada callback** — expose the `delivery` cloud function over HTTP and configure its URL as the callback endpoint in the Dada open platform. Incoming callbacks go through signature verification → idempotency log → state machine.
7. **Connect the frontends (not done yet)** — pages currently read and write on-device storage through each app's `lib/store.js`. To go live, add `lib/api.js` wrappers around `wx.cloud.callFunction` for the actions exposed by `order`, `pay`, `merchant`, and `delivery`, switch pages to async calls while keeping the service response shapes, and hide the demo buttons in cloud mode.

## Known limitations

- Not production-ready: real WeChat Pay / refunds, subscription messages, and live Dada dispatch calls are not connected yet.
- Mini Program pages run in local demo mode; client-side integration with the cloud functions is the next milestone.
- Demo store name, addresses, customer names, and masked phone numbers are fictional sample data.
- Dada request fields and cancel-reason IDs should be re-checked against the current open-platform documentation during live integration.

## Contributing

Issues and pull requests are welcome. Before submitting, run `npm test` and `npm run check`, keep business-rule changes covered by tests, and run `npm run sync` after editing anything in `packages/shared/`.

## License

[MIT](LICENSE)
