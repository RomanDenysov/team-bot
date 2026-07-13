import { describe, expect, test } from "bun:test";
import { type DisentangleMessage, disentangleTier1 } from "./disentangle";

function msg(
  id: string,
  participantId: string,
  timestamp: Date,
  extra: Partial<DisentangleMessage> = {}
): DisentangleMessage {
  return {
    id,
    participantId,
    text: `message ${id}`,
    timestamp,
    mentionsParticipantIds: [],
    replyToMessageId: null,
    ...extra,
  };
}

describe("disentangleTier1", () => {
  test("groups reply chains", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const threads = disentangleTier1([
      msg("a", "user-1", t0),
      msg("b", "user-2", new Date(t0.getTime() + 1000), {
        replyToMessageId: "a",
      }),
      msg("c", "user-3", new Date(t0.getTime() + 2000)),
    ]);

    expect(threads).toHaveLength(2);
    const replyThread = threads.find((thread) =>
      thread.messageIds.includes("b")
    );
    expect(replyThread?.messageIds.sort()).toEqual(["a", "b"]);
  });

  test("groups messages that mention a prior participant", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const threads = disentangleTier1([
      msg("a", "user-1", t0),
      msg("b", "user-2", new Date(t0.getTime() + 1000), {
        mentionsParticipantIds: ["user-1"],
      }),
      msg("c", "user-3", new Date(t0.getTime() + 2000)),
    ]);

    expect(threads).toHaveLength(2);
    const mentionThread = threads.find((thread) =>
      thread.messageIds.includes("b")
    );
    expect(mentionThread?.messageIds.sort()).toEqual(["a", "b"]);
  });

  test("groups same-author messages within the continuity window", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const threads = disentangleTier1([
      msg("a", "user-1", t0),
      msg("b", "user-1", new Date(t0.getTime() + 60_000)),
      msg("c", "user-2", new Date(t0.getTime() + 120_000)),
    ]);

    expect(threads).toHaveLength(2);
    const authorThread = threads.find((thread) =>
      thread.messageIds.includes("b")
    );
    expect(authorThread?.messageIds.sort()).toEqual(["a", "b"]);
  });

  test("splits same-author messages when the gap exceeds the window", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const gapMs = 6 * 60 * 1000;
    const threads = disentangleTier1(
      [
        msg("a", "user-1", t0),
        msg("b", "user-1", new Date(t0.getTime() + gapMs)),
      ],
      { sameAuthorGapMs: 5 * 60 * 1000 }
    );

    expect(threads).toHaveLength(2);
  });
});
