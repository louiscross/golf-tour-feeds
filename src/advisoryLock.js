import { logger } from "./logger.js";

const localLocks = new Set();

/**
 * Generates a deterministic signed 31-bit non-negative integer hash (0 to 2147483647),
 * avoiding int32 overflow edge cases with Math.abs(-2147483648) in PostgreSQL.
 */
export function hashKeyToInt31(keyStr) {
  if (!keyStr || typeof keyStr !== "string") {
    throw new Error("Lock key must be a non-empty string.");
  }
  let hash = 0;
  for (let i = 0; i < keyStr.length; i++) {
    hash = (hash << 5) - hash + keyStr.charCodeAt(i);
    hash |= 0;
  }
  return hash & 0x7fffffff;
}

/**
 * Attempts to acquire a PostgreSQL advisory lock, falling back to an in-process Set
 * when no pool is passed or if the database query fails.
 */
export async function tryAcquireAdvisoryLock(keyStr, pool = null, lockSet = localLocks) {
  const lockId = hashKeyToInt31(keyStr);

  if (pool && typeof pool.query === "function") {
    try {
      const res = await pool.query("SELECT pg_try_advisory_lock($1) AS acquired", [lockId]);
      const acquired = res?.rows?.[0]?.acquired === true;
      if (!acquired) {
        logger.warn(`PostgreSQL advisory lock denied for key "${keyStr}" (lockId: ${lockId})`);
      }
      return acquired;
    } catch (err) {
      logger.error(`Failed to acquire Postgres advisory lock for "${keyStr}"`, err);
      if (lockSet.has(keyStr)) return false;
      lockSet.add(keyStr);
      return true;
    }
  }

  if (lockSet.has(keyStr)) {
    return false;
  }
  lockSet.add(keyStr);
  return true;
}

/**
 * Releases a PostgreSQL advisory lock and clears the local fallback lock state.
 */
export async function releaseAdvisoryLock(keyStr, pool = null, lockSet = localLocks) {
  const lockId = hashKeyToInt31(keyStr);

  if (pool && typeof pool.query === "function") {
    try {
      await pool.query("SELECT pg_advisory_unlock($1)", [lockId]);
    } catch (err) {
      logger.error(`Failed to release Postgres advisory lock for "${keyStr}"`, err);
    }
  }
  lockSet.delete(keyStr);
}

/**
 * Runs an async callback under an advisory lock and guarantees release in finally.
 */
export async function withAdvisoryLock(keyStr, taskFn, pool = null, lockSet = localLocks) {
  if (typeof taskFn !== "function") {
    throw new Error("taskFn must be a function.");
  }
  const acquired = await tryAcquireAdvisoryLock(keyStr, pool, lockSet);
  if (!acquired) {
    return Object.freeze({ acquired: false, value: undefined });
  }
  try {
    const value = await taskFn();
    return Object.freeze({ acquired: true, value });
  } finally {
    await releaseAdvisoryLock(keyStr, pool, lockSet);
  }
}

/**
 * Creates a scoped advisory locker bound to an optional PostgreSQL pool.
 */
export function createAdvisoryLocker(pool = null) {
  const scopedLocks = new Set();
  return Object.freeze({
    tryAcquire: (keyStr) => tryAcquireAdvisoryLock(keyStr, pool, scopedLocks),
    release: (keyStr) => releaseAdvisoryLock(keyStr, pool, scopedLocks),
    withLock: (keyStr, taskFn) => withAdvisoryLock(keyStr, taskFn, pool, scopedLocks),
  });
}
