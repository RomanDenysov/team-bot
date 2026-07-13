---
name: team-bot-roadmap
overview: Reconcile the roadmap with the actual repository, stabilize the data model, then deliver one Telegram-to-entity vertical slice before adding memory quality, generic schemas, dashboard, and bakery-specific behavior.
todos:
  - id: stabilize-foundation
    content: Make migrations, chunk indexing, entity identity, exports, tests, and CI reproducible
    status: completed
  - id: telegram-vertical-slice
    content: Wire Telegram, deterministic routing, OpenRouter, composition root, shopping-list extraction, and /list
    status: completed
  - id: debounced-memory
    content: Add Redis silence debounce and asynchronous idempotent chunk indexing
    status: completed
  - id: generic-extraction
    content: Implement schema-driven validated extraction and prove it with a second schema
    status: completed
  - id: dashboard-operations
    content: Add oRPC/realtime APIs, dashboard, corrections, logs, and readiness checks
    status: completed
  - id: bakery-rollout
    content: Validate real chat/platform assumptions, then ship staged human-confirmed bakery orders
    status: completed
isProject: false
---

# TEAM-BOT-V1 Detailed Status and Implementation Roadmap

## 1. Executive assessment

The repository has a useful backend foundation, but it is not yet an integrated bot. The strongest parts are the domain model, tier-1 conversation grouping, entity reconciliation, Drizzle adapters, and local embedding adapter. The weakest parts are runtime composition, reproducible migrations, asynchronous indexing, transport adapters, schema-driven extraction, and delivery gates.

Approximate readiness by layer:

- Domain model and ports: 70%. The contracts are mostly present, but some roadmap names no longer match the code.
- Embeddings: 85%. The adapter and mocked tests are good; a committed live-model smoke test is missing.
- Persistence: 65%. The schema is substantial, but migrations and indexing idempotency are unsafe.
- Pipeline: 45%. The orchestration exists but is not exported, composed, or integration-tested.
- Telegram/server runtime: 10–15%. Only root and health routes exist.
- Extraction product loop: 25%. Reconciliation exists; extraction, validation, retries, and render-back do not.
- Dashboard and realtime: 0%. `apps/web` is still the starter.
- Delivery/operations: 30%. Local type/lint commands exist; CI, one-command tests, readiness checks, and migration verification do not.

## 2. Roadmap corrections

### Actually complete or close to complete

- Turborepo/Bun workspace structure.
- Core domain types and port interfaces in [`packages/core/src/domain/types.ts`](packages/core/src/domain/types.ts) and [`packages/core/src/ports/index.ts`](packages/core/src/ports/index.ts).
- Tier-1 grouping using replies, mentions, and same-author continuity in [`packages/core/src/flow/disentangle.ts`](packages/core/src/flow/disentangle.ts).
- Deterministic chunk splitting in [`packages/core/src/flow/chunking.ts`](packages/core/src/flow/chunking.ts).
- Create/update/cancel reconciliation logic in [`packages/core/src/flow/extraction.ts`](packages/core/src/flow/extraction.ts).
- bge-m3 adapter with q8, CLS pooling, normalized 1024-dimensional vectors.
- Drizzle schema for rooms, participants, messages, threads, chunks, and entities.
- Railway service configuration and persistent model-cache path.
- Composite `(roomId, externalMessageId)` uniqueness is already present in [`packages/db/src/schema.ts`](packages/db/src/schema.ts). This roadmap bug can be marked fixed after verifying the deployed database has the matching index.

### Implemented but not production-safe

