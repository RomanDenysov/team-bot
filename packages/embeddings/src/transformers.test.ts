import { describe, expect, test } from "bun:test";
import {
  BGE_M3_DIMENSIONS,
  BGE_M3_DTYPE,
  BGE_M3_MODEL,
  createTransformersEmbeddingFromFactory,
  type FeatureExtractionFactory,
  type FeatureExtractionRunner,
} from "./transformers";

function makeVector(value: number): number[] {
  return Array.from({ length: BGE_M3_DIMENSIONS }, () => value);
}

describe("Transformers.js embedding adapter", () => {
  test("loads Xenova/bge-m3 once and embeds normalized batches", async () => {
    const factoryCalls: Parameters<FeatureExtractionFactory>[] = [];
    const runnerCalls: Parameters<FeatureExtractionRunner>[] = [];
    const vectors = [makeVector(0.1), makeVector(0.2)];
    const runner: FeatureExtractionRunner = (texts, options) => {
      runnerCalls.push([texts, options]);
      return Promise.resolve({ tolist: () => vectors });
    };
    const factory: FeatureExtractionFactory = (model, options) => {
      factoryCalls.push([model, options]);
      return Promise.resolve(runner);
    };
    const embedding = createTransformersEmbeddingFromFactory(factory);

    await expect(embedding.embed(["Hello", "Привіт"])).resolves.toEqual(
      vectors
    );
    await embedding.embed(["Bonjour", "Hola"]);

    expect(factoryCalls).toEqual([
      [BGE_M3_MODEL, { cache_dir: undefined, dtype: BGE_M3_DTYPE }],
    ]);
    expect(runnerCalls).toEqual([
      [["Hello", "Привіт"], { normalize: true, pooling: "cls" }],
      [["Bonjour", "Hola"], { normalize: true, pooling: "cls" }],
    ]);
    expect(embedding.dimensions).toBe(BGE_M3_DIMENSIONS);
  });

  test("does not load the model for an empty batch", async () => {
    let factoryCallCount = 0;
    const factory: FeatureExtractionFactory = () => {
      factoryCallCount += 1;
      return Promise.reject(new Error("Unexpected model load"));
    };
    const embedding = createTransformersEmbeddingFromFactory(factory);

    await expect(embedding.embed([])).resolves.toEqual([]);
    expect(factoryCallCount).toBe(0);
  });

  test("rejects blank input before loading the model", async () => {
    const factory: FeatureExtractionFactory = () =>
      Promise.reject(new Error("Unexpected model load"));
    const embedding = createTransformersEmbeddingFromFactory(factory);

    await expect(embedding.embed([" "])).rejects.toThrow(
      "Embedding input at index 0 is empty"
    );
  });

  test("rejects vectors that do not match the configured dimensions", async () => {
    const runner: FeatureExtractionRunner = () =>
      Promise.resolve({ tolist: () => [[0.1, 0.2]] });
    const factory: FeatureExtractionFactory = () => Promise.resolve(runner);
    const embedding = createTransformersEmbeddingFromFactory(factory);

    await expect(embedding.embed(["Hello"])).rejects.toThrow(
      `has 2 dimensions; expected ${BGE_M3_DIMENSIONS}`
    );
  });

  test("retries model initialization after a failed load", async () => {
    const vector = makeVector(0.1);
    const runner: FeatureExtractionRunner = () =>
      Promise.resolve({ tolist: () => [vector] });
    let factoryCallCount = 0;
    const factory: FeatureExtractionFactory = () => {
      factoryCallCount += 1;
      return factoryCallCount === 1
        ? Promise.reject(new Error("Download interrupted"))
        : Promise.resolve(runner);
    };
    const embedding = createTransformersEmbeddingFromFactory(factory);

    await expect(embedding.embed(["Hello"])).rejects.toThrow(
      `Local embedding failed for ${BGE_M3_MODEL}`
    );
    await expect(embedding.embed(["Hello"])).resolves.toEqual([vector]);
    expect(factoryCallCount).toBe(2);
  });
});
