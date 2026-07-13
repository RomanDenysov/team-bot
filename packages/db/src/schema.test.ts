import { describe, expect, test } from "bun:test";
import { EMBEDDING_DIMENSIONS } from "./schema";

describe("schema constants", () => {
  test("uses bge-m3 embedding dimensions", () => {
    expect(EMBEDDING_DIMENSIONS).toBe(1024);
  });
});
