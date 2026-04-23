/**
 * COMPETENCY TEST — DELIVERABLE 1
 * ================================
 * Standalone script that fetches NIP-99 (Kind 30402) product listings from
 * public Nostr relays and prints structured ProductData objects.
 *
 * Runs entirely outside Next.js — no Postgres, no auth, no browser APIs.
 *
 * Usage:
 *   npm run fetch           → human-readable summary table
 *   npm run fetch:json      → raw JSON array of all ProductData objects
 *   npx tsx src/fetch-live.ts
 */

import { NostrManager } from "./nostr-manager.js";
import { parseTags, type ProductData } from "./product-parser-functions.js";

// ─── Configuration ────────────────────────────────────────────────────────────

/**
 * Public relays known to carry Shopstr listings.
 * These are the same relays Shopstr's main app uses by default.
 */
const RELAYS = [
  "wss://relay.damus.io",
  "wss://relay.nostr.band",
  "wss://nos.lol",
];

/** Max products to fetch per run (relay-side limit) */
const FETCH_LIMIT = 50;

/** How long to wait for EOSE before giving up (ms) */
const FETCH_TIMEOUT_MS = 15_000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatSats(sats: number): string {
  return `${sats.toLocaleString()} sats`;
}

function truncate(str: string, len = 60): string {
  return str.length > len ? str.slice(0, len - 3) + "..." : str;
}

/** Serialize ProductData for JSON output — Maps need to become plain objects */
function serializeProduct(p: ProductData): object {
  return {
    ...p,
    sizeQuantities: p.sizeQuantities
      ? Object.fromEntries(p.sizeQuantities)
      : undefined,
    volumePrices: p.volumePrices
      ? Object.fromEntries(p.volumePrices)
      : undefined,
    weightPrices: p.weightPrices
      ? Object.fromEntries(p.weightPrices)
      : undefined,
    bulkPrices: p.bulkPrices
      ? Object.fromEntries(p.bulkPrices)
      : undefined,
    rawEvent: undefined, // omit the raw event from output to keep it readable
  };
}

// ─── Field Presence Analysis ──────────────────────────────────────────────────

type FieldName = keyof ProductData;

const OPTIONAL_FIELDS: FieldName[] = [
  "images",
  "location",
  "shippingType",
  "shippingCost",
  "quantity",
  "condition",
  "status",
  "publishedAt",
  "d",
  "sizes",
  "volumes",
  "weights",
  "bulkPrices",
  "pickupLocations",
  "expiration",
  "contentWarning",
  "restrictions",
  "required",
];

