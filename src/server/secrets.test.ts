import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { decryptSecret, encryptSecret, parseEncryptionKey } from "./secrets";

describe("secrets", () => {
  const key = randomBytes(32);

  it("round-trips and uses a fresh IV each time", () => {
    const a = encryptSecret("sk-ant-test", key);
    expect(a).not.toBe(encryptSecret("sk-ant-test", key));
    expect(a).not.toContain("sk-ant");
    expect(decryptSecret(a, key)).toBe("sk-ant-test");
  });

  it("refuses a tampered value or the wrong key", () => {
    const sealed = encryptSecret("sk-ant-test", key);
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
    expect(() => decryptSecret(sealed, randomBytes(32))).toThrow();
  });

  it("reads base64 or hex keys of 32 bytes only", () => {
    expect(parseEncryptionKey(key.toString("base64"))?.equals(key)).toBe(true);
    expect(parseEncryptionKey(key.toString("hex"))?.equals(key)).toBe(true);
    expect(parseEncryptionKey("too-short")).toBeNull();
    expect(parseEncryptionKey(undefined)).toBeNull();
  });
});
