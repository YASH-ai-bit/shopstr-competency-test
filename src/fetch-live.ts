/**
 * COMPETENCY TEST — DELIVERABLE 1
 * ================================
 * Standalone script that fetches NIP-99 (Kind 30402) product listings from
 * public Nostr relays and prints structured ProductData objects.
 *
 * Runs entirely outside Next.js — no Postgres, no auth, no browser APIs.
 *
 * Usage:
 *   npm run fetch           → console table + field analysis; saves to out/
 *   npm run fetch:json      → raw JSON to stdout; saves to out/
 *   npx tsx src/fetch-live.ts
 *
 * Output files (always written after a successful fetch):
 *   out/output.txt          → human-readable listing table + field analysis
 *   out/products.json       → full ProductData array (JSON)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NostrManager } from "./nostr-manager.js";
import { parseTags, type ProductData } from "./product-parser-functions.js";

// ─── Configuration ────────────────────────────────────────────────────────────

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, "..", "out");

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

function truncate(str: string, len = 60): string {
  return str.length > len ? str.slice(0, len - 3) + "..." : str;
}

/** Ensure the out/ directory exists */
function ensureOutDir(): void {
  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }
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
    rawEvent: undefined, // omit raw event — it duplicates all the parsed fields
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

/**
 * Build the human-readable field presence analysis as a string.
 * Returns the full block so it can be both printed and saved.
 */
function buildFieldAnalysis(products: ProductData[]): string {
  const lines: string[] = [];

  lines.push("");
  lines.push("─────────────────────────────────────────────────────");
  lines.push(`  FIELD PRESENCE ANALYSIS  (sample: ${products.length} listings)`);
  lines.push("─────────────────────────────────────────────────────");

  // Core fields — always expected
  const coreFields: FieldName[] = [
    "id", "pubkey", "createdAt", "d",
    "title", "summary", "price", "currency",
  ];
  lines.push("\n  Core fields (protocol-mandatory or form-required):");
  for (const field of coreFields) {
    const count = products.filter((p) => {
      const v = p[field];
      return v !== undefined && v !== "" && v !== 0;
    }).length;
    const pct = Math.round((count / products.length) * 100);
    const bar =
      "█".repeat(Math.round(pct / 5)) +
      "░".repeat(20 - Math.round(pct / 5));
    lines.push(`    ${field.padEnd(18)} ${bar} ${String(pct).padStart(3)}% (${count}/${products.length})`);
  }

  lines.push("\n  Optional fields (how often they appear on live listings):");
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

  results.sort((a, b) => b.pct - a.pct);

  for (const { field, count, pct } of results) {
    const bar =
      "█".repeat(Math.round(pct / 5)) +
      "░".repeat(20 - Math.round(pct / 5));
    lines.push(`    ${field.padEnd(18)} ${bar} ${String(pct).padStart(3)}% (${count}/${products.length})`);
  }
  lines.push("─────────────────────────────────────────────────────\n");

  return lines.join("\n");
}

/**
 * Build the full human-readable listing table as a string.
 */
