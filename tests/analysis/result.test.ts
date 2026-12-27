import { expect, it, vi } from "vitest";
import { copiedView, readAnalysisView } from "@/lib/analysis/record";
import { fullResult } from "@/lib/analysis/result";
import { isReportView } from "@/components/analysis/poll";
import legacy from "../fixtures/reports/shop-score-v1.json";
import { storeAnalysis, testDeps } from "../helpers/server-deps";
import { shopSnapshot } from "../helpers/shop-snapshot";

it("reuses a large copy without a job read and keeps the v1 score when a bundle is refused", async () => {
  const deps = testDeps();
  const snapshot = shopSnapshot(1000);
  expect(Buffer.byteLength(JSON.stringify(snapshot))).toBe(285_549);
  const a = await storeAnalysis(deps, { inputOrigin: snapshot.source, snapshot, readyAt: deps.clock(), score: legacy });
  const get = vi.spyOn(deps.store, "get");
  const copy = copiedView(a, deps.clock())!;
  const result = fullResult(copy, deps.config);
  expect(result.bundleReady).toBe(true);
  expect(result.report).toMatchObject(legacy);
  expect(isReportView(result.report)).toBe(true);
  expect(JSON.stringify(result)).not.toContain("T-shirt");
  expect(fullResult(await readAnalysisView(deps, a), deps.config)).toEqual(result);
  expect(get).not.toHaveBeenCalled();

  const denied = copiedView({ ...a, snapshot: { ...snapshot, host: "invalid host" } }, deps.clock())!;
  expect(fullResult(denied, deps.config)).toEqual({ report: result.report, bundleReady: false });
  expect(() => copiedView(a, NaN)).toThrow();
  expect(() => copiedView({ ...a, expiresAt: NaN }, deps.clock())).toThrow();
  const expired = copiedView(a, a.expiresAt)!;
  expect(expired.status).toBe("expired");
  expect(fullResult(expired, deps.config)).toEqual({ report: null, bundleReady: false });
});
