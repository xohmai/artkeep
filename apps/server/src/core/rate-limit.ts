/* 速率限制：进程内的固定窗口计数。单个进程够用；以后多实例时换成 Redis 之类的共享存储。 */

export class RateLimiter {
  readonly #hits = new Map<string, { count: number; resetAt: number }>();

  /** 这个窗口里已经记了几次。窗口过了就当作 0 */
  count(key: string, now = Date.now()): number {
    const entry = this.#hits.get(key);
    return entry && now < entry.resetAt ? entry.count : 0;
  }

  /** 记一次，返回 true 表示还在上限内 */
  hit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
    const entry = this.#hits.get(key);
    if (!entry || now >= entry.resetAt) {
      this.#hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    return entry.count <= limit;
  }

  clear(key: string): void {
    this.#hits.delete(key);
  }

  /** 丢掉已经过期的窗口 */
  sweep(now = Date.now()): void {
    for (const [key, entry] of this.#hits) {
      if (now >= entry.resetAt) this.#hits.delete(key);
    }
  }
}
