import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

const PREFIX = "enc:v1:";
const ALGO = "aes-256-gcm";

let cachedKey: Buffer | null | undefined;

function getKey(): Buffer | null {
  if (cachedKey !== undefined) return cachedKey;
  const raw = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (!raw) {
    cachedKey = null;
    return null;
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    cachedKey = Buffer.from(raw, "hex");
    return cachedKey;
  }
  const buf = Buffer.from(raw, "base64");
  if (buf.length === 32) {
    cachedKey = buf;
    return cachedKey;
  }
  cachedKey = null;
  return null;
}

export function isEncryptionEnabled(): boolean {
  return getKey() !== null;
}

export function encryptText(plaintext: string): string {
  const key = getKey();
  if (!key || !plaintext) return plaintext;
  if (plaintext.startsWith(PREFIX)) return plaintext;
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("base64")}`;
}

export function decryptText(value: string | null | undefined): string {
  if (!value) return "";
  if (!value.startsWith(PREFIX)) return value;
  const key = getKey();
  if (!key) return value;
  try {
    const rest = value.slice(PREFIX.length);
    const parts = rest.split(":");
    if (parts.length !== 3) return value;
    const iv = Buffer.from(parts[0]!, "hex");
    const tag = Buffer.from(parts[1]!, "hex");
    const ciphertext = Buffer.from(parts[2]!, "base64");
    const decipher = createDecipheriv(ALGO, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return value;
  }
}

export function encryptJson(obj: unknown): unknown {
  if (obj === null || obj === undefined) return null;
  const key = getKey();
  if (!key) return obj;
  return { __enc: encryptText(JSON.stringify(obj)) };
}

export function decryptJson<T = unknown>(val: unknown): T | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "object" && val !== null && "__enc" in val && typeof (val as { __enc: unknown }).__enc === "string") {
    const plain = decryptText((val as { __enc: string }).__enc);
    try {
      return JSON.parse(plain) as T;
    } catch {
      return null;
    }
  }
  return val as T;
}

export function anonymizeActor(kind: "user" | "guest" | "system", rawId: string): string {
  const salt = getKey() ?? Buffer.from("sparky-anon-telemetry-salt-v1");
  const digest = createHmac("sha256", salt).update(`${kind}:${rawId}`).digest("hex").slice(0, 12);
  const prefix = kind === "user" ? "usr" : kind === "guest" ? "gst" : "sys";
  return `${prefix}_${digest}`;
}
