# Pantry Scanner

A mobile-first web app for one household: scan the fridge and the pantry with your phone, find out what's run out, keep a shared shopping list, and shop it against your stores' current deals.

The feature spec lives in Claude Docs: **Pantry Scanner — Feature Spec**. This repo implements its MVP milestone.

## What's in the MVP

- **Scanning** (Flow A). Pick *Refrigerated* (fridge + freezer) or *Dry goods* (pantry + cabinets), take a burst of photos, and Claude identifies the groceries in each one. Detections at 0.70–0.85 confidence are flagged for a quick yes / rename / not-it; anything above 0.85 is accepted automatically.
- **Catalog.** Every product ever seen, deduplicated by fingerprint (`src/server/domain/fingerprint.ts`). Items can be marked *Don't restock* (`ignored`) so they're never flagged as missing.
- **Not spotted review** (Flow B). An item is missing if it's in the catalog, was in stock, isn't ignored, and wasn't seen in today's scan of its storage type. Nothing changes without a tap: *Gone, add to list* / *Still have it* / *Ask next scan* / *Don't restock*.
- **Shared shopping list** (Flow C). At most one list is open at a time, and anyone in the household can add to it whenever they like. Adding the first item creates it. Every item records who added it; duplicates are caught.
- **Shopping** (Flow D). *Start shopping* searches each store for deals and groups the list by store, then by department. Check items off (catalog items go back in stock with no rescan), ask whoever added an item whether a substitute is OK (web push to their phone), and *Finish trip* to archive the list and carry unchecked items forward.
- **Stores.** One adapter wired end to end: Flipp weekly ads (`flipp:<store name>`), plus a `mock` adapter with fake prices for development. A per-item store pin exists in the data model and list editor; standing pins from the catalog are wired in the API for V2.

## Stack

Next.js 15 (App Router) · tRPC 11 · Prisma 6 + Postgres · NextAuth 5 (Google; households with invite codes) · Tailwind 4 · Anthropic SDK (Claude vision with structured output) · Web Push (`web-push`) · Vercel Blob (private) for photos · Vitest.

## Running locally

```bash
npm install
cp .env.example .env         # then fill it in; see below
./start-database.sh           # or point DATABASE_URL at any Postgres 14+
npx prisma migrate deploy
npm run dev
```

For local development without Google OAuth, set `AUTH_DEV_LOGIN="true"` and sign in with any address listed in `HOUSEHOLD_EMAILS` (or any address at all with `ALLOW_SIGNUPS="true"`).

Minimum `.env` for a local run: `DATABASE_URL`, `HOUSEHOLD_EMAILS`, `AUTH_DEV_LOGIN="true"`. Add `ANTHROPIC_API_KEY` to identify items in photos, VAPID keys (`npx web-push generate-vapid-keys`) for push, and `HOUSEHOLD_POSTAL_CODE` for Flipp deals. In Settings, add a store with source `mock` to try the shopping flow without Flipp.

Push notifications need HTTPS (localhost is exempt). On iPhone they only work once the app is added to the Home Screen (iOS 16.4+).

## Measuring scans (phase 1)

Every scan records the model, tokens and cost of its vision calls. Settings → **Scan quality** shows, per saved scan, how many corrections it needed (rejected or renamed in review, plus "not spotted" items you still had) and what it cost.

To compare models on your own photos before changing `VISION_MODEL`, put photos in a folder with a `labels.json` listing what's really in each one (`{"pantry-1.jpg": ["Jif Creamy Peanut Butter", "Cheerios"]}`) and run:

```bash
npm run eval:vision -- path/to/photos --models claude-opus-5,claude-sonnet-5-5,claude-haiku-5-5
```

For a haul photo (groceries just bought), the label can also hold the shopping list as you typed it and what
each line should match in the photo, `null` if you didn't buy it:
`{"haul-1.jpg": {"items": ["Horizon Organic Whole Milk", "Cheerios"], "list": {"milk": "Horizon Organic Whole Milk", "bananas": null}}}`.
The run then also reports how many list lines the haul check gets right, and which it would wrongly put back on the list.

It prints recall, precision and cost per model, and writes the details next to the photos. Each photo is one billed API call per model.

For trying the app without an API key, set `VISION_MODEL="fake"` (development only): the first scan finds three items, later scans play a week where some have run out.

## Ordering (phase 2)

The app fills a store cart; the shopper reviews it and checks out on the store's site. It never places an order.

