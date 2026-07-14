import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;

function decodeKey(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, "base64");
  if (key.length !== 32) {
    throw new Error("BOT_TOKEN_ENCRYPTION_KEY must decode to 32 bytes");
  }
  return key;
}

export function encryptBotToken(plaintext: string, keyBase64: string): string {
  const key = decodeKey(keyBase64);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${ciphertext.toString("base64")}`;
}

export function decryptBotToken(stored: string, keyBase64: string): string {
  const parts = stored.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted bot token format");
  }

  const [ivPart, tagPart, ciphertextPart] = parts;
  if (!(ivPart && tagPart && ciphertextPart)) {
    throw new Error("Invalid encrypted bot token format");
  }

  const key = decodeKey(keyBase64);
  const iv = Buffer.from(ivPart, "base64");
  const tag = Buffer.from(tagPart, "base64");
  const ciphertext = Buffer.from(ciphertextPart, "base64");
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]).toString("utf8");
}

export function createBotTokenCipher(keyBase64: string | undefined) {
  return {
    encrypt(plaintext: string): string {
      if (!keyBase64) {
        throw new Error("BOT_TOKEN_ENCRYPTION_KEY is not configured");
      }
      return encryptBotToken(plaintext, keyBase64);
    },
    decrypt(stored: string): string {
      if (!keyBase64) {
        throw new Error("BOT_TOKEN_ENCRYPTION_KEY is not configured");
      }
      return decryptBotToken(stored, keyBase64);
    },
  };
}
