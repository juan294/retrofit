import { expect, it, vi } from "vitest";

it("binds the current scorer after a development reload and keeps the existing store and sessions", async () => {
  vi.stubEnv("NODE_ENV", "development");
  try {
    const first = await import("@/lib/server/runtime");
    const before = first.getServerDeps();
    vi.resetModules();
    const reloaded = await import("@/lib/server/runtime");
    const { scoreSnapshot } = await import("@/lib/score/score");
    const after = reloaded.getServerDeps();

    expect(before.score).not.toBe(scoreSnapshot);
    expect(after.score).toBe(scoreSnapshot);
    expect(after.config).toBe(before.config);
    expect(after.store).toBe(before.store);
    expect(after.accounts).toBe(before.accounts);
  } finally {
    vi.unstubAllEnvs();
  }
});