- [`packages/core/src/flow/pipeline.ts`](packages/core/src/flow/pipeline.ts) has dedup, persistence, routing, indexing, retrieval, LLM, and reply steps, but it is not exported or called by the server.
- [`packages/db/src/indexing.ts`](packages/db/src/indexing.ts) embeds and inserts chunks, but repeated indexing can create duplicate and overlapping vectors.
- Entity keys are derived in code, but `slugify()` is ASCII-only. Cyrillic values become empty identity suffixes such as `order:`, causing collisions rather than reliable reconciliation.
- Retrieval returns active entities, but `contextToTexts()` omits them from LLM context.
- The server health endpoint checks whether `DATABASE_URL` exists, not whether the database or schema is usable.
- Current SQL files are repair deltas, not a fresh-install migration chain. They duplicate enum creation, omit pgvector/HNSW setup, and leave schema/migration mismatches.
- Core tests exist but are not included in a root `test` command or CI gate.

### Not implemented despite being marked done

- `RulesRouter`.
- `OpenRouterAdapter`.
- A server composition root.
- A `ProgressPort` implementation.
- A running pipeline endpoint.

### Not started from the TODO list

- Telegram adapter, webhook verification, update normalization, participant resolution, and send support.
- Silence-based buffer and compactor.
- Tier-2 orphan grouping.
- Schema-driven extraction and model-response validation.
- `/list` render-back.
- Second schema proving engine generality.
- oRPC, Upstash Realtime, and dashboard.
- Bakery-specific discovery and workflow.

### Architecture decisions to preserve

- Keep tasks as generic entities. Do not restore a separate tasks table or `TaskPort` unless a later external task integration requires a dedicated adapter.
- Store only a schema identifier/version in `RoomConfig`; keep executable Zod schemas, identity functions, and renderers in a server-side registry.
- Model output must never include or control `dedupeKey`.
- Redis TTL alone is not a debounce trigger. Use explicit due times and a worker; TTL is only cleanup protection.

## 3. Target architecture and flows

### 3.1 Incoming-message and response flow

```mermaid
flowchart LR
  telegram[TelegramWebhook] --> verify[VerifySecretAndShape]
  verify --> normalize[NormalizeTelegramUpdate]
  normalize --> resolve[ResolveRoomAndParticipant]
  resolve --> dedup[DeduplicateAndPersist]
  dedup --> route[RulesRouter]
  dedup --> schedule[ScheduleMemoryWork]
  route -->|ignore| accepted[ReturnAccepted]
  route -->|mentionReplyCommand| retrieve[EmbedQueryAndRetrieve]
  retrieve --> context[BuildContextWithEntities]
  context --> decide[RenderCommandOrCallOpenRouter]
  decide --> send[TelegramSend]
```

Rules:

- Every valid human message is persisted before classification.
- Noise is marked and excluded from memory.
- `summoned` rooms engage only for a bot mention, reply to bot, or command.
- The initial `ambient` implementation follows the same deterministic gate; a local ambient classifier remains deferred.
- Commands such as `/list` do not call the reasoning model.
- Normal ignored messages still feed the memory/extraction path asynchronously.

### 3.2 Silence-based memory flow

```mermaid
flowchart LR
  persisted[PersistedMessage] --> buffer[RedisProvisionalThreadBuffer]
  buffer --> deadline[UpdateQuietDeadline]
  deadline --> dueWorker[AuthenticatedDueWorker]
  dueWorker --> load[LoadBufferedAndReplyContext]
  load --> tier1[Tier1Disentangle]
  tier1 --> close[SelectQuietOrOversizeThreads]
  close --> concatenate[PlainConcatenation]
  concatenate --> chunks[DeterministicChunking]
  chunks --> embeddings[BatchEmbeddings]
  embeddings --> replace[AtomicThreadChunkReplacement]
  replace --> indexed[MarkMessagesIndexed]
```

Important detail: a raw message arrives before its final semantic thread is known. Start with a room/window buffer, derive provisional threads from deterministic edges, then maintain quiet deadlines per provisional thread. Busy rooms therefore do not require the entire room to become silent.

### 3.3 Extraction and reconciliation flow

