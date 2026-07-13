import type {
  IncomingMessage,
  Room,
  RouterDecision,
} from "@repo/core/domain/types";
import type { RouterPort } from "@repo/core/ports";

const COMMAND_PATTERN = /^\/([a-z0-9_-]+)(?:@\w+)?(?:\s|$)/i;

/** Deterministic gate: mention / reply / command → engage; else ignore (but still memory-indexed). */
export function createRulesRouter(): RouterPort {
  return {
    classify(msg: IncomingMessage, room: Room): Promise<RouterDecision> {
      const commandMatch = COMMAND_PATTERN.exec(msg.text.trim());
      if (commandMatch) {
        const rawCommand = commandMatch[1];
        if (rawCommand) {
          return Promise.resolve({
            action: "command",
            command: rawCommand.toLowerCase(),
            reason: "command",
          });
        }
      }

      if (msg.mentionsBot) {
        return Promise.resolve({
          action: "engage",
          reason: "direct_mention",
        });
      }

      if (msg.isReplyToBot) {
        return Promise.resolve({ action: "engage", reason: "reply_to_bot" });
      }

      if (room.mode === "summoned") {
        return Promise.resolve({ action: "ignore", reason: "question" });
      }

      return Promise.resolve({ action: "ignore", reason: "question" });
    },
  };
}