function buildListingTable(products: ProductData[], fetchedCount: number, elapsedMs: number): string {
  const lines: string[] = [];
  const ts = new Date().toISOString();

  lines.push(`Shopstr NIP-99 Standalone Fetch`);
  lines.push(`Run at  : ${ts}`);
  lines.push(`Relays  : ${RELAYS.join(", ")}`);
  lines.push(`Filter  : kinds=[30402], limit=${FETCH_LIMIT}`);
  lines.push(`Timeout : ${FETCH_TIMEOUT_MS / 1000}s`);
  lines.push(`Mode    : READ-ONLY (writable: false)`);
  lines.push(``);
  lines.push(`Fetched ${fetchedCount} raw events in ${elapsedMs}ms`);
  lines.push(`Parsed  : ${products.length} valid ProductData objects`);
  lines.push(``);
  lines.push("─────────────────────────────────────────────────────");
  lines.push("  SAMPLE LISTINGS");
  lines.push("─────────────────────────────────────────────────────");

  const sample = products.slice(0, 10);
  for (let i = 0; i < sample.length; i++) {
    const p = sample[i]!;
    lines.push(``);
    lines.push(`  [${i + 1}] ${p.title || "(no title)"}`);
    lines.push(`      id        : ${p.id}`);
    lines.push(`      pubkey    : ${p.pubkey}`);
    lines.push(`      price     : ${p.price} ${p.currency || "?"}`);
    lines.push(`      shipping  : ${p.shippingType ?? "not set"}`);
    lines.push(`      location  : ${p.location || "not set"}`);
    lines.push(`      images    : ${p.images.length}`);
    lines.push(`      categories: ${p.categories.join(", ") || "none"}`);
    lines.push(`      summary   : ${truncate(p.summary || "(no summary)")}`);
    if (p.sizes?.length)   lines.push(`      sizes     : ${p.sizes.join(", ")}`);
    if (p.volumes?.length) lines.push(`      volumes   : ${p.volumes.join(", ")}`);
    if (p.weights?.length) lines.push(`      weights   : ${p.weights.join(", ")}`);
  }
  if (products.length > 10) {
    lines.push(`\n  ... and ${products.length - 10} more listings (see out/products.json for full data)`);
  }

  lines.push(buildFieldAnalysis(products));
  return lines.join("\n");
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const jsonMode = process.argv.includes("--json");

  // Suppress relay connection timeout noise that fires after manager.close()
  process.on("unhandledRejection", (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    if (msg.includes("connection timed out") || msg.includes("closed")) return;
    console.error("Unexpected unhandled rejection:", reason);
    process.exit(1);
  });

  if (!jsonMode) {
    console.log("Connecting to relays...");
  }

  const manager = new NostrManager(RELAYS, {
    readable: true,
    writable: false,
    connectionTimeout: 5_000,
    keepAliveTime: 30_000,
    gcInterval: 30_000,
  });

  let rawEvents: Awaited<ReturnType<typeof manager.fetch>> = [];
  let elapsedMs = 0;

  try {
    const start = Date.now();
    rawEvents = await manager.fetch(
      [{ kinds: [30402], limit: FETCH_LIMIT }],
      {},
      undefined
    );
    elapsedMs = Date.now() - start;
  } catch (err) {
    console.error("Fetch failed:", err instanceof Error ? err.message : err);
    manager.close();
    process.exit(1);
  }

  // Parse — parseTags returns undefined for malformed events
  const products: ProductData[] = rawEvents
    .filter((e) => e.kind === 30402)
    .map((e) => parseTags(e))
    .filter((p): p is ProductData => p !== undefined);

  manager.close();
  setTimeout(() => process.exit(0), 300).unref();

  // ── Ensure out/ directory exists ──
  ensureOutDir();

  // ── Always write out/products.json ──
  const jsonContent = JSON.stringify(products.map(serializeProduct), null, 2);
  const jsonPath = path.join(OUT_DIR, "products.json");
  fs.writeFileSync(jsonPath, jsonContent, "utf-8");

  if (jsonMode) {
    // JSON mode: pipe-friendly stdout output
    console.log(jsonContent);
    console.error(`\nSaved ${products.length} products → ${jsonPath}`);
    return;
  }

  // ── Human-readable mode ──
  if (products.length === 0) {
    console.log("No valid products parsed.");
    return;
  }

  const humanContent = buildListingTable(products, rawEvents.length, elapsedMs);

  // Print to console
  console.log(humanContent);

  // Save to out/output.txt
  const txtPath = path.join(OUT_DIR, "output.txt");
  fs.writeFileSync(txtPath, humanContent, "utf-8");

  console.log(`\nSaved to:`);
  console.log(`  ${txtPath}`);
  console.log(`  ${jsonPath}`);
}

main().catch((err) => {
  console.error("Unhandled error:", err);
  process.exit(1);
});