- **Walmart cart** (`/cart`, or *Order on Walmart* on the list). Link each list item to a Walmart product by pasting its product link (once: links are remembered by item). *Open Walmart* builds an add-to-cart link for every linked item; *Yes, I placed the order* checks those items off and counts toward "orders from the app's cart, weeks in a row". The add-to-cart link format in `src/server/services/carts/walmart.ts` is unverified: test it with real items. Each store lives behind its own adapter in `src/server/services/carts/`.
- **Running low soon** (home screen). After three trips that bought an item, the app learns its typical rebuy interval and suggests it shortly before it's due.

## Haul check

After a shop, Home offers **Check your haul** (or Scan → *Groceries you just bought*). Photograph what came home;
the app compares it with the open list, or a trip finished in the last 3 days:

- items in the photo that were on the list are checked off (a hand-typed line gets linked to the product);
- items not in the photo go back on the list unless you say you got them;
- anything else goes into the catalog, new items filed as fridge or pantry by a best guess;
- a Walmart cart sent from that list counts as ordered.

A haul never marks pantry items as missing, and a second haul on the same list only asks about what's still to buy
or was bought since the first. Matching lives in `src/server/domain/haul.ts`.

## Households (phase 3)

Each household has its own catalog, stores, shopping lists, scans and photos. A person belongs to one household.

- **Who can sign in.** With `ALLOW_SIGNUPS="false"` (the default), only `HOUSEHOLD_EMAILS` and people already in a household. With `"true"`, anyone with a Google account; they land on `/welcome` to start a household or join one.
- **Joining.** Settings shows the household's invite code. The owner can issue a new code (the old one stops working) and remove members.
- **Existing data.** The migration moves everything into one household and makes every existing user a member. Emails in `HOUSEHOLD_EMAILS` who sign in later join the oldest household automatically.
- **How it's enforced.** tRPC procedures get a Prisma client scoped to the caller's household (`src/server/householdDb.ts`): every query on a household's rows is filtered to it, and child rows are filtered through their parent. Photo routes check the photo's scan the same way. `src/server/householdDb.test.ts` checks that one household can't read or change another's rows.

## Paying for scans, privacy (phase 3)

- **Who pays.** A household either adds its own Anthropic API key (Settings → Scanning; checked, then stored
  AES-256-GCM encrypted with `APP_ENCRYPTION_KEY`, e.g. `openssl rand -hex 32`) or spends scan credits: one per
  photo, refunded if the scan fails. New households get `FREE_SCAN_CREDITS` (default 30). The household the app
  had before households existed, and any created through `HOUSEHOLD_EMAILS`, is exempt and uses the server's key.
  Credits are an append-only ledger (`CreditEntry`); there is no payment flow yet.
- **Photos.** Set `PHOTO_RETENTION_DAYS` to delete kitchen photos that many days after a scan is finished.
  Settings → Privacy deletes all photos now, and lets the owner delete the whole household.
- **Privacy policy.** `/privacy` is a draft that matches what the code does. Review it before opening sign-ups.
- **Flipp deals** are an unofficial source: they are off when `ALLOW_SIGNUPS=true`, unless `DEALS_FLIPP=true`.

## Tests

```bash
npm test
```

Unit tests cover the pure rules in `src/server/domain`. Service tests in `src/server/services` run against a real Postgres database, `TEST_DATABASE_URL` (default `postgresql://postgres@localhost:5432/pantry_test`); migrations are applied automatically and tables are truncated between tests.

## Layout

```
prisma/schema.prisma          data model (spec section 4)
src/server/domain/            pure rules: fingerprint matching, confidence bands,
                              missing-item rule, store choice
src/server/services/          scans (vision pipeline), lists, deals + adapters,
                              push, photo storage, Claude vision call
src/server/api/routers/       tRPC routers (spec section 10)
src/app/(app)/                screens: home, scan, review, list, history, settings
public/sw.js                  service worker for push notifications
```

## Deploying (Vercel)

1. Create a Postgres database (Neon, Supabase or Vercel Postgres) and set `DATABASE_URL`.
2. Create a Vercel Blob store; `BLOB_READ_WRITE_TOKEN` is added automatically.
3. Set the remaining variables from `.env.example`. Leave `AUTH_DEV_LOGIN` unset.
4. Run `npx prisma migrate deploy` against the production database (or add it to the build command).

Scan processing and deal search run after the response via Next's `after()`. On Vercel that is bounded by the function's max duration, so give `/api/trpc` enough headroom for a large scan (roughly 5–20 photos at a few seconds each, four at a time).
