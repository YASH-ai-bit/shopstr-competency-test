/**
 * Extracted from utils/parsers/product-tag-helpers.ts in the shopstr repo.
 * Handles parsing the ["shipping", type, cost, currency] tag format.
 *
 * Key design decisions preserved from the original:
 *   - Only the modern 4-element shipping tag is accepted; legacy 1/2-element
 *     formats are intentionally rejected (silent skip).
 *   - "Last valid wins" when multiple shipping tags appear on one event.
 *   - SHIPPING_OPTIONS acts as the allowlist — unknown shipping types are dropped.
 */

import { SHIPPING_OPTIONS, ShippingOptionsType } from "./static-variables.js";

export type ParsedShippingTag = {
  shippingType: ShippingOptionsType;
  shippingCost: number;
};

export function parseShippingTag(tag?: string[]): ParsedShippingTag | undefined {
  // Only the modern 4-element format is accepted:
  // ["shipping", "Free", "0", "sats"]
  if (!tag || tag[0] !== "shipping" || tag.length !== 4) {
    return;
  }

  const [, shippingType, rawShippingCost, shippingCurrency] = tag;

  if (
    !shippingType ||
    !shippingCurrency ||
    !SHIPPING_OPTIONS.includes(shippingType as ShippingOptionsType)
  ) {
    return;
  }

  if (rawShippingCost == null || !String(rawShippingCost).trim()) {
    return;
  }

  const shippingCost = Number(rawShippingCost);
  if (!Number.isFinite(shippingCost) || shippingCost < 0) {
    return;
  }

  return {
    shippingType: shippingType as ShippingOptionsType,
    shippingCost,
  };
}

export function parseShippingFromTags(
  tags: string[][]
): ParsedShippingTag | undefined {
  let parsedShipping: ParsedShippingTag | undefined;
  for (const tag of tags) {
    if (tag[0] !== "shipping") continue;
    const parsed = parseShippingTag(tag);
    if (parsed) {
      parsedShipping = parsed; // last valid wins
    }
  }
  return parsedShipping;
}

export function getEffectiveShippingCost(
  shippingType?: string,
  shippingCost?: number
): number | null {
  if (!shippingType) return null;
  if (
    shippingType === "Free" ||
    shippingType === "Free/Pickup" ||
    shippingType === "Pickup" ||
    shippingType === "N/A"
  ) {
    return 0;
  }
  if (
    typeof shippingCost !== "number" ||
    !Number.isFinite(shippingCost) ||
    shippingCost < 0
  ) {
    return null;
  }
  return shippingCost;
}
