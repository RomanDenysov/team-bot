import { describe, expect, test } from "bun:test";
import { DEFAULT_MODEL_CACHE_DIR, resolveModelCacheDir } from "./cache-dir";

describe("resolveModelCacheDir", () => {
  test("prefers an explicit MODEL_CACHE_DIR override", () => {
    expect(
      resolveModelCacheDir({
        modelCacheDir: "/custom/cache",
        railwayVolumeMountPath: "/data/models",
      })
    ).toBe("/custom/cache");
  });

  test("uses the Railway volume mount path when no override is set", () => {
    expect(
      resolveModelCacheDir({
        railwayVolumeMountPath: "/data/models",
      })
    ).toBe("/data/models");
  });

  test("falls back to the local default cache directory", () => {
    expect(resolveModelCacheDir()).toBe(DEFAULT_MODEL_CACHE_DIR);
  });
});
