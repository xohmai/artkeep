/* 令牌和签名。凡是要拿来做凭证的随机串都从这里出，用起来不偏不倚的随机数。 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { API_KEY_DISPLAY_LENGTH, API_KEY_PREFIX } from "@artkeep/contract";

/** 给人核对的码用的字符表：去掉了容易看混的 I、O、0、1 */
export const USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** 不带模数偏差的随机串：落在取值范围外的字节直接丢掉重来 */
export function randomChars(length: number, alphabet: string): string {
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length)) {
      if (byte < limit) {
        out += alphabet[byte % alphabet.length];
        if (out.length === length) break;
      }
    }
  }
  return out;
}

export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

/** 定长比较，比较用时和内容无关 */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export function verifySignature(secret: string, payload: string, signature: string): boolean {
  const expected = sign(secret, payload);
  return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export interface GeneratedApiKey {
  secret: string;
  /** 明文的开头几位，列表里用来辨认 */
  prefix: string;
  keyHash: string;
}

/** 生成一把 API 密钥。明文只在这一刻存在，库里只留哈希和开头几位 */
export function generateApiKey(): GeneratedApiKey {
  const secret = `${API_KEY_PREFIX}${randomChars(30, "abcdefghjkmnpqrstuvwxyz23456789")}`;
  return { secret, prefix: `${secret.slice(0, API_KEY_DISPLAY_LENGTH)}…`, keyHash: sha256Hex(secret) };
}
