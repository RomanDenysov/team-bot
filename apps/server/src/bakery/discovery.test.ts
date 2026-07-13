import { describe, expect, test } from "bun:test";
import { evaluateBakeryShadowSample } from "../bakery/discovery";

describe("evaluateBakeryShadowSample", () => {
  test("computes non-zero correction rate when fields differ", () => {
    const metrics = evaluateBakeryShadowSample(
      [
        {
          product: "baguette",
          qty: 10,
          store: "north",
          date: "2026-07-14",
          recurring: false,
        },
      ],
      [
        {
          product: "baguette",
          qty: 15,
          store: "north",
          date: "2026-07-14",
          recurring: false,
        },
      ]
    );

    expect(metrics.correctionRate).toBeGreaterThan(0);
    expect(metrics.fieldPrecision.product).toBe(1);
  });
});
