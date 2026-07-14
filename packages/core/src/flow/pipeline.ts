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
import type { EntityDraft } from "./extraction";

export interface Deps {
  buffer?: BufferPort;
  chat: ChatPort;
  embedding: EmbeddingPort;
  entities: EntityPort;
  extraction?: ExtractionPort;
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

  if (decision.reason === "noise") {
    await step(progress, room.id, "mark_noise", () =>
      deps.store.markNoise(stored.id)
    );
    await progress.emit(room.id, "ignored", { reason: decision.reason });
    return;
  }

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

  if (drafts.length === 0) {
    await reply("No structured changes found.");
    return;
  }

  if (room.config.requireConfirmation && !confirmed) {
    const text = deps.renderConfirmation
      ? deps.renderConfirmation(room, drafts)
      : `Found ${drafts.length} proposed change(s). Reply /confirm to apply.`;
    await reply(text);
    return;
  }

  if (room.config.shadowMode) {
    await deps.progress.emit(room.id, "shadow_extract", {
      messageId: stored.id,
      draftCount: drafts.length,
      shadow: true,
      drafts: drafts.map((draft) => ({
        op: draft.op,
        entityType: draft.entityType,
        data: draft.data,
      })),
    });
    await reply(`Shadow mode: would apply ${drafts.length} change(s).`);
    return;
  }

  const refs = await step(deps.progress, room.id, "reconcile", () =>
    deps.entities.reconcile(room.id, drafts)
  );

  await reply(
    `Applied ${refs.length} change(s). Use /list to view current state.`
  );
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