```mermaid
flowchart LR
  closedThread[ClosedThreadTranscript] --> definition[LoadEntityDefinition]
  definition --> existing[LoadActiveEntities]
  existing --> structured[StructuredLLMExtraction]
  structured --> validate[ValidateWithZod]
  validate -->|invalidFirstTime| repair[LocalRepairRetry]
  repair --> validate
  validate -->|invalidSecondTime| review[HumanReviewQueue]
  validate -->|valid| keys[DeriveKeysInCode]
  keys --> reconcile[TransactionalCreateUpdateCancel]
  reconcile --> log[ActionLog]
  log --> render[AvailableToListAndDashboard]
```

The model proposes operations and values. Code validates values, supplies source message IDs, derives identity keys, checks conflicts, and applies state changes.

## 4. Phase 0 — Stabilize the foundation

### 4.1 Make database setup reproducible

Primary files:

- [`packages/db/src/schema.ts`](packages/db/src/schema.ts)
- [`packages/db/src/migrations/0001_thread_scoped_indexing.sql`](packages/db/src/migrations/0001_thread_scoped_indexing.sql)
- [`packages/db/src/migrations/0002_schema_fixes.sql`](packages/db/src/migrations/0002_schema_fixes.sql)
- [`packages/db/drizzle.config.ts`](packages/db/drizzle.config.ts)

Work:

1. Determine whether any shared environment has already applied `0001` or `0002`.
2. If databases are disposable, regenerate a clean baseline migration and remove the hand-written contradictory deltas.
3. If an existing database must be preserved, keep a fresh-install baseline for new environments and add one non-destructive repair migration for the existing schema.
4. Include `CREATE EXTENSION IF NOT EXISTS vector`, enums exactly once, every table, all foreign keys, the 1024-dimensional vector column, HNSW cosine index, and Drizzle migration journal metadata.
5. Add a unique index on `(conversation_thread_id, chunk_index)`.
6. Decide and enforce reply integrity: either add a self-reference from `messages.reply_to_message_id` or document why unresolved external replies may remain nullable.
7. Verify fresh migration, repeated migration, and schema drift checks against a temporary Postgres database.

Exit criteria:

- A fresh database can be created with `bun run db:migrate`.
- Running migrations twice is safe.
- `drizzle-kit` reports no unintended schema drift.
- pgvector and HNSW are available without manual console steps.

### 4.2 Make indexing idempotent

Primary files:

- [`packages/db/src/indexing.ts`](packages/db/src/indexing.ts)
- [`packages/db/src/recent-messages.ts`](packages/db/src/recent-messages.ts)
- [`packages/db/src/conversation-threads.ts`](packages/db/src/conversation-threads.ts)
- [`packages/core/src/flow/chunking.ts`](packages/core/src/flow/chunking.ts)

Work:

1. Load the complete known message set for a conversation thread, not only the latest unindexed messages plus one direct reply target.
2. Upsert the thread identity by `(roomId, rootMessageId)`.
3. Rebuild deterministic chunk indices from the complete thread text.
4. In one transaction or atomic batch, delete/replace previous chunks for that thread, insert the new chunk set, and mark included messages indexed.
5. Ensure a failed embedding or insert leaves prior chunks intact and messages eligible for retry.
6. Add retrieval deduplication by thread/message IDs as defense in depth.
7. Add integration tests for first index, repeated index, appended reply, partial failure, and concurrent calls.

Exit criteria:

- Reprocessing the same message window produces the same chunks and no additional rows.
- Extending a thread replaces stale vectors instead of accumulating overlapping vectors.
- A failed run can be retried without manual cleanup.

### 4.3 Define reliable entity identity

Primary files:

- [`packages/core/src/flow/extraction.ts`](packages/core/src/flow/extraction.ts)
- [`packages/core/src/flow/extraction.test.ts`](packages/core/src/flow/extraction.test.ts)
- [`packages/db/src/entities.ts`](packages/db/src/entities.ts)

Work:

