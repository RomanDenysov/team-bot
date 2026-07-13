# Server

Bun + Hono API for the team bot.

## Local development

```sh
bun install
bun run dev
```

Open http://localhost:3000

Embeddings run locally with Transformers.js (`Xenova/bge-m3`). On first use, the model is downloaded into `.cache/transformers`.

## Railway deployment

Set the service root directory to `apps/server`.

### Persistent model cache

Without a volume, Railway's filesystem is ephemeral and the ~568 MB ONNX model is re-downloaded after each deploy or cold start.

1. In the Railway service, add a **Volume**
2. Mount it at `/data/models`
3. Attach the volume to the server service

Railway injects `RAILWAY_VOLUME_MOUNT_PATH=/data/models` at runtime. The server uses that path automatically for Transformers.js model caching.

You can verify the mount from `/health`:

```json
{
  "embeddings": "local",
  "modelCacheDir": "/data/models"
}
```

Optional override:

```sh
MODEL_CACHE_DIR=/data/models
```

Only use this if you need a custom path. Do not manually set `RAILWAY_VOLUME_MOUNT_PATH` in Railway variables.
