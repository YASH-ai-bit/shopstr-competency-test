/**
 * Extracted from utils/parsers/product-parser-functions.ts in the shopstr repo.
 *
 * KEY CHANGE vs the original:
 *   The original imports `calculateTotalCost` from a React component file
 *   (@/components/utility-components/display-monetary-info). That import drags
 *   in React and browser-only code, making it unusable outside of Next.js.
 *
 *   Here we inline the calculation directly:
 *     totalCost = price + shippingCost (only when shippingType === "Added Cost")
 *   This is functionally identical because all other shipping types (Free,
 *   Pickup, Free/Pickup, N/A) carry zero additional cost.
 *
 * Every other tag-parsing logic is preserved verbatim from the original.
 */

import { Event } from "nostr-tools";
import { ShippingOptionsType } from "./static-variables.js";
import { parseShippingTag } from "./product-tag-helpers.js";

// Re-export the NostrEvent type so callers don't need to import nostr-tools directly
export type NostrEvent = Event;

export type ProductData = {
  id: string;
  pubkey: string;
  createdAt: number;
  title: string;
  summary: string;
  publishedAt: string;
  images: string[];
  categories: string[];
  location: string;
  price: number;
  currency: string;
  shippingType?: ShippingOptionsType;
  shippingCost?: number;
  totalCost: number;
  d?: string;
  contentWarning?: boolean;
  quantity?: number;
  sizes?: string[];
  sizeQuantities?: Map<string, number>;
  volumes?: string[];
  volumePrices?: Map<string, number>;
  weights?: string[];
  weightPrices?: Map<string, number>;
  condition?: string;
  status?: string;
  selectedSize?: string;
  selectedQuantity?: number;
  selectedVolume?: string;
  volumePrice?: number;
  selectedWeight?: string;
  weightPrice?: number;
  bulkPrices?: Map<number, number>;
  selectedBulkOption?: number;
  bulkPrice?: number;
  required?: string;
  restrictions?: string;
  pickupLocations?: string[];
  expiration?: number;
  rawEvent?: NostrEvent;
};

/**
 * Inline replacement for calculateTotalCost() from the React component file.
 * Shipping only adds to the price when type is "Added Cost".
 */
function calculateTotalCost(data: Pick<ProductData, "price" | "shippingType" | "shippingCost">): number {
  if (data.shippingType === "Added Cost" && typeof data.shippingCost === "number") {
    return data.price + data.shippingCost;
  }
  return data.price;
}

/**
 * Canonical NIP-99 tag parser.
 * Converts a raw Kind 30402 NostrEvent into a structured ProductData object.
 *
 * Extracted verbatim from utils/parsers/product-parser-functions.ts — only
 * the import of calculateTotalCost has been replaced with the inline version above.
 */
export const parseTags = (productEvent: NostrEvent): ProductData | undefined => {
  const parsedData: ProductData = {
    id: "",
    pubkey: "",
    createdAt: 0,
    title: "",
    summary: "",
    publishedAt: "",
    images: [],
    categories: [],
    location: "",
    price: 0,
    currency: "",
    totalCost: 0,
    rawEvent: productEvent,
  };

  parsedData.pubkey = productEvent.pubkey;
  parsedData.id = productEvent.id;
  parsedData.createdAt = productEvent.created_at;

  const tags = productEvent.tags;
  if (tags === undefined) return undefined;

  tags.forEach((tag) => {
    const [key, ...values] = tag;
    switch (key) {
      case "title":
        parsedData.title = values[0]!;
        break;
      case "summary":
        parsedData.summary = values[0]!;
        break;
      case "published_at":
        parsedData.publishedAt = values[0]!;
        break;
      case "image":
        if (parsedData.images === undefined) parsedData.images = [];
        parsedData.images.push(values[0]!);
        break;
      case "t":
        if (parsedData.categories === undefined) parsedData.categories = [];
        parsedData.categories.push(values[0]!);
        break;
      case "location":
        parsedData.location = values[0]!;
        break;
      case "price": {
        const [amount, currency] = values;
        parsedData.price = Number(amount);
        parsedData.currency = currency!;
        break;
      }
      case "shipping": {
        const parsedShipping = parseShippingTag(tag);
        if (parsedShipping) {
          parsedData.shippingType = parsedShipping.shippingType;
          parsedData.shippingCost = parsedShipping.shippingCost;
        }
        break;
      }
      case "d":
        parsedData.d = values[0];
        break;
      case "content-warning":
        parsedData.contentWarning = true;
        break;
      case "L": {
        const LValue = values[0];
        if (LValue === "content-warning") parsedData.contentWarning = true;
        break;
      }
      case "l": {
        const lValue = values[1];
        if (lValue === "content-warning") parsedData.contentWarning = true;
        break;
      }
      case "quantity":
        parsedData.quantity = Number(values[0]);
        break;
      case "size": {
        const [size, quantity] = values;
        if (parsedData.sizes === undefined) parsedData.sizes = [];
        parsedData.sizes.push(size!);
        if (parsedData.sizeQuantities === undefined)
          parsedData.sizeQuantities = new Map<string, number>();
        parsedData.sizeQuantities.set(size!, Number(quantity));
        break;
      }
      case "volume":
        if (!parsedData.volumes) {
          parsedData.volumes = [];
          parsedData.volumePrices = new Map<string, number>();
        }
        if (values[0]) {
          parsedData.volumes.push(values[0]);
          if (values[1]) parsedData.volumePrices!.set(values[0], parseFloat(values[1]));
        }
        break;
      case "weight":
        if (!parsedData.weights) {
          parsedData.weights = [];
          parsedData.weightPrices = new Map<string, number>();
        }
        if (values[0]) {
          parsedData.weights.push(values[0]);
          if (values[1]) parsedData.weightPrices!.set(values[0], parseFloat(values[1]));
        }
        break;
      case "bulk":
        if (!parsedData.bulkPrices) parsedData.bulkPrices = new Map<number, number>();
        if (values[0] && values[1]) {
          parsedData.bulkPrices.set(parseInt(values[0]), parseFloat(values[1]));
        }
        break;
      case "condition":
        parsedData.condition = values[0];
        break;
      case "status":
        parsedData.status = values[0];
        break;
      case "required":
        parsedData.required = values[0];
        break;
      case "restrictions":
        parsedData.restrictions = values[0];
        break;
      case "pickup_location":
        if (parsedData.pickupLocations === undefined) parsedData.pickupLocations = [];
        parsedData.pickupLocations.push(values[0]!);
        break;
      case "valid_until":
        parsedData.expiration = Number(values[0]);
        break;
      default:
        break;
    }
  });

  // Inline totalCost — replaces calculateTotalCost() from the React component
  parsedData.totalCost = calculateTotalCost(parsedData);

  return parsedData;
};

export default parseTags;