1. Replace `TYPE_IDENTITY_FIELDS` plus ASCII slugging with entity-definition-driven identity rules.
2. Add Unicode normalization, whitespace/punctuation normalization, case folding, ISO date normalization, numeric quantity normalization where identity requires it, and canonical store/product IDs.
3. Keep mutable fields such as quantity out of identity. For a shopping item, identity should normally be canonical item name plus optional store/date scope, never quantity.
4. Reject empty derived identity components instead of producing keys such as `order:`.
5. Detect an update that changes identity to an already-used key and return a typed conflict.
6. Make reconciliation transactional and preserve source message IDs.
7. Test Cyrillic, accents, equivalent date forms, casing, punctuation, collision, update, cancel, and identity-changing updates.

Exit criteria:

- Equivalent human forms produce the same key.
- Distinct items do not collapse because they are non-Latin.
- “нет, багетов 15” can target the existing baguette entity while changing only quantity.

### 4.4 Establish repository verification

Primary files:

- [`package.json`](package.json)
- [`turbo.json`](turbo.json)
- [`packages/core/package.json`](packages/core/package.json)
- [`packages/embeddings/package.json`](packages/embeddings/package.json)
- [`apps/web/app/layout.tsx`](apps/web/app/layout.tsx)
- [`apps/docs/app/layout.tsx`](apps/docs/app/layout.tsx)

Work:

1. Export the pipeline from `@repo/core` and populate the empty core barrel.
2. Add package-level `test` scripts where tests exist and a root `turbo run test` delegate.
3. Register `test` in Turbo and keep implementation logic in package scripts.
4. Add pipeline tests with in-memory ports for duplicate, noise, ignore, engage, command, retrieval, LLM failure, and send failure paths.
5. Fix missing Next.js font assets or switch both starter apps to available fonts.
6. Resolve the server/web port collision; keep web on 3000 and use a distinct server port locally.
7. Add `apps/server/.env.example` without secrets.
8. Add CI gates for install-lockfile consistency, lint/check, types, unit tests, DB integration tests, and build.
9. Keep the real bge-m3 download test opt-in because of model size; run it in a dedicated smoke job or release check.

Exit criteria:

- One root verification command covers lint, types, tests, and build.
- CI reproduces local results.
- No package tests depend on undocumented manual directory changes.

## 5. Phase 1 — Real Telegram vertical slice

Goal: receive a real group message, persist it, route it deterministically, retrieve context, call OpenRouter only when engaged, and reply in Telegram.

### 5.1 Complete the missing adapters

Work:

1. Implement `RulesRouter` against existing `mentionsBot` and `isReplyToBot` fields.
2. Parse Telegram commands deterministically, including `/command@bot_username`.
3. Implement `OpenRouterAdapter` for `LLMPort` with configurable model, request timeout, abort support, explicit non-2xx errors, response-shape validation, and secret-safe logs.
4. Add a logging `ProgressPort`; realtime remains Phase 4.
5. Extend `StorePort` with participant resolution/upsert rather than accessing Drizzle directly from the Telegram adapter.
6. Add a server composition root that refuses to start in production when required dependencies are absent.

Likely server modules to create:

- `apps/server/src/adapters/rules-router.ts`
- `apps/server/src/adapters/openrouter.ts`
- `apps/server/src/adapters/progress.ts`
- `apps/server/src/composition.ts`

### 5.2 Implement Telegram normalization and transport

Work:

1. Add required env validation for bot token, webhook secret, bot username/ID, OpenRouter key/model, and database URL.
2. Verify `X-Telegram-Bot-Api-Secret-Token` before parsing or processing the body.
3. Accept only supported Telegram update types initially; record unsupported types without throwing retry loops.
4. Resolve/create a room from `(telegram, chat.id)`.
5. Resolve/create the sender participant from `(roomId, from.id)` and update display name safely.
6. Map Telegram message ID, text/caption, timestamp, reply target, mention entities, `mentionsBot`, and `isReplyToBot` into `IncomingMessage`.
7. Resolve `replyToMessageId` to the internal message ID when the target is known; keep it undefined when only the external target exists.
8. Handle edited messages explicitly: either update and invalidate the affected thread or mark edit support deferred. Do not silently treat edits as duplicates.
9. Implement `ChatPort.send()` using the Telegram Bot API and preserve in-thread reply behavior where available.
10. Register the BotFather webhook with privacy mode off and the configured secret.

