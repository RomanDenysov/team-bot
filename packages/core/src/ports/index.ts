import type {
  EntityRef,
  IncomingMessage,
  Participant,
  RetrievedContext,
  Room,
  RoomConfigInput,
  RouterDecision,
  StoredChunk,
  StoredMessage,
} from "../domain/types";
import type { EntityDraft } from "../flow/extraction";

export type { BufferPort, BufferWorkItem } from "./buffer";

export interface ChatPort {
  send(
    roomId: string,
    text: string,
    options?: { replyToExternalMessageId?: string }
  ): Promise<void>;
}

export interface RouterPort {
  classify(msg: IncomingMessage, room: Room): Promise<RouterDecision>;
}

export interface EmbeddingPort {
  /** Vector dimension, so the store can validate its column (bge-m3 = 1024). */
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}

export interface RetrievalPort {
  retrieve(
    roomId: string,
    queryEmbedding: number[],
    limit: number
  ): Promise<RetrievedContext>;
}

export interface LLMPort {
  complete(input: LLMRequest): Promise<LLMResponse>;
}

export interface LLMRequest {
  json: boolean;
  messages: { role: "user" | "assistant" | "system"; content: string }[];
  model: string;
  system: string;
}

export interface LLMResponse {
  text: string;
}

export interface EntityPort {
  listActive(roomId: string): Promise<EntityRef[]>;
  reconcile(roomId: string, drafts: EntityDraft[]): Promise<EntityRef[]>;
}

export interface ExtractionPort {
  /** Structured extraction constrained by room entity schemas. */
  extract(
    transcript: string,
    room: Room,
    existing: EntityRef[],
    sourceMessageIds: string[]
  ): Promise<EntityDraft[]>;
  /** Tier-2 LLM grouping for messages not linked by tier-1 graph signals. */
  groupOrphans(
    messages: IncomingMessage[],
    room: Room
  ): Promise<{ messageIds: string[] }[]>;
}

export interface StorePort {
  createRoom(
    room: Omit<Room, "id" | "config"> & { config?: RoomConfigInput }
  ): Promise<Room>;
  /** Mark a message as noise and skip indexing permanently. */
  markNoise(messageId: string): Promise<void>;
  resolveMessageByExternalId(
    roomId: string,
    externalMessageId: string
  ): Promise<StoredMessage | null>;
  resolveParticipant(
    roomId: string,
    externalUserId: string
  ): Promise<Participant | null>;
  resolveRoom(
    source: Room["source"],
    externalThreadId: string
  ): Promise<Room | null>;
  saveMessage(msg: IncomingMessage): Promise<StoredMessage>;
  seenBefore(roomId: string, externalMessageId: string): Promise<boolean>;
  upsertParticipant(
    roomId: string,
    externalUserId: string,
    displayName: string
  ): Promise<Participant>;
}

export interface IndexingPort {
  indexMessage(message: StoredMessage): Promise<StoredChunk[]>;
  /** Replace chunks for a closed thread window (used by compaction worker). */
  indexThread(
    roomId: string,
    rootMessageId: string,
    messageIds: string[]
  ): Promise<StoredChunk[]>;
}

export interface ProgressPort {
  emit(roomId: string, step: string, detail?: unknown): Promise<void>;
}
