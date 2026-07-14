import { describe, expect, test } from "bun:test";
import { DEFAULT_ROOM_CONFIG } from "@repo/core/domain/types";
import { createRulesRouter } from "../adapters/rules-router";

describe("createRulesRouter", () => {
  const router = createRulesRouter();
  const room = {
    id: "room-1",
    organizationId: "acct",
    botId: "00000000-0000-4000-8000-000000000003",
    chatTitle: null,
    enabled: true,
    externalThreadId: "123",
    source: "telegram" as const,
    mode: "summoned" as const,
    config: DEFAULT_ROOM_CONFIG,
  };

  test("routes commands", async () => {
    const decision = await router.classify(
      {
        roomId: "room-1",
        participantId: "p1",
        externalMessageId: "1",
        text: "/list",
        timestamp: new Date(),
        mentionsBot: false,
        isReplyToBot: false,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("command");
    if (decision.action === "command") {
      expect(decision.command).toBe("list");
    }
  });

  test("routes /list@bot_username commands", async () => {
    const decision = await router.classify(
      {
        roomId: "room-1",
        participantId: "p1",
        externalMessageId: "1b",
        text: "/list@my_bot",
        timestamp: new Date(),
        mentionsBot: false,
        isReplyToBot: false,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("command");
    if (decision.action === "command") {
      expect(decision.command).toBe("list");
    }
  });

  test("engages on mention", async () => {
    const decision = await router.classify(
      {
        roomId: "room-1",
        participantId: "p1",
        externalMessageId: "2",
        text: "@bot hi",
        timestamp: new Date(),
        mentionsBot: true,
        isReplyToBot: false,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("engage");
  });

  test("engages on reply-to-bot", async () => {
    const decision = await router.classify(
      {
        roomId: "room-1",
        participantId: "p1",
        externalMessageId: "2b",
        text: "thanks",
        timestamp: new Date(),
        mentionsBot: false,
        isReplyToBot: true,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("engage");
  });

  test("ignores ordinary messages in summoned rooms", async () => {
    const decision = await router.classify(
      {
        roomId: "room-1",
        participantId: "p1",
        externalMessageId: "3",
        text: "купи багеты",
        timestamp: new Date(),
        mentionsBot: false,
        isReplyToBot: false,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("ignore");
  });
});