function analyzeFieldPresence(products: ProductData[]): void {
  if (products.length === 0) return;

  console.log("\n─────────────────────────────────────────────────────");
  console.log(`  FIELD PRESENCE ANALYSIS  (sample: ${products.length} listings)`);
  console.log("─────────────────────────────────────────────────────");

  // Core fields — always expected
  const coreFields: FieldName[] = ["id", "pubkey", "createdAt", "d", "title", "summary", "price", "currency"];
  console.log("\n  Core fields (protocol-mandatory or form-required):");
  for (const field of coreFields) {
    const count = products.filter((p) => {
      const v = p[field];
      return v !== undefined && v !== "" && v !== 0;
    }).length;
    const pct = Math.round((count / products.length) * 100);
    const bar = "█".repeat(Math.round(pct / 5)) + "░".repeat(20 - Math.round(pct / 5));
    console.log(`    ${field.padEnd(18)} ${bar} ${pct}% (${count}/${products.length})`);
  }

  // Optional fields — what we actually find
  console.log("\n  Optional fields (how often they appear on live listings):");
  const results = OPTIONAL_FIELDS.map((field) => {
    const count = products.filter((p) => {
      const v = p[field];
      if (v === undefined || v === null) return false;
      if (typeof v === "string") return v.length > 0;
      if (Array.isArray(v)) return v.length > 0;
      if (v instanceof Map) return v.size > 0;
      return true;
    }).length;
    return { field, count, pct: Math.round((count / products.length) * 100) };
  });

  // Sort by percentage descending
  results.sort((a, b) => b.pct - a.pct);

  for (const { field, count, pct } of results) {
    const bar = "█".repeat(Math.round(pct / 5)) + "░".repeat(20 - Math.round(pct / 5));
    console.log(`    ${field.padEnd(18)} ${bar} ${pct}% (${count}/${products.length})`);
  }
  console.log("─────────────────────────────────────────────────────\n");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const jsonMode = process.argv.includes("--json");

  // Suppress "connection timed out" rejections that fire from relay WebSockets
  // after manager.close() — these are expected cleanup noise, not real errors.
  process.on("unhandledRejection", (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    if (msg.includes("connection timed out") || msg.includes("closed")) return;
    console.error("Unexpected unhandled rejection:", reason);
    process.exit(1);
  });

  if (!jsonMode) {
    console.log("Shopstr NIP-99 Standalone Fetch");
    console.log(`Relays  : ${RELAYS.join(", ")}`);
    console.log(`Filter  : kinds=[30402], limit=${FETCH_LIMIT}`);
    console.log(`Timeout : ${FETCH_TIMEOUT_MS / 1000}s`);
    console.log(`Mode    : READ-ONLY (writable: false)\n`);
    console.log("Connecting to relays...");
  }

  // Initialize with writable: false — the manager's publish() will throw if called
  const manager = new NostrManager(RELAYS, {
    readable: true,
    writable: false,
    connectionTimeout: 5_000,
    keepAliveTime: 30_000,
    gcInterval: 30_000,
  });

  let rawEvents: Awaited<ReturnType<typeof manager.fetch>> = [];

  try {
    const start = Date.now();

    rawEvents = await manager.fetch(
      [{ kinds: [30402], limit: FETCH_LIMIT }],
      {},
      undefined,
    );

    const elapsed = Date.now() - start;

    if (!jsonMode) {
      console.log(`Fetched ${rawEvents.length} raw events in ${elapsed}ms`);
      console.log("Parsing events through parseTags()...\n");
    }
  } catch (err) {
    console.error("Fetch failed:", err instanceof Error ? err.message : err);
    manager.close();
    process.exit(1);
  }

  // Parse all events — parseTags returns undefined for malformed events
  const products: ProductData[] = rawEvents
    .filter((e) => e.kind === 30402)
    .map((e) => parseTags(e))
    .filter((p): p is ProductData => p !== undefined);

  manager.close();

  // Give relay WebSockets 300ms to send close frames, then exit cleanly.
  // .unref() means this timer won't prevent exit if everything else is done.
  setTimeout(() => process.exit(0), 300).unref();

  if (jsonMode) {
    console.log(JSON.stringify(products.map(serializeProduct), null, 2));
    return;
  }

  // ── Human-readable summary ──
  if (products.length === 0) {
    console.log("No valid products parsed.");
    return;
  }

  console.log(`Successfully parsed ${products.length} ProductData objects\n`);
  console.log("─────────────────────────────────────────────────────");
  console.log("  SAMPLE LISTINGS");
  console.log("─────────────────────────────────────────────────────");

  // Print first 10 products in a table
  const sample = products.slice(0, 10);
  for (let i = 0; i < sample.length; i++) {
    const p = sample[i]!;
    console.log(`\n  [${i + 1}] ${p.title || "(no title)"}`);
    console.log(`      id       : ${p.id}`);
    console.log(`      pubkey   : ${p.pubkey}`);
    console.log(`      price    : ${p.price} ${p.currency || "?"}`);
    console.log(`      shipping : ${p.shippingType ?? "not set"}`);
    console.log(`      location : ${p.location || "not set"}`);
    console.log(`      images   : ${p.images.length}`);
    console.log(`      categories: ${p.categories.join(", ") || "none"}`);
    console.log(`      summary  : ${truncate(p.summary || "(no summary)")}`);
    if (p.sizes?.length) console.log(`      sizes    : ${p.sizes.join(", ")}`);
    if (p.volumes?.length) console.log(`      volumes  : ${p.volumes.join(", ")}`);
    if (p.weights?.length) console.log(`      weights  : ${p.weights.join(", ")}`);
  }

  // Field presence analysis — this is Deliverable 2 data
  analyzeFieldPresence(products);
}

main().catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
