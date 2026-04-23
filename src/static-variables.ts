/**
 * Extracted from utils/STATIC-VARIABLES.ts in the shopstr repo.
 * Only the shipping-related constants are needed by the parser.
 */

export type ShippingOptionsType =
  | "N/A"
  | "Free"
  | "Pickup"
  | "Free/Pickup"
  | "Added Cost";

export const SHIPPING_OPTIONS: ShippingOptionsType[] = [
  "N/A",
  "Free",
  "Pickup",
  "Free/Pickup",
  "Added Cost",
];

/**
 * Full category list for reference — used in field analysis reporting.
 */
export const CATEGORIES = [
  "Digital",
  "Physical",
  "Services",
  "Resale",
  "Exchange",
  "Swap",
  "Clothing",
  "Shoes",
  "Accessories",
  "Electronics",
  "Collectibles",
  "Entertainment",
  "Books",
  "Pets",
  "Sports",
  "Tickets",
  "Fitness",
  "Art",
  "Crafts",
  "Home",
  "Office",
  "Food",
  "Miscellaneous",
];
