import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createAdvisoryLocker,
  hashKeyToInt31,
  releaseAdvisoryLock,
  tryAcquireAdvisoryLock,
  withAdvisoryLock,
} from "../src/advisoryLock.js";

describe("hashKeyToInt31", () => {
  it("stays strictly inside 31-bit non-negative PostgreSQL integer bounds", () => {
    const samples = [
      "sync:R2026524:28089",
      "tour:R2026001:46046",
      "another-key-that-might-overflow-32-bit-signed-int",
      "x",
    ];
    for (const key of samples) {
      const id = hashKeyToInt31(key);
      assert.ok(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff, `Out of bounds id ${id}`);
    }
    assert.equal(hashKeyToInt31("sync:1"), hashKeyToInt31("sync:1"));
  });

  it("rejects empty or non-string keys", () => {
    assert.throws(() => hashKeyToInt31(""), /non-empty string/);
    assert.throws(() => hashKeyToInt31(null), /non-empty string/);
  });
});

describe("PostgreSQL advisory locking, withAdvisoryLock, and fallback", () => {
  it("issues pg_try_advisory_lock and pg_advisory_unlock and releases on errors", async () => {
    const held = new Set();
    const mockPool = {
      async query(sql, params) {
        const id = params[0];
        if (sql.includes("pg_try_advisory_lock")) {
          if (held.has(id)) return { rows: [{ acquired: false }] };
          held.add(id);
          return { rows: [{ acquired: true }] };
        }
        held.delete(id);
        return { rows: [] };
      },
    };

    const first = await tryAcquireAdvisoryLock("tour:R2026001:p1", mockPool);
    const contended = await tryAcquireAdvisoryLock("tour:R2026001:p1", mockPool);
    assert.equal(first, true);
    assert.equal(contended, false);
    await releaseAdvisoryLock("tour:R2026001:p1", mockPool);

    const ran = await withAdvisoryLock("tour:R2026001:p1", async () => "ok", mockPool);
    assert.deepEqual(ran, { acquired: true, value: "ok" });
    assert.equal(held.size, 0);

    await assert.rejects(
      () =>
        withAdvisoryLock(
          "tour:R2026001:p1",
          async () => {
            throw new Error("boom");
          },
          mockPool
        ),
      /boom/
    );
    assert.equal(held.size, 0);
  });

  it("falls back to an in-process Set when pool is omitted or throws", async () => {
    const failingPool = {
      async query() {
        throw new Error("connection refused");
      },
    };

    const locker = createAdvisoryLocker(failingPool);
    assert.equal(await locker.tryAcquire("job:1"), true);
    assert.equal(await locker.tryAcquire("job:1"), false);
    await locker.release("job:1");
    assert.deepEqual(await locker.withLock("job:1", () => 42), { acquired: true, value: 42 });

    const localOnly = createAdvisoryLocker();
    assert.equal(await localOnly.tryAcquire("local:a"), true);
    assert.deepEqual(await localOnly.withLock("local:a", () => 99), {
      acquired: false,
      value: undefined,
    });
    await localOnly.release("local:a");
  });
});