### 5.3 Wire and verify the message pipeline

Work:

1. Add `POST /webhooks/telegram`.
2. Deduplicate and persist before heavy work.
3. For the MVP, process after persistence in the long-running Railway process and rely on Telegram retries plus DB dedup for transient failures.
4. Pre-warm embeddings or expose warmup state so the first mention does not unexpectedly time out.
5. Include active entities in constructed LLM context with clear delimiters, even before generic extraction is enabled.
6. Prevent duplicate replies when Telegram retries an already-processed update; persistence dedup alone is insufficient if the prior reply succeeded after state was saved.
7. Add contract fixtures for normal message, mention, reply-to-bot, command, duplicate, unsupported update, malformed body, and invalid secret.

Exit criteria:

- A real bot in a real group sees ordinary messages because privacy mode is off.
- An ordinary unmentioned message is persisted but causes no OpenRouter call.
- `@bot question` and reply-to-bot each produce exactly one response.
- A duplicate webhook produces no duplicate message or reply.

## 6. Phase 2 — Debounced memory and compaction

Goal: remove indexing embeddings from the webhook path and close topic-coherent threads after silence.

### 6.1 Add buffer contracts and storage

Work:

1. Add `BufferPort` methods for appending a message ID, updating a provisional thread deadline, claiming due work, acknowledging success, and releasing failed work.
2. Store IDs and metadata in Redis; keep canonical message content in Postgres.
3. Use versioned Redis keys scoped by room and provisional thread.
4. Maintain a sorted set of quiet deadlines. TTL protects abandoned keys but does not trigger compaction.
5. Use a lease/claim token so concurrent workers cannot compact the same thread.
6. Add configurable defaults for silence duration, maximum buffered messages/chars, lease duration, and retry backoff.

### 6.2 Build the compaction worker

Work:

1. Add an authenticated internal endpoint or Railway scheduled process that claims due entries.
2. Load buffered messages plus required reply context from Postgres.
3. Run tier-1 grouping and assign stable roots.
4. Close threads whose own last activity exceeds the silence threshold.
5. Force-close oversize threads as a safety valve while preserving paragraph/message boundaries.
6. Use plain concatenation only.
7. Chunk, batch-embed, and atomically replace thread chunks using Phase 0 indexing semantics.
8. On success, mark messages indexed and acknowledge the Redis work item.
9. On failure, release with bounded backoff; never discard the buffer merely because its TTL expired.
10. Keep a low-frequency broom for orphaned leases and missing deadlines.

### 6.3 Observe before tuning

Capture:

- Webhook persistence latency.
- Buffer age and size.
- Closure reason: silence, size, manual, broom.
- Number of tier-1 threads per window.
- Chunk count and characters.
- Embedding duration and failures.
- Retrieval score distribution.
- Reprocessing and lease-conflict counts.

Exit criteria:

- Webhook response latency does not include indexing embeddings.
- Messages become searchable after the configured quiet period.
- Repeated worker delivery does not duplicate chunks.
- Interleaved reply chains become separate chunks in deterministic fixtures.
- Busy chats eventually flush via per-thread silence or the size valve.

## 7. Phase 3 — Generic extraction and render-back

Goal: make current-state reconciliation the product core, beginning with a low-risk shopping list.

### 7.1 Add an entity-definition registry

Each registered definition should include:

- Stable schema ID and version.
- Entity type.
- Zod data schema.
- Allowed operations.
- Code-owned identity derivation.
- Human-readable renderer.
- Extraction prompt fragment.
- Stakes policy and retry/review behavior.

