import type { StoredMessage } from "../domain/types";

export const CHUNK_MAX_CHARS = 1200;
/** Minimum operational text before indexing the active thread. */
export const THREAD_INDEX_MIN_CHARS = 400;
const PARAGRAPH_SPLIT = /\n{2,}/;

/** Concatenate operational (non-noise) thread messages into searchable text. */
export function buildThreadText(messages: StoredMessage[]): string {
  return messages
    .filter((message) => !message.isNoise)
    .map((message) => message.text.trim())
    .filter((text) => text.length > 0)
    .join("\n");
}

/**
 * Decide whether a disentangled thread is ready to embed.
 * Completed threads (not containing the current message) index immediately.
 */
export function shouldIndexThread(
  messages: StoredMessage[],
  currentMessageId: string | null = null
): boolean {
  const text = buildThreadText(messages);
  if (text.length === 0) {
    return false;
  }

  const containsCurrent =
    currentMessageId !== null &&
    messages.some((message) => message.id === currentMessageId);

  if (!containsCurrent) {
    return true;
  }

  return text.length >= THREAD_INDEX_MIN_CHARS;
}

/** @deprecated Use buildThreadText for thread-scoped indexing. */
export const BLOCK_MAX_CHARS = 2000;

/** @deprecated Use buildThreadText for thread-scoped indexing. */
export function buildBlockText(messages: StoredMessage[]): string {
  return buildThreadText(messages);
}

/** @deprecated Use shouldIndexThread for thread-scoped indexing. */
export function shouldCloseBlock(messages: StoredMessage[]): boolean {
  return buildThreadText(messages).length >= BLOCK_MAX_CHARS;
}

/**
 * Split a logical block into retrieval-sized chunks.
 * Keeps paragraph boundaries when possible.
 */
export function splitIntoChunks(
  text: string,
  maxChars = CHUNK_MAX_CHARS
): string[] {
  const normalized = text.trim();
  if (!normalized) {
    return [];
  }

  if (normalized.length <= maxChars) {
    return [normalized];
  }

  const paragraphs = normalized.split(PARAGRAPH_SPLIT);
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const candidate = current ? `${current}\n\n${paragraph}` : paragraph;

    if (candidate.length <= maxChars) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    if (paragraph.length <= maxChars) {
      current = paragraph;
      continue;
    }

    chunks.push(...splitLongParagraph(paragraph, maxChars));
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function splitLongParagraph(paragraph: string, maxChars: number): string[] {
  const parts: string[] = [];
  let remaining = paragraph;

  while (remaining.length > maxChars) {
    const slice = remaining.slice(0, maxChars);
    const breakAt = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf(" "),
      maxChars
    );

    const splitIndex = breakAt > 0 ? breakAt + 1 : maxChars;
    parts.push(remaining.slice(0, splitIndex).trim());
    remaining = remaining.slice(splitIndex).trim();
  }

  if (remaining) {
    parts.push(remaining);
  }

  return parts.filter((part) => part.length > 0);
}
