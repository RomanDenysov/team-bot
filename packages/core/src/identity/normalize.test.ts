import { describe, expect, test } from "bun:test";
import {
  normalizeCanonicalId,
  normalizeIdentityText,
  normalizeIsoDate,
} from "./normalize";

describe("normalizeIdentityText", () => {
  test("transliterates Cyrillic item names", () => {
    expect(normalizeIdentityText("Багеты")).toBe("bagety");
    expect(normalizeIdentityText("багетов")).toBe("bagetov");
  });

  test("normalizes punctuation and casing", () => {
    expect(normalizeIdentityText("  Latte!!! ")).toBe("latte");
  });
});

describe("normalizeIsoDate", () => {
  test("parses dotted EU dates", () => {
    expect(normalizeIsoDate("14.07.2026")).toBe("2026-07-14");
  });
});

describe("normalizeCanonicalId", () => {
  test("canonicalizes store ids", () => {
    expect(normalizeCanonicalId("Прешов Center")).toBe("прешов-center");
  });
});