`RoomConfig` should reference enabled schema IDs/versions and room-specific options. It should not serialize executable validation or identity logic into JSON.

### 7.2 Implement `ExtractionPort`

Work:

1. Build a discriminated operation envelope for create/update/cancel.
2. Provide the model with the closed transcript and compact active-entity records including entity IDs.
3. Request structured JSON constrained by the same schema later used for validation.
4. Remove model-supplied keys and source IDs from the accepted shape.
5. Validate once; on failure, retry locally with validation errors and the original response.
6. After the second failure, write an action-log/review record instead of silently returning an empty list.
7. Derive source message IDs from the closed thread in code.
8. Derive identity keys through the selected entity definition.
9. Reconcile the whole operation batch transactionally.
10. Emit structured progress without logging sensitive full transcripts by default.

### 7.3 First schema: family shopping list

Initial shape:

- `item`: required canonicalizable string.
- `qty`: optional positive quantity represented as a structured amount/unit rather than an unparsed string where possible.
- Optional scope fields only if real usage needs them.

Behavior:

- “купи 10 багетов” creates one active item.
- “нет, багетов 15, ошиблась” updates quantity on that item.
- “багеты уже не нужны” cancels it.
- Repeating the original statement does not create a duplicate.
- `/list` renders active items without an LLM call.
- Empty list, invalid quantity, ambiguous target, and multiple similar items have explicit responses.

### 7.4 Second schema: project notes/tasks

Add a second definition with its own Zod schema, identity function, prompt fragment, and renderer. The pipeline and reconciliation engine must remain unchanged.

Only after the second schema passes should the engine be considered generic.

### 7.5 Tier-2 threading decision

Instrument tier-1 orphan rate first. Add model grouping only if real windows show meaningful topic mixing that reply/mention/author edges cannot resolve. Tier-2 receives only orphan candidates, not already-linked threads.

Exit criteria:

- Shopping-list create/update/cancel works in messy multilingual chat.
- Invalid model output never reaches the entities table.
- Two failed validations produce a review item, not silent data loss.
- The second schema requires registry/configuration changes only.
- `/list` and the second renderer are deterministic and model-free.

## 8. Phase 4 — Dashboard and operations

### 8.1 Server API

Add oRPC procedures for:

- Room list/detail and room configuration.
- Active/cancelled entities with filtering.
- Manual entity correction and cancellation with optimistic concurrency.
- Thread/chunk inspection for debugging.
- Action/progress logs and failed-review items.
- Retry/reprocess actions with authorization and audit records.

Keep DB implementation details out of `apps/web`; expose shared input/output contracts from a dedicated package or server contract export.

### 8.2 Realtime and progress

1. Persist important progress/action events first.
2. Publish live updates through Upstash Realtime as an acceleration layer, not the source of truth.
3. Scope channels by account/room and authorize subscriptions.
4. Redact secrets and full chat content from generic operational events.

### 8.3 Web dashboard

Replace the starter [`apps/web/app/page.tsx`](apps/web/app/page.tsx) with:

- Room list and status.
- Active/cancelled entity views.
- Entity edit/cancel forms with validation.
- Pipeline action timeline.
- Review queue for failed extraction.
- Thread/chunk debug view restricted to operators.

Use Server Components for initial reads and client components only for realtime updates and mutations.

### 8.4 Runtime readiness

Split health behavior:

- Liveness: process is running.
- Readiness: database reachable, expected schema revision present, required env configured.
- Embedding readiness: cache/model warm status reported separately so it does not falsely mark the process healthy.

Exit criteria:

- An operator can inspect a room and trace one message through persistence, compaction, extraction, and reconciliation.
- Manual corrections use the same validation and audit path as model operations.
- Realtime disconnect does not lose historical progress.

## 9. Phase 5 — Bakery discovery and guarded rollout

