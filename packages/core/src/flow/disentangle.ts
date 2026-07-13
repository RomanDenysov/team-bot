/**
 * Tier-1 conversation disentanglement using deterministic graph signals.
 * Reply chains, mentions, and same-author continuity — no model calls.
 */

/** Minimum metadata needed to cluster messages into logical threads. */
export interface DisentangleMessage {
  id: string;
  /** Participant IDs explicitly @mentioned in this message. */
  mentionsParticipantIds: string[];
  participantId: string;
  /** Internal message ID this message replies to, when the transport provides it. */
  replyToMessageId: string | null;
  text: string;
  timestamp: Date;
}

export interface ConversationThread {
  messageIds: string[];
  /** Chronologically first message in the thread — stable identity for DB upsert. */
  rootMessageId: string;
}

export interface DisentangleOptions {
  /** Link consecutive same-author messages within this gap (default 5 min). */
  sameAuthorGapMs: number;
}

export const DEFAULT_DISENTANGLE_OPTIONS: DisentangleOptions = {
  sameAuthorGapMs: 5 * 60 * 1000,
};

/**
 * Group messages into coherent conversation threads via connected components
 * over reply, mention, and same-author continuity edges.
 */
export function disentangleTier1(
  messages: DisentangleMessage[],
  options: DisentangleOptions = DEFAULT_DISENTANGLE_OPTIONS
): ConversationThread[] {
  if (messages.length === 0) {
    return [];
  }

  const gapMs = options.sameAuthorGapMs;
  const sorted = [...messages].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
  );
  const byId = new Map(sorted.map((message) => [message.id, message]));

  const parent = new Map<string, string>();
  for (const message of sorted) {
    parent.set(message.id, message.id);
  }

  function find(id: string): string {
    let root = id;
    while (parent.get(root) !== root) {
      const parentRoot = parent.get(root);
      if (parentRoot === undefined) {
        break;
      }
      root = parentRoot;
    }

    let current = id;
    while (current !== root) {
      const next = parent.get(current);
      if (next === undefined) {
        break;
      }
      parent.set(current, root);
      current = next;
    }

    return root;
  }

  function union(a: string, b: string): void {
    const rootA = find(a);
    const rootB = find(b);
    if (rootA !== rootB) {
      parent.set(rootB, rootA);
    }
  }

  for (const message of sorted) {
    if (
      message.replyToMessageId !== null &&
      byId.has(message.replyToMessageId)
    ) {
      union(message.id, message.replyToMessageId);
    }
  }

  for (const message of sorted) {
    if (message.mentionsParticipantIds.length === 0) {
      continue;
    }

    const mentionSet = new Set(message.mentionsParticipantIds);
    for (const other of sorted) {
      if (other.id === message.id) {
        continue;
      }
      if (
        other.timestamp <= message.timestamp &&
        mentionSet.has(other.participantId)
      ) {
        union(message.id, other.id);
      }
    }
  }

  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (!(previous && current)) {
      continue;
    }

    if (previous.participantId !== current.participantId) {
      continue;
    }

    const gap = current.timestamp.getTime() - previous.timestamp.getTime();
    if (gap <= gapMs) {
      union(previous.id, current.id);
    }
  }

  const groups = new Map<string, string[]>();
  for (const message of sorted) {
    const root = find(message.id);
    const members = groups.get(root) ?? [];
    members.push(message.id);
    groups.set(root, members);
  }

  return [...groups.values()].map((messageIds) => ({
    rootMessageId: resolveThreadRoot(messageIds, sorted),
    messageIds,
  }));
}

/**
 * Earliest message in a thread — used as the stable key when persisting
 * {@link ConversationThread} rows. Set by disentangleTier1, consumed by indexing.
 */
export function resolveThreadRoot(
  messageIds: string[],
  messages: DisentangleMessage[]
): string {
  const idSet = new Set(messageIds);
  const members = messages
    .filter((message) => idSet.has(message.id))
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  const root = members[0];
  if (!root) {
    throw new Error("cannot resolve root for empty thread");
  }

  return root.id;
}
