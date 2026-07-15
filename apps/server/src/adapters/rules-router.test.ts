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
        timestamp: Date.now(),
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
        timestamp: Date.now(),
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
        timestamp: Date.now(),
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
        timestamp: Date.now(),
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
        timestamp: Date.now(),
        mentionsBot: false,
        isReplyToBot: false,
        mentionsParticipantIds: [],
        replyToMessageId: null,
      },
      room
    );

    expect(decision.action).toBe("ignore");
    if (decision.action === "ignore") {
      expect(decision.reason).toBe("noise");
    }
  });

  test("reason matches action for representative inputs", async () => {
    const engageReasons = new Set([
      "direct_mention",
      "reply_to_bot",
      "question",
      "task_signal",
    ]);
    const cases = [
      {
        label: "command",
        msg: {
          externalMessageId: "c1",
          text: "/list",
          mentionsBot: false,
          isReplyToBot: false,
        },
        expectedAction: "command" as const,
      },
      {
        label: "mention",
        msg: {
          externalMessageId: "c2",
          text: "@bot hi",
          mentionsBot: true,
          isReplyToBot: false,
        },
        expectedAction: "engage" as const,
      },
      {
        label: "reply",
        msg: {
          externalMessageId: "c3",
          text: "thanks",
          mentionsBot: false,
          isReplyToBot: true,
        },
        expectedAction: "engage" as const,
      },
      {
        label: "noise summoned",
        msg: {
          externalMessageId: "c4",
          text: "Еуые",
          mentionsBot: false,
          isReplyToBot: false,
        },
        expectedAction: "ignore" as const,
      },
      {
        label: "noise ambient",
        msg: {
          externalMessageId: "c5",
          text: "test",
          mentionsBot: false,
          isReplyToBot: false,
        },
        expectedAction: "ignore" as const,
        roomMode: "ambient" as const,
      },
    ];

    for (const testCase of cases) {
      const decision = await router.classify(
        {
          roomId: "room-1",
          participantId: "p1",
          externalMessageId: testCase.msg.externalMessageId,
          text: testCase.msg.text,
          timestamp: Date.now(),
          mentionsBot: testCase.msg.mentionsBot,
          isReplyToBot: testCase.msg.isReplyToBot,
          mentionsParticipantIds: [],
          replyToMessageId: null,
        },
        { ...room, mode: testCase.roomMode ?? room.mode }
      );

      expect(decision.action).toBe(testCase.expectedAction);

      switch (decision.action) {
        case "ignore":
          expect(decision.reason).toBe("noise");
          break;
        case "engage":
          expect(engageReasons.has(decision.reason)).toBe(true);
          break;
        case "command":
          expect(decision.reason).toBe("command");
          break;
        default: {
          const _exhaustive: never = decision;
          throw new Error(`unexpected decision: ${JSON.stringify(_exhaustive)}`);
        }
      }
    }
  });
});