### 9.1 Discovery before implementation

1. Confirm the actual transport and whether bots can legally and technically access ordinary group messages.
2. Sample and anonymize representative chat windows.
3. Label corrections, implicit references such as “как обычно,” dates, stores, recurring orders, and interleaved topics.
4. Establish field-level accuracy requirements and the cost of each error type.
5. Stop and redesign transport assumptions if the real workflow is WhatsApp-only and cannot support the same ingestion model.

### 9.2 Bakery schema and extraction

Add an order definition for product, quantity, store, fulfillment date, and recurrence. Use canonical product/store IDs and timezone-aware ISO dates.

For high-stakes orders:

1. Detect candidate order statements.
2. Detect present/missing fields.
3. Extract values.
4. Reconcile against current state.
5. Present a human confirmation diff.
6. Commit only after confirmation.

### 9.3 Shadow and production rollout

1. Run extraction in shadow mode without production side effects.
2. Compare against human-created daily totals.
3. Track precision, recall, correction rate, and unresolved ambiguity by field.
4. Enable confirmed writes only after thresholds are agreed and met.
5. Then add daily production totals, delivery routes, and owner summaries.

Exit criteria:

- Engine code remains unchanged; bakery behavior is a definition, renderer, confirmation policy, and downstream adapter.
- No unconfirmed model output reaches production ordering.
- Accuracy and correction metrics are visible for every rollout stage.

## 10. Recommended implementation slices

Keep each slice independently reviewable:

1. Verification scripts, exports, fonts/ports, and CI.
2. Reproducible migrations and pgvector setup.
3. Idempotent thread/chunk indexing with DB integration tests.
4. Unicode/schema-owned entity identity and transactional reconciliation.
5. RulesRouter, OpenRouter, Progress, and composition root.
6. Telegram webhook, normalizer, participant store, send adapter, and real-chat smoke test.
7. Redis due queue, leases, compaction worker, and observability.
8. Entity registry, shopping-list extractor, review path, and `/list`.
9. Second project/task schema proving no engine changes.
10. oRPC/realtime dashboard and operational hardening.
11. Bakery discovery, shadow mode, confirmation, and production adapters.

## 11. Verification strategy

### Unit tests

- Router decisions and command parsing.
- Telegram normalization fixtures.
- Chunk boundaries and tier-1 graph cases.
- Unicode/date/store identity normalization.
- Reconciliation state transitions and conflicts.
- Zod extraction envelopes and renderers.

### Database integration tests

- Fresh migrations and extension/index presence.
- Room/participant/message upserts.
- Room-scoped dedup across two Telegram chats with the same external message ID.
- Atomic chunk replacement and retry.
- Vector retrieval ordering and room isolation.
- Transactional entity batches and concurrent updates.

### Server contract tests

- Webhook secret rejection.
- Duplicate update handling.
- Unsupported update acknowledgement.
- OpenRouter timeout/error mapping.
- `/list` without LLM calls.
- Internal compaction endpoint authentication and lease behavior.

### Manual acceptance tests

- Real mention and reply in Telegram.
- Ordinary ambient message is stored without bot response.
- Interleaved conversation becomes separate searchable chunks.
- Shopping-list correction updates instead of appending.
- Dashboard correction appears in `/list`.
- Railway restart preserves model cache and pending memory work.

## 12. Deferred by evidence, not assumption

- LLM compaction: add only if plain concatenation retrieval is measurably poor.
- Tier-2 grouping: add only if orphan/topic-mixing metrics justify it.
- Local ambient classifier: add only after deterministic routing is too restrictive.
- `@upstash/workflow`: add only when retries/durability exceed the Redis worker design.
- Local generative model: add only for a hard privacy requirement.
- Slack/email transports: add after the Telegram vertical slice and generic extraction engine are stable.
- `apps/docs`: decide separately whether to remove it or turn it into real product documentation; it does not block the core product.