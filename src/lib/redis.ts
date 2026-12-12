import "dotenv/config";
import { Redis } from "@upstash/redis";

/**
 * Upstash Redis (REST) client.
 * Requires UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in the environment.
 * Falls back to a disabled client when the env vars are missing so the app can
 * still boot locally without Redis.
 */
const url = process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN;

export const redisEnabled = Boolean(url && token);

export const redis = redisEnabled
  ? new Redis({ url: url!, token: token! })
  : null;

/**
 * Get a cached JSON value. Returns null when Redis is disabled or on error.
 */
export async function cacheGet<T>(key: string): Promise<T | null> {
  if (!redis) return null;
  try {
    return await redis.get<T>(key);
  } catch (error) {
    console.warn(`[Redis] GET ${key} failed:`, error);
    return null;
  }
}

/**
 * Set a JSON value with a TTL (in seconds). No-op when Redis is disabled.
 */
export async function cacheSet(
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  if (!redis) return;
  try {
    await redis.set(key, value, { ex: ttlSeconds });
  } catch (error) {
    console.warn(`[Redis] SET ${key} failed:`, error);
  }
}
