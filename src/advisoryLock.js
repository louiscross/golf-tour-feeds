import { pool, isDbEnabled } from "./db.js";
import { logger } from "./logger.js";

// In-memory lock fallback set when PostgreSQL is disabled
const localLocks = new Set();

/**
 * Generates a deterministic 32-bit signed integer hash from a string key
 */
function hashKeyToBigInt(keyStr) {
  let hash = 0;
  for (let i = 0; i < keyStr.length; i++) {
    const char = keyStr.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash |= 0; // Convert to 32bit integer
  }
  return Math.abs(hash);
}

/**
 * Attempts to acquire an advisory lock for a key (e.g. "sync:R2026524:28089").
 * Returns true if lock was successfully acquired, false if another process holds it.
 */
export async function tryAcquireAdvisoryLock(keyStr) {
  const lockId = hashKeyToBigInt(keyStr);

  if (isDbEnabled() && pool) {
    try {
      const res = await pool.query("SELECT pg_try_advisory_lock($1) AS acquired", [lockId]);
      const acquired = res.rows[0]?.acquired === true;
      if (!acquired) {
        logger.warn(`[Lock] PostgreSQL advisory lock denied for key: "${keyStr}" (lockId: ${lockId})`);
      }
      return acquired;
    } catch (err) {
      logger.error(`[Lock] Failed to acquire Postgres advisory lock for "${keyStr}"`, err);
      // Fallback to local lock if query fails
      if (localLocks.has(keyStr)) return false;
      localLocks.add(keyStr);
      return true;
    }
  } else {
    // Memory lock fallback
    if (localLocks.has(keyStr)) {
      return false;
    }
    localLocks.add(keyStr);
    return true;
  }
}

/**
 * Releases an advisory lock for a key
 */
export async function releaseAdvisoryLock(keyStr) {
  const lockId = hashKeyToBigInt(keyStr);

  if (isDbEnabled() && pool) {
    try {
      await pool.query("SELECT pg_advisory_unlock($1)", [lockId]);
    } catch (err) {
      logger.error(`[Lock] Failed to release Postgres advisory lock for "${keyStr}"`, err);
    }
  }
  localLocks.delete(keyStr);
}
