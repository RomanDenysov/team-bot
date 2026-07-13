import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export const DEFAULT_MODEL_CACHE_DIR = ".cache/transformers";

export interface ModelCacheDirOptions {
  /** Explicit override, e.g. MODEL_CACHE_DIR */
  modelCacheDir?: string;
  /** Railway injects this when a volume is attached to the service */
  railwayVolumeMountPath?: string;
}

/**
 * Resolves where Transformers.js should store downloaded ONNX weights.
 *
 * Priority:
 * 1. MODEL_CACHE_DIR (explicit override)
 * 2. RAILWAY_VOLUME_MOUNT_PATH (Railway persistent volume)
 * 3. local default (.cache/transformers)
 */
export function resolveModelCacheDir(
  options: ModelCacheDirOptions = {}
): string {
  const explicit = options.modelCacheDir?.trim();
  if (explicit) {
    return explicit;
  }

  const railway = options.railwayVolumeMountPath?.trim();
  if (railway) {
    return railway;
  }

  return DEFAULT_MODEL_CACHE_DIR;
}

/** Creates the cache directory if it does not exist yet. */
export function ensureModelCacheDir(cacheDir: string): void {
  mkdirSync(resolve(cacheDir), { recursive: true });
}
