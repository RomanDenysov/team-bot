import type { EmbeddingPort } from "@repo/core/ports";
import { BGE_M3_MODEL, createTransformersEmbedding } from "@repo/embeddings";
import {
  ensureModelCacheDir,
  resolveModelCacheDir,
} from "@repo/embeddings/cache-dir";
import { env } from "./env";

let embedding: EmbeddingPort | undefined;
let modelCacheDir: string | undefined;
let warmupPromise: Promise<void> | undefined;
let warmupState: "cold" | "warming" | "ready" | "error" = "cold";
let warmupError: string | undefined;

/**
 * Returns the shared embedding adapter used by message-processing pipelines.
 */
export function getModelCacheDir(): string {
  modelCacheDir ??= resolveModelCacheDir({
    modelCacheDir: env.MODEL_CACHE_DIR,
    railwayVolumeMountPath: env.RAILWAY_VOLUME_MOUNT_PATH,
  });

  return modelCacheDir;
}

export function getEmbeddingWarmState(): {
  state: "cold" | "warming" | "ready" | "error";
  error?: string;
} {
  return warmupError
    ? { state: warmupState, error: warmupError }
    : { state: warmupState };
}

export function getEmbedding(): EmbeddingPort {
  if (embedding) {
    return embedding;
  }

  const cacheDir = getModelCacheDir();
  ensureModelCacheDir(cacheDir);

  embedding = createTransformersEmbedding({ cacheDir });

  return embedding;
}

export function warmupEmbedding(): Promise<void> {
  if (warmupPromise) {
    return warmupPromise;
  }

  warmupState = "warming";
  const startedAt = Date.now();
  console.info("[embedding] warmup starting", {
    model: BGE_M3_MODEL,
    cacheDir: getModelCacheDir(),
  });

  warmupPromise = getEmbedding()
    .embed(["warmup"])
    .then(() => {
      warmupState = "ready";
      console.info("[embedding] warmup ready", {
        model: BGE_M3_MODEL,
        durationMs: Date.now() - startedAt,
      });
    })
    .catch((error) => {
      warmupState = "error";
      warmupError = error instanceof Error ? error.message : "warmup failed";
      console.error("[embedding] warmup failed", {
        model: BGE_M3_MODEL,
        durationMs: Date.now() - startedAt,
        error: warmupError,
      });
      throw error;
    });

  return warmupPromise;
}
