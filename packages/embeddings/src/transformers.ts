import { type DataType, pipeline } from "@huggingface/transformers";
import type { EmbeddingPort } from "@repo/core/ports";

export const BGE_M3_MODEL = "Xenova/bge-m3";
export const BGE_M3_DIMENSIONS = 1024;
export const BGE_M3_DTYPE: DataType = "q8";

const FEATURE_EXTRACTION_TASK = "feature-extraction";

interface EmbeddingTensor {
  tolist(): unknown;
}

export type FeatureExtractionRunner = (
  texts: string[],
  options: { normalize: true; pooling: "cls" }
) => Promise<EmbeddingTensor>;

export type FeatureExtractionFactory = (
  model: string,
  options: { cache_dir?: string; dtype: DataType }
) => Promise<FeatureExtractionRunner>;

export interface TransformersEmbeddingOptions {
  cacheDir?: string;
  dimensions?: number;
  dtype?: DataType;
  model?: string;
}

interface TransformersEmbeddingConfig {
  cacheDir?: string;
  dimensions: number;
  dtype: DataType;
  model: string;
}

/**
 * Creates a multilingual embedding adapter running locally with Transformers.js.
 */
export function createTransformersEmbedding(
  options: TransformersEmbeddingOptions = {}
): EmbeddingPort {
  return createTransformersEmbeddingFromFactory(
    (model, pipelineOptions) =>
      pipeline(FEATURE_EXTRACTION_TASK, model, pipelineOptions),
    options
  );
}

/**
 * Creates the local adapter with an injected pipeline factory for tests.
 */
export function createTransformersEmbeddingFromFactory(
  factory: FeatureExtractionFactory,
  options: TransformersEmbeddingOptions = {}
): EmbeddingPort {
  const config: TransformersEmbeddingConfig = {
    cacheDir: options.cacheDir,
    dimensions: options.dimensions ?? BGE_M3_DIMENSIONS,
    dtype: options.dtype ?? BGE_M3_DTYPE,
    model: options.model ?? BGE_M3_MODEL,
  };

  if (!Number.isInteger(config.dimensions) || config.dimensions <= 0) {
    throw new Error("Embedding dimensions must be a positive integer");
  }

  let runnerPromise: Promise<FeatureExtractionRunner> | undefined;

  async function getRunner(): Promise<FeatureExtractionRunner> {
    if (!runnerPromise) {
      const loadStartedAt = Date.now();
      console.info("[embedding] model load starting", {
        model: config.model,
        cacheDir: config.cacheDir,
      });
      runnerPromise = factory(config.model, {
        cache_dir: config.cacheDir,
        dtype: config.dtype,
      })
        .then((runner) => {
          console.info("[embedding] model load ready", {
            model: config.model,
            durationMs: Date.now() - loadStartedAt,
          });
          return runner;
        })
        .catch((error) => {
          console.error("[embedding] model load failed", {
            model: config.model,
            durationMs: Date.now() - loadStartedAt,
            error: error instanceof Error ? error.message : String(error),
          });
          runnerPromise = undefined;
          throw error;
        });
    }

    try {
      return await runnerPromise;
    } catch (error) {
      runnerPromise = undefined;
      throw error;
    }
  }

  return {
    dimensions: config.dimensions,
    async embed(texts) {
      validateTexts(texts);

      if (texts.length === 0) {
        return [];
      }

      const startedAt = Date.now();
      console.info("[embedding] embed starting", {
        model: config.model,
        count: texts.length,
      });

      let output: EmbeddingTensor;
      try {
        const runner = await getRunner();
        output = await runner(texts, {
          normalize: true,
          pooling: "cls",
        });
        console.info("[embedding] embed ready", {
          model: config.model,
          count: texts.length,
          dimensions: config.dimensions,
          durationMs: Date.now() - startedAt,
        });
      } catch (error) {
        console.error("[embedding] embed failed", {
          model: config.model,
          count: texts.length,
          durationMs: Date.now() - startedAt,
          error: error instanceof Error ? error.message : String(error),
        });
        throw new Error(`Local embedding failed for ${config.model}`, {
          cause: error,
        });
      }

      return parseEmbeddingOutput(output.tolist(), texts.length, config);
    },
  };
}

function validateTexts(texts: string[]): void {
  const invalidIndex = texts.findIndex((text) => text.trim().length === 0);

  if (invalidIndex !== -1) {
    throw new Error(`Embedding input at index ${invalidIndex} is empty`);
  }
}

function parseEmbeddingOutput(
  output: unknown,
  expectedCount: number,
  config: TransformersEmbeddingConfig
): number[][] {
  if (!(Array.isArray(output) && output.every(isVector))) {
    throw new Error("Transformers.js returned invalid pooled embeddings");
  }

  if (output.length !== expectedCount) {
    throw new Error(
      `Expected ${expectedCount} embeddings from ${config.model}, received ${output.length}`
    );
  }

  for (const [index, vector] of output.entries()) {
    if (vector.length !== config.dimensions) {
      throw new Error(
        `Embedding ${index} from ${config.model} has ${vector.length} dimensions; expected ${config.dimensions}`
      );
    }
  }

  return output;
}

function isVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}
