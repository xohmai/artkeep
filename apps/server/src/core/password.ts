/* 密码和口令的哈希：argon2id，参数用库的默认值（19 MiB 内存、2 轮迭代、单线程），和 OWASP 的推荐下限一致。
   哈希串里带着算法和参数，以后调高参数时旧哈希照样能验。 */

import { hash, verify } from "@node-rs/argon2";
import type { Algorithm } from "@node-rs/argon2";

// 库把 Algorithm 声明成了环境常量枚举，这里引用不到它的值，所以按定义写成数字（Argon2d = 0，Argon2i = 1，Argon2id = 2）
const ARGON2ID = 2 satisfies Algorithm;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { algorithm: ARGON2ID });
}

export async function verifyPassword(digest: string, password: string): Promise<boolean> {
  try {
    return await verify(digest, password);
  } catch {
    // 哈希串格式不对时按不匹配处理
    return false;
  }
}
