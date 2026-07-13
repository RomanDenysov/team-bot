/**
 * Deterministic identity normalization for entity dedupe keys.
 * Supports Unicode text, dates, and canonical identifiers.
 */

import { slugify } from "transliteration";

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DOTTED_DATE_PATTERN = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const WHITESPACE = /\s+/g;

const IDENTITY_SLUG_OPTIONS = {
  lowercase: true,
  separator: "-",
} as const;

/** Normalize free-text identity values for stable slug keys. */
export function normalizeIdentityText(value: string): string {
  const trimmed = value.normalize("NFKC").trim();
  if (!trimmed) {
    return "";
  }

  return slugify(trimmed, IDENTITY_SLUG_OPTIONS);
}

/** Parse common date forms into ISO date (YYYY-MM-DD) when possible. */
export function normalizeIsoDate(value: string): string | null {
  const trimmed = value.trim();

  const isoMatch = ISO_DATE_PATTERN.exec(trimmed);
  if (isoMatch) {
    return trimmed;
  }

  const dotted = DOTTED_DATE_PATTERN.exec(trimmed);
  if (dotted) {
    const [, day, month, year] = dotted;
    if (!(day && month && year)) {
      return null;
    }
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }

  return null;
}

/** Normalize store/product identifiers to lowercase canonical form. */
export function normalizeCanonicalId(value: string): string {
  return value.normalize("NFKC").trim().toLowerCase().replace(WHITESPACE, "-");
}
