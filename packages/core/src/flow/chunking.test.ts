import { describe, expect, test } from "bun:test";
import type { StoredMessage } from "../domain/types";
import {
  buildBlockText,
  buildThreadText,
  CHUNK_MAX_CHARS,
  shouldCloseBlock,
  shouldIndexThread,
  splitIntoChunks,
  THREAD_INDEX_MIN_CHARS,
} from "./chunking";

function message(id: string, text: string): StoredMessage {
  return {
    id,
    roomId: "room-1",
    participantId: "participant-1",
    externalMessageId: id,
    text,
    isReplyToBot: false,
    mentionsBot: false,
    mentionsParticipantIds: [],
    replyToMessageId: null,
    isNoise: false,
    indexedAt: null,
    timestamp: new Date(),
  };
}

describe("chunking", () => {
  test("builds block text from multiple messages", () => {
    expect(buildBlockText([message("1", "Hello"), message("2", "World")])).toBe(
      "Hello\nWorld"
    );
  });

  test("closes a block once it exceeds the char budget", () => {
    const messages = [message("1", "a".repeat(1500))];
    expect(shouldCloseBlock(messages)).toBe(false);

    messages.push(message("2", "b".repeat(600)));
    expect(shouldCloseBlock(messages)).toBe(true);
  });

  test("splits long logical blocks into multiple chunks", () => {
    const text = `${"Paragraph one. ".repeat(40)}\n\n${"Paragraph two. ".repeat(40)}`;
    const chunks = splitIntoChunks(text, CHUNK_MAX_CHARS);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= CHUNK_MAX_CHARS)).toBe(true);
  });

  test("buildThreadText excludes noise messages", () => {
    const noisy = message("1", "hello");
    noisy.isNoise = true;
    expect(buildThreadText([noisy, message("2", "world")])).toBe("world");
  });

  test("shouldIndexThread waits for min chars on the active thread", () => {
    const current = message("2", "short");
    const prior = message("1", "a".repeat(200));
    expect(shouldIndexThread([prior], "2")).toBe(true);
    expect(shouldIndexThread([prior, current], "2")).toBe(false);
    expect(
      shouldIndexThread(
        [prior, message("2", "b".repeat(THREAD_INDEX_MIN_CHARS))],
        "2"
      )
    ).toBe(true);
  });
});
