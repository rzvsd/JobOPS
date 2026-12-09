import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe.sequential("daily automatic run", () => {
  let tempDir: string;
  let closeDb: (() => void) | undefined;
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "job-ops-auto-run-"));
    vi.resetModules();
    process.env = { ...originalEnv, DATA_DIR: tempDir, NODE_ENV: "test" };
    await import("@server/db/migrate");
    const dbModule = await import("@server/db");
    closeDb = dbModule.closeDb;
    const { db, schema } = dbModule;
    await db.insert(schema.users).values({
      id: "razvan",
      username: "razvan",
      displayName: "razvan",
      passwordHash: "hash",
      passwordSalt: "salt",
    });
    await db.insert(schema.tenantMemberships).values({
      id: "membership-razvan",
      userId: "razvan",
      tenantId: "tenant_default",
      role: "owner",
    });
  });

  afterEach(async () => {
    closeDb?.();
    process.env = { ...originalEnv };
    await rm(tempDir, { recursive: true, force: true });
  });

  async function setHour(hour: string | null) {
    const { runWithRequestContext } = await import("@infra/request-context");
    const settings = await import("@server/repositories/settings");
    await runWithRequestContext(
      { tenantId: "tenant_default", userId: "razvan" },
      () => settings.setSetting("autoRunHour", hour),
    );
  }

  it("does nothing while the daily run is off", async () => {
    const { runDueAutoRuns } = await import("./auto-run");
    const run = vi.fn(async () => ({
      success: true,
      jobsDiscovered: 0,
      jobsProcessed: 0,
    }));
    expect(await runDueAutoRuns(new Date("2026-12-09T08:00:00Z"), run)).toEqual(
      [],
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("runs once a day after the chosen hour", async () => {
    await setHour("6");
    const { runDueAutoRuns } = await import("./auto-run");
    const run = vi.fn(async () => ({
      success: true,
      jobsDiscovered: 3,
      jobsProcessed: 1,
    }));

    // 03:00 UTC = 05:00 Bucharest: too early.
    expect(await runDueAutoRuns(new Date("2026-12-09T03:00:00Z"), run)).toEqual(
      [],
    );
    // 05:00 UTC = 07:00 Bucharest: due.
    expect(await runDueAutoRuns(new Date("2026-12-09T05:00:00Z"), run)).toEqual(
      ["razvan"],
    );
    // Later the same day: already ran.
    expect(await runDueAutoRuns(new Date("2026-12-09T15:00:00Z"), run)).toEqual(
      [],
    );
    // Next day: runs again.
    expect(await runDueAutoRuns(new Date("2026-12-10T05:00:00Z"), run)).toEqual(
      ["razvan"],
    );
    expect(run).toHaveBeenCalledTimes(2);
  });
});
