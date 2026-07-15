export type Source = "telegram" | "slack" | "web";

export type TaskTarget = "linear" | "notion" | "internal" | "custom";

/** How strictly extraction is validated before downstream action. */
export type ExtractionStakes = "low" | "high";

export interface RoomConfig {
  /** Registry schema IDs enabled for this room, e.g. ["shopping-list@1"]. */
  entitySchemas: string[];
  extractionStakes: ExtractionStakes;
  /** Bakery: require human confirmation before production writes. */
  requireConfirmation: boolean;
  /** Shadow mode: extract but do not reconcile to production entities. */
  shadowMode: boolean;
  taskTarget: TaskTarget;
  tokenBudget: number | null;
}

/** Partial room config from DB JSON or API patches — normalize before use. */
export type RoomConfigInput = Partial<RoomConfig>;

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  entitySchemas: ["shopping-list@1"],
  extractionStakes: "low",
  requireConfirmation: false,
  shadowMode: false,
  taskTarget: "internal",
  tokenBudget: null,
};

export function normalizeRoomConfig(input: RoomConfigInput = {}): RoomConfig {
  return {
    entitySchemas: input.entitySchemas ?? DEFAULT_ROOM_CONFIG.entitySchemas,
    extractionStakes:
      input.extractionStakes ?? DEFAULT_ROOM_CONFIG.extractionStakes,
    requireConfirmation:
      input.requireConfirmation ?? DEFAULT_ROOM_CONFIG.requireConfirmation,
    shadowMode: input.shadowMode ?? DEFAULT_ROOM_CONFIG.shadowMode,
    taskTarget: input.taskTarget ?? DEFAULT_ROOM_CONFIG.taskTarget,
    tokenBudget: input.tokenBudget ?? DEFAULT_ROOM_CONFIG.tokenBudget,
  };
}

export interface Room {
  /** Bot that ingests messages for this room. */
  botId: string;
  /** Human-readable chat name from Telegram (title or first_name). */
  chatTitle: string | null;
  config: RoomConfig;
  /** Dormant rooms accept no pipeline work until activated in the dashboard. */
  enabled: boolean;
  externalThreadId: string;
  id: string;
  /**
   * ambient  - listens, accumulates context, engages when the router says so
   * summoned - stays quiet, responds only to a direct @tag / reply
   */
  mode: "ambient" | "summoned";
  /** Owning organization (tenant); FK to the better-auth organization. */
  organizationId: string;
  source: Source;
}

export interface Participant {
  displayName: string;
  externalUserId: string;
  id: string;
  roomId: string;
}

export interface IncomingMessage {
  externalMessageId: string;
  // True if the message is a reply to one of the bot's previous messages
  isReplyToBot: boolean;

  // True if the message is a direct @tag / reply to the bot
  mentionsBot: boolean;
  /** Participant IDs @mentioned in this message (transport-specific parsing). */
  mentionsParticipantIds: string[];
  participantId: string;
  /** Internal ID of the message this one replies to, when available. */
  replyToMessageId: string | null;
  roomId: string;
  text: string;
  /** Epoch milliseconds — survives JSON/Redis without revival. */
  timestamp: number;
}

export interface StoredMessage extends IncomingMessage {
  id: string;
  /** Epoch ms when indexed into a chunk or marked noise; null while pending. */
  indexedAt: number | null;
  isNoise: boolean;
}

export interface StoredChunk {
  chunkIndex: number;
  conversationThreadId: string;
  id: string;
  messageIds: string[];
  roomId: string;
  text: string;
}

export interface RetrievedChunk {
  conversationThreadId: string;
  id: string;
  messageIds: string[];
  score: number;
  text: string;
}

export type RouterReason =
  | "direct_mention"
  | "reply_to_bot"
  | "command"
  | "task_signal"
  | "question"
  | "noise";

export type RouterDecision =
  | {
      action: "ignore" | "engage";
      reason: Exclude<RouterReason, "command">;
    }
  | {
      action: "command";
      command: string;
      reason: "command";
    };

export interface RetrievedContext {
  chunks: RetrievedChunk[];
  /** Active entities already extracted for this room (tasks, orders, decisions, …). */
  entities: EntityRef[];
  /** Messages not yet indexed into chunks. */
  recentMessages: StoredMessage[];
}

/** Lightweight entity reference for retrieval context. */
export interface EntityRef {
  data: Record<string, unknown>;
  entityType: string;
  id: string;
  status: "active" | "cancelled";
}
