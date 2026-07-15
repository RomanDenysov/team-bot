import type {
  EntityRef,
  IncomingMessage,
  RetrievedContext,
  Room,
} from "../domain/types";
import type {
  ChatPort,
  EmbeddingPort,
  EntityPort,
  ExtractionPort,
  IndexingPort,
  LLMPort,
  ProgressPort,
  RetrievalPort,
  RouterPort,
  StorePort,
} from "../ports";
import type { BufferPort } from "../ports/buffer";
import { applyExtractionDrafts } from "./apply-extraction";
import type { EntityDraft } from "./extraction";

export interface Deps {
  buffer?: BufferPort;
  chat: ChatPort;
  embedding: EmbeddingPort;
  entities: EntityPort;
  extraction?: ExtractionPort;
  /** Flush pending buffer compaction for a room before read-only commands. */
  flushRoomBuffer?: (roomId: string) => Promise<void>;
  indexing: IndexingPort;
  llm: LLMPort;
  /** Load recent room transcript for command-driven extraction. */
  loadTranscript?: (
    roomId: string
  ) => Promise<{ transcript: string; messageIds: string[] }>;
  progress: ProgressPort;
  /** Which model to use for the heavy reasoning step */
  reasoningModel: string;
  /** Render confirmation diff for high-stakes extraction. */
  renderConfirmation?: (room: Room, drafts: EntityDraft[]) => string;
  /** Render active entities for /list without LLM. */
  renderList?: (room: Room, entities: EntityRef[]) => string;
  retrieval: RetrievalPort;
  router: RouterPort;
  store: StorePort;
}

function contextToTexts(context: RetrievedContext): string[] {
  const entityLines = context.entities
    .filter((entity) => entity.status === "active")
    .map(
      (entity) => `[entity ${entity.entityType}] ${JSON.stringify(entity.data)}`
    );

  return [
    ...entityLines,
    ...context.chunks.map((chunk) => chunk.text),
    ...context.recentMessages.map((message) => message.text),
  ];
}

async function step<T>(
  progress: ProgressPort,
  roomId: string,
  name: string,
  fn: () => Promise<T>
): Promise<T> {
  const result = await fn();
  await progress.emit(roomId, name, result);
  return result;
}

export async function handleMessage(
  msg: IncomingMessage,
  room: Room,
  deps: Deps
): Promise<void> {
  if (!room.enabled) {
    return;
  }

  const { progress } = deps;

  const dup = await step(progress, room.id, "dedup", () =>
    deps.store.seenBefore(room.id, msg.externalMessageId)
  );

  if (dup) {
    return;
  }

  const stored = await step(progress, room.id, "persist", () =>
    deps.store.saveMessage(msg)
  );

  const decision = await step(progress, room.id, "classify", () =>
    deps.router.classify(msg, room)
  );

  if (deps.buffer) {
    const buffer = deps.buffer;
    await step(progress, room.id, "schedule_buffer", () =>
      buffer.scheduleMessage(room.id, stored)
    );
  } else {
    await step(progress, room.id, "index", () =>
      deps.indexing.indexMessage(stored)
    );
  }

  if (decision.action === "ignore") {
    await progress.emit(room.id, "ignored", { reason: decision.reason });
    return;
  }

  if (decision.action === "command") {
    await handleCommand(decision.command, room, stored, deps);
    return;
  }

  const embeddings = await step(progress, room.id, "embed", () =>
    deps.embedding.embed([msg.text])
  );
  const queryEmbedding = embeddings[0];
  if (!queryEmbedding) {
    throw new Error("embedding step returned no vector");
  }

  const context = await step(progress, room.id, "retrieve", () =>
    deps.retrieval.retrieve(room.id, queryEmbedding, 10)
  );

  const history = contextToTexts(context).map((text) => ({
    role: "user" as const,
    content: text,
  }));

  const answer = await step(progress, room.id, "llm", () =>
    deps.llm.complete({
      system:
        "You are a project assistant in a team chat. Be concise and useful. " +
        "Only respond to what was asked; do not summarise unprompted.",
      messages: [...history, { role: "user", content: msg.text }],
      model: deps.reasoningModel,
      json: false,
    })
  );

  await step(progress, room.id, "reply", () =>
    deps.chat.send(room.id, answer.text, {
      replyToExternalMessageId: msg.externalMessageId,
    })
  );
}

async function handleCommand(
  command: string | undefined,
  room: Room,
  stored: { externalMessageId: string; id: string; text: string },
  deps: Deps
): Promise<void> {
  const reply = (text: string) =>
    deps.chat.send(room.id, text, {
      replyToExternalMessageId: stored.externalMessageId,
    });

  switch (command) {
    case "list": {
      if (deps.flushRoomBuffer) {
        await deps.flushRoomBuffer(room.id);
      }
      const entities = await deps.entities.listActive(room.id);
      const text = deps.renderList
        ? deps.renderList(room, entities)
        : formatDefaultList(entities);
      await reply(text);
      return;
    }

    case "tasks": {
      await runExtraction(room, stored, deps);
      return;
    }

    case "confirm": {
      if (!room.config.requireConfirmation) {
        await reply("Nothing pending confirmation.");
        return;
      }
      await runExtraction(room, stored, deps, true);
      return;
    }

    default: {
      await reply(`Unknown command: /${command ?? "?"}`);
    }
  }
}

async function runExtraction(
  room: Room,
  stored: { externalMessageId: string; id: string; text: string },
  deps: Deps,
  confirmed = false
): Promise<void> {
  const reply = (text: string) =>
    deps.chat.send(room.id, text, {
      replyToExternalMessageId: stored.externalMessageId,
    });

  const extraction = deps.extraction;
  if (!extraction) {
    await reply("Extraction is not configured for this room.");
    return;
  }

  const existing = await deps.entities.listActive(room.id);
  const loaded = deps.loadTranscript
    ? await deps.loadTranscript(room.id)
    : { transcript: "", messageIds: [stored.id] };

  const transcript =
    loaded.transcript.length > 0 ? loaded.transcript : `[message ${stored.id}]`;

  const drafts = await step(deps.progress, room.id, "extract", () =>
    extraction.extract(
      transcript,
      room,
      existing,
      loaded.messageIds.length > 0 ? loaded.messageIds : [stored.id]
    )
  );

  const sourceMessageIds =
    loaded.messageIds.length > 0 ? loaded.messageIds : [stored.id];

  const result = await applyExtractionDrafts(
    {
      entities: deps.entities,
      progress: deps.progress,
      store: deps.store,
      renderConfirmation: deps.renderConfirmation,
    },
    {
      room,
      drafts,
      confirmed,
      sourceMessageIds,
    }
  );

  switch (result.outcome) {
    case "empty":
      await reply("No structured changes found.");
      return;
    case "pending_confirmation":
      await reply(result.confirmationText ?? "Confirmation required.");
      return;
    case "shadow":
      await reply(`Shadow mode: would apply ${drafts.length} change(s).`);
      return;
    case "applied":
      await reply(
        `Applied ${result.appliedCount} change(s). Use /list to view current state.`
      );
      return;
    default: {
      const _exhaustive: never = result.outcome;
      throw new Error(`unexpected extraction outcome: ${String(_exhaustive)}`);
    }
  }
}

function formatDefaultList(entities: EntityRef[]): string {
  const active = entities.filter((entity) => entity.status === "active");
  if (active.length === 0) {
    return "No active items.";
  }

  return active
    .map((entity) => `• [${entity.entityType}] ${JSON.stringify(entity.data)}`)
    .join("\n");
}
