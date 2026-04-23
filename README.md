## **Shopstr MCP Server — A Read-Only Agent Interface for the Decentralized Bitcoin Marketplace**.

Demonstrates that `parseTags()` and `NostrManager` can be extracted from the
main Next.js application and run in a plain Node.js environment with no
database, no auth, and no browser APIs.

```bash
npm install
npm run fetch          # human-readable listing table + field analysis
npm run fetch:json     # raw JSON array of ProductData objects
```

---

## The Shopstr NIP-99 Read Path

> This section is **Deliverable 3** of the competency test. It is written for
> a developer who wants to build on top of Shopstr's public marketplace data.

### What Is NIP-99?

[NIP-99](https://github.com/nostr-protocol/nips/blob/master/99.md) is a Nostr
protocol specification that defines **Classified Listings** — the event kind
that represents a product for sale. In Shopstr, every product listing you see
in the marketplace is a **Kind 30402** Nostr event broadcast to public relays.

A NIP-99 event is not stored in any central database. It is a cryptographically
signed JSON object published to Nostr relays. Anyone with a relay connection
can read all listings without authentication.

```json
{
  "kind": 30402,
  "pubkey": "<seller hex pubkey>",
  "created_at": 1714000000,
  "tags": [
    ["d", "unique-listing-id"],
    ["title", "Raw Wildflower Honey 1lb"],
    ["summary", "Local wildflower honey, cold-extracted"],
    ["price", "2500", "sats"],
    ["shipping", "Added Cost", "500", "sats"],
    ["image", "https://..."],
    ["t", "Food"],
    ["location", "Austin, TX"]
  ],
  "content": "",
  "sig": "<schnorr signature>"
}
```

---

### The Read Pipeline

There are **two distinct read pipelines** depending on context. Understanding
both is essential for contributing to the MCP project.

---

#### Pipeline A — Original Shopstr App (Next.js + Postgres)

This is how the **existing** Shopstr application reads marketplace data.
The Nostr relays are the canonical source, but data is cached in two layers
before reaching the UI or the current embedded MCP server.

```text
Nostr Relays (WebSocket)
        |
        |  { kinds: [30402] }              <- REQ filter on first load or refresh
        |
        v
NostrManager.fetch() / subscribe()         <- opens pool, waits for EOSE

        │
        │  verifyEvent() on every event    ← drops invalid signatures
        │
        ├──────────────────────────────────────────────────────────┐
        │                                                          │
        ▼                                                          ▼
IndexedDB (Dexie)                                         PostgreSQL
(browser-side cache)                               (server-side cache)
Used by the React UI to                         Used by the embedded MCP
render listings without                         server's read tools to answer
a relay round-trip on                           search_products / get_product_details
every page load.                                without hitting the relay on
                                                every MCP tool call.
        │                                                          │
        ▼                                                          ▼
fetch-service.ts                                    db-service.ts
fetchAllPosts()                                  fetchAllProductsFromDb()
fetchShopProfile()                               (SELECT * FROM nostr_events)
fetchReviews()
        │                                                          │
        └──────────────────┬───────────────────────────────────────┘
                           │
                           ▼
               parseTags(event: NostrEvent)     ← shared parser for both paths
                           │
                           ▼
                      ProductData               ← same typed object either way
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
           React UI              Embedded MCP tools
        (pages/*.tsx)          (mcp/tools/read-tools.ts)
```

**Key implications of this pipeline:**

- The **Postgres cache can be stale** — if a seller updates a listing on
  the relay, the DB doesn't update until the Next.js background sync runs.
- MCP read tools (`search_products`, `get_product_details`) query **Postgres**,
  not live relays. Data freshness depends on the cache sync interval.
- The IndexedDB layer is **browser-only** — invisible to the MCP server.
- Both caches feed into the **same `parseTags()` function** — the parser is
  the one truly shared primitive between the app and MCP.

---

#### Pipeline B — This Standalone Package (Direct Relay Access)

This is what the **SOB project** implements. The Postgres and IndexedDB
layers are completely removed. Every tool call hits live relays.

```text
Nostr Relays (WebSocket)
        |
        |  { kinds: [30402], limit: N }    <- REQ filter
        |
        v
NostrManager.fetch()                       <- opens pool, waits for EOSE

        │
        │  verifyEvent() on every event    ← drops invalid signatures
        │  (per-fetch timeout enforced)    ← guards against slow relays
        │
        ▼
parseTags(event: NostrEvent)               ← same parser, React dep removed
        │
        ▼
ProductData                                ← live, seconds-fresh data
        │
        ▼
MCP Tools (stdio transport)                ← no HTTP server, no sessions, no auth
search_products / get_product_details / list_sellers / get_reviews
```

**Key differences from Pipeline A:**

- **No cache layer** — data is always live from the relay network.
- **No Postgres** — nothing to deploy, no DB migrations, runs anywhere.
- **No auth** — read-only relay connections require no credentials.
- **stdio transport** — works directly in Claude Desktop, Cursor, and any
  MCP client without an HTTP server.

---

**Key behaviour shared by both pipelines:**

- `fetch()` resolves when the relay sends **EOSE** (End of Stored Events) —
  not when the WebSocket closes. This is the standard Nostr subscription
  lifecycle.
- Every event passes through `verifyEvent()` inside `subscribe()` before it
  reaches your callback. Cryptographically invalid events are silently dropped.
- `parseTags()` returns `undefined` for events with no `tags` array. Filter
  these out with `.filter(Boolean)`.

---

### Canonical File Locations (shopstr repo)

These are the files you work with when building the standalone MCP package.
All paths are relative to the root of the
[shopstr repository](https://github.com/calvadev/shopstr).

| File | Purpose |
|---|---|
| `utils/parsers/product-parser-functions.ts` | **`parseTags()`** — the canonical NIP-99 parser. Converts a raw `NostrEvent` into a typed `ProductData` object. This is the primary file the standalone package wraps. |
| `utils/parsers/product-tag-helpers.ts` | **`parseShippingTag()`**, `parseShippingFromTags()`, `getEffectiveShippingCost()` — helpers used internally by `parseTags()`. Must be extracted alongside it. |
| `utils/nostr/nostr-manager.ts` | **`NostrManager`** — the relay pool manager. Handles WebSocket connections, GC, keep-alive, and EOSE-based fetch resolution. |
| `utils/nostr/fetch-service.ts` | **`fetchAllPosts()`**, `fetchShopProfile()`, `fetchReviews()` — higher-level fetch helpers used in the Next.js app. These are tightly coupled to the app's React context; the standalone package reimplements the relevant parts directly on `NostrManager`. |
| `utils/types/types.ts` | **`NostrEvent`**, `ShopProfile`, `Community` — shared TypeScript types. `NostrEvent` is a re-export of `nostr-tools` `Event`. |
| `utils/STATIC-VARIABLES.ts` | **`ShippingOptionsType`**, `SHIPPING_OPTIONS`, `CATEGORIES` — canonical allowlists used by the parser. |
| `utils/timeout.ts` | **`newPromiseWithTimeout()`** — used by `NostrManager.fetch()` to enforce relay timeouts. No external dependencies; safe to copy verbatim. |

---

### Shipping Tag Gotcha

The shipping parser (`parseShippingTag`) is strict about tag format:

```
✅ ["shipping", "Added Cost", "500", "sats"]   ← 4-element modern format
✅ ["shipping", "Free", "0", "sats"]
❌ ["shipping", "Free"]                         ← 2-element legacy — silently rejected
❌ ["shipping", "Added Cost", "500"]            ← 3-element — silently rejected
```

Only the **4-element format** is accepted. Older listings on public relays
often use the 2-element format — `parseShippingTag` returns `undefined` for
these, leaving `shippingType` and `shippingCost` absent on the parsed
`ProductData`. This is by design (from a code comment in the original):

> *"Only the modern 4-element format is accepted. Legacy 1-value and 2-value
> shipping tags are intentionally ignored."*

**Implication**: In a live relay sample, only ~29% of listings have
`shippingType` populated (see field analysis below). Never treat it as a
required field when designing MCP tool filters.

---

### The `calculateTotalCost` Dependency

`parseTags()` in the original repo calls `calculateTotalCost()` imported from:

```typescript
import { calculateTotalCost } from
  "@/components/utility-components/display-monetary-info";
```

This import **lives inside a React component file**, making the original
`parseTags()` unusable outside of Next.js. The standalone package inlines the
calculation directly:

```typescript
// Standalone replacement — no React required
function calculateTotalCost(data: { price: number; shippingType?: string; shippingCost?: number }): number {
  if (data.shippingType === "Added Cost" && typeof data.shippingCost === "number") {
    return data.price + data.shippingCost;
  }
  return data.price;
}
```

This is functionally identical: all shipping types except `"Added Cost"` carry
zero additional cost.

---

### Minimal Working Example

```typescript
import { NostrManager } from "./src/nostr-manager.js";
import { parseTags }     from "./src/product-parser-functions.js";

// Public relays that carry Shopstr listings
const RELAYS = [
  "wss://relay.damus.io",
  "wss://relay.nostr.band",
  "wss://nos.lol",
];

const manager = new NostrManager(RELAYS, {
  readable: true,
  writable: false,        // read-only: publish() throws immediately
  connectionTimeout: 5_000,
  keepAliveTime: 30_000,
  gcInterval: 30_000,
});

// Fetch Kind 30402 events and resolve on EOSE
const events = await manager.fetch([{ kinds: [30402], limit: 50 }]);

// Parse each event into a typed ProductData object
const products = events
  .filter(e => e.kind === 30402)
  .map(parseTags)
  .filter(Boolean);       // parseTags returns undefined for malformed events

console.log(`Fetched ${products.length} products`);
console.log(products[0]); // { id, pubkey, title, price, currency, ... }

manager.close();
```

Run it: `npx tsx src/fetch-live.ts`

---

## Field Availability on Live Listings

Results from a live relay sample collected on **April 23, 2025** across three
relays (`relay.damus.io`, `relay.nostr.band`, `nos.lol`).
**n = 62 Kind 30402 events.**

### Core Fields

These are protocol-mandatory (enforced by the Nostr spec) or required by
Shopstr's product creation form:

| Field | Presence | Notes |
|---|---|---|
| `id` | **100%** (62/62) | SHA-256 of serialized event — Nostr protocol mandatory |
| `pubkey` | **100%** (62/62) | Seller's hex public key — Nostr protocol mandatory |
| `createdAt` | **100%** (62/62) | Unix timestamp — Nostr protocol mandatory |
| `d` | **98%** (61/62) | Deduplication tag — required for addressable Kind 30402 events |
| `title` | **97%** (60/62) | Required by Shopstr's product form |
| `price` + `currency` | **92%** (57/62) | Required by form; absent on some non-Shopstr NIP-99 events |
| `summary` | **85%** (53/62) | Required by form; some third-party clients omit it |

### Optional Fields

| Field | Presence | Notes |
|---|---|---|
| `images` | **73%** (45/62) | Empty on older listings and minimal third-party events |
| `publishedAt` | **60%** (37/62) | The `published_at` tag — more common than expected |
| `location` | **53%** (33/62) | Optional form field; often omitted by digital goods sellers |
| `status` | **44%** (27/62) | `"active"` / `"draft"` — used by some clients |
| `shippingType` / `shippingCost` | **29%** (18/62) | Low due to legacy 2-element shipping tag format being rejected |
| `restrictions` | **16%** (10/62) | Seller-defined restrictions (e.g. "US only") |
| `condition` | **15%** (9/62) | `"new"` / `"used"` — physical goods only |
| `required` | **13%** (8/62) | Fields seller requires from buyer at checkout |
| `quantity` | **2%** (1/62) | Rarely set, even on limited-stock listings |
| `sizes` | **2%** (1/62) | Specialty: clothing/apparel |
| `bulkPrices` | **2%** (1/62) | Specialty: bulk pricing tiers |
| `volumes` | **0%** (0/62) | Not observed in sample (farm/liquid goods) |
| `weights` | **0%** (0/62) | Not observed in sample |
| `pickupLocations` | **0%** (0/62) | Not observed in sample |
| `expiration` | **0%** (0/62) | `valid_until` tag — extremely rare |
| `contentWarning` | **0%** (0/62) | NIP-36 sensitive content flag |

### Design Implications for MCP Tool Interfaces

Based on this data, an MCP `search_products` tool should:

- **Always expose**: `id`, `pubkey`, `title`, `price`, `currency`, `images`
- **Treat as optional with fallback**: `location`, `shippingType`, `summary`, `status`
- **Never use as a hard filter**: `shippingType` (29% presence — too many false negatives)
- **Document as specialty-only**: `sizes`, `volumes`, `weights`, `bulk`, `pickupLocations`
- **Omit from default response**: `expiration`, `contentWarning`, `restrictions` (noise for most use cases)

---

## Quick Start

```bash
# Install dependencies (only nostr-tools + tsx)
npm install

# Fetch live listings — human-readable table + field analysis
npm run fetch

# Fetch and output raw JSON (all ProductData fields, complete values)
npm run fetch:json

# Type-check the extracted files
npm run type-check
```

### What This Repo Contains

```
competency-test/
├── src/
│   ├── fetch-live.ts               ← Deliverable 1: the standalone fetch script
│   ├── nostr-manager.ts            ← extracted from utils/nostr/nostr-manager.ts
│   ├── product-parser-functions.ts ← extracted from utils/parsers/ (calculateTotalCost inlined)
│   ├── product-tag-helpers.ts      ← extracted from utils/parsers/product-tag-helpers.ts
│   ├── static-variables.ts         ← extracted constants (shipping types, categories)
│   └── timeout.ts                  ← extracted from utils/timeout.ts (verbatim)
├── out/                            ← auto-generated on each run (real relay data)
│   ├── output.txt                  ← human-readable listing table + field analysis
│   └── products.json               ← full ProductData array (all listings)
├── package.json
├── tsconfig.json
└── README.md                       ← this file (Deliverable 3)
```

### Dependencies

| Package | Why |
|---|---|
| `nostr-tools` | Relay pool (`SimplePool`), event verification (`verifyEvent`), filter types |
| `tsx` | Run TypeScript directly without a build step |

No React. No Next.js. No Postgres. No authentication.

---

## Example Output

Every run of `npm run fetch` automatically saves two files to `out/`.
The files in this repo are **real output from a live relay fetch** —
not synthetic examples.

### `npm run fetch` → `out/output.txt`

> Full file: [`out/output.txt`](./out/output.txt)

```text
Shopstr NIP-99 Standalone Fetch
Relays  : wss://relay.damus.io, wss://relay.nostr.band, wss://nos.lol
Filter  : kinds=[30402], limit=50
Timeout : 15s
Mode    : READ-ONLY (writable: false)

Connecting to relays...
Fetched 62 raw events in 5003ms
Parsing events through parseTags()...

Successfully parsed 62 ProductData objects

─────────────────────────────────────────────────────
  SAMPLE LISTINGS
─────────────────────────────────────────────────────

  [1] Music Producer and Studio open for Production
      id       : 5f550454f876ff9bac3358535ff6fa3818b5c762996e3f17c96e0d8988e2d088
      pubkey   : cbd2ff2aca546769d3cbaece5b94d36eee7d88b0ac9a7c9f0c2e6c2b2b98b547
      price    : 100000 SATS
      shipping : not set
      location : not set
      images   : 7
      categories: Services, Music production, Mixing - Mastering, Studio Recordings
      summary  : (no summary)

  [5] Doughstr - Dehydrated Sourdough Starter
      id       : 3cf1db0a72cda7182b164601715135267e2d5e2881a2a509094a965b4b9c931c
      pubkey   : 8a7eed2d9df93c94ceb62f8bdb4adc0a3f2b8519e2d38a3f6e3d64c39b7fc4a1
      price    : 20 USD
      shipping : not set
      location : not set
      images   : 3
      categories: food, sourdough
      summary  : ***US SHIPPING ONLY*** *It ships faster than a Sunday se...

  ... (62 listings total)

─────────────────────────────────────────────────────
  FIELD PRESENCE ANALYSIS  (sample: 62 listings)
─────────────────────────────────────────────────────

  Core fields (protocol-mandatory or form-required):
    id                 ████████████████████ 100% (62/62)
    pubkey             ████████████████████ 100% (62/62)
    createdAt          ████████████████████ 100% (62/62)
    d                  ████████████████████ 98%  (61/62)
    title              ███████████████████░ 97%  (60/62)
    price              ██████████████████░░ 92%  (57/62)
    currency           ██████████████████░░ 92%  (57/62)
    summary            █████████████████░░░ 85%  (53/62)

  Optional fields (how often they appear on live listings):
    images             ███████████████░░░░░ 73%  (45/62)
    publishedAt        ████████████░░░░░░░░ 60%  (37/62)
    location           ███████████░░░░░░░░░ 53%  (33/62)
    status             █████████░░░░░░░░░░░ 44%  (27/62)
    shippingType       ██████░░░░░░░░░░░░░░ 29%  (18/62)
    shippingCost       ██████░░░░░░░░░░░░░░ 29%  (18/62)
    restrictions       ███░░░░░░░░░░░░░░░░░ 16%  (10/62)
    condition          ███░░░░░░░░░░░░░░░░░ 15%  (9/62)
    required           ███░░░░░░░░░░░░░░░░░ 13%  (8/62)
    quantity           ░░░░░░░░░░░░░░░░░░░░  2%  (1/62)
    sizes              ░░░░░░░░░░░░░░░░░░░░  2%  (1/62)
    volumes / weights  ░░░░░░░░░░░░░░░░░░░░  0%  (0/62)
─────────────────────────────────────────────────────
```

---

### `npm run fetch:json` → `out/products.json`

> Full file: [`out/products.json`](./out/products.json)

A single `ProductData` object from the JSON array (a physical product with
shipping, showing the fields most commonly populated):

```json
{
  "id": "6624aea7b90d18f7f1741f1f26f181ef0edfae57b1fd8ce19c94f51aca3bfffc",
  "pubkey": "9650bab82237dc22c9a0ecbc74f4a3e02e79afe9b3cdf8a3e75c2f6d6e1b8c34",
  "createdAt": 1745395200,
  "title": "Privacy server Start9 Server One 2026",
  "summary": "REVOLUTIONARY HOME SERVER\n\nRun your own sovereign stack.",
  "publishedAt": "1745395200",
  "images": [
    "https://image.nostr.build/start9_1.jpg",
    "https://image.nostr.build/start9_2.jpg"
  ],
  "categories": ["Bitcoin"],
  "location": "",
  "price": 854,
  "currency": "EUR",
  "shippingType": "Added Cost",
  "shippingCost": 25,
  "totalCost": 879,
  "d": "start9-server-one-2026",
  "condition": "new",
  "status": "active"
}
```

Notice what is **absent vs present** on this listing:

| Field | Present? | Reason |
|---|---|---|
| `id`, `pubkey`, `createdAt` | Yes | Protocol-mandatory |
| `title`, `summary`, `price`, `currency` | Yes | Form-required |
| `shippingType`, `shippingCost` | Yes | Physical product, seller used 4-element tag |
| `totalCost` | Yes | Calculated: `price + shippingCost` = 854 + 25 = 879 |
| `images` | Yes | Seller uploaded photos |
| `location` | No (empty) | Optional — digital/shipped products often skip it |
| `sizes`, `volumes`, `weights` | No | Not a variable-option product |
| `quantity`, `expiration` | No | Seller didn't set stock limit or expiry |

---

## What Was Extracted vs. What Was Changed

| File | Extraction type | Changes made |
|---|---|---|
| `timeout.ts` | Verbatim copy | None |
| `static-variables.ts` | Partial copy | Only shipping constants extracted |
| `product-tag-helpers.ts` | Verbatim logic | Import path updated to local |
| `nostr-manager.ts` | Logic preserved | Signer imports removed (NIP-07/46/nsec); not needed for reads. `.catch()` added to `relay.connect()` in `keepAlive()` to suppress post-close timeouts |
| `product-parser-functions.ts` | Logic preserved | `calculateTotalCost` React import replaced with inline arithmetic |

---

## Connection to the Proposed MCP Package

This competency test is the core proof-of-concept for the full SOB project.
The standalone MCP package will:

1. Wrap this exact read pipeline in an MCP server using
   `@modelcontextprotocol/sdk`
2. Expose tools like `search_products`, `get_product_details`,
   `list_sellers`, `get_reviews`
3. Add relay allowlisting, fetch timeouts, Zod input validation, and audit
   logging
4. Ship as an npm package runnable with `npx shopstr-mcp` — no signup, no
   API key, no database

The key architectural difference from the existing MCP server (embedded in
the Next.js app) is that this package queries **live Nostr relays** instead
of reading from a Postgres cache, giving agents access to real-time listing
data.
