/* 给人看的数字和短 ID 的写法。报错信息里会用到，所以放在共用包里。 */

const BYTES_UNITS = ["B", "KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < BYTES_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const fixed = value >= 100 || unit === 0 ? 0 : digits;
  return `${value.toFixed(fixed)} ${BYTES_UNITS[unit]}`;
}

/** 短 ID 用的字符表：去掉了容易看混的 i、l、o、u、0、1 */
export const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function randomId(length = 8, alphabet = ID_ALPHABET): string {
  // 取模会带来一点点偏差，但字符表长度是 31，偏差不到 4%，这些 ID 只求不重复、不要求均匀
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}
