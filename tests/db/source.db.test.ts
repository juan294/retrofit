import { expect, it } from "vitest";
import { createSupabaseStore } from "@/lib/store/supabase";
import { createServiceClient } from "@/lib/supabase/client";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { testDeps } from "../helpers/server-deps";
import { HOST, listedAnalysis, snapshotOf } from "../publish/setup";
import { publishSource } from "@/lib/publish/publish";
import { newAccount } from "./new-account";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run with pnpm test:db");
const admin = createServiceClient({ url, serviceRoleKey });
const store = createSupabaseStore(admin);
const accounts = createSupabaseAccountData(admin);
const fetchedAt = "2026-12-20T01:00:00.000Z";

it("returns only owned metadata in request order and rechecks the full first tie", async () => {
  const accountId = await newAccount(admin);
  const d = testDeps({ store, accounts });
  const a = await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetchedAt, "old"), listedHost: "wrong.example.net", accountId });
  const b = await listedAnalysis(d, { snapshot: snapshotOf(HOST, fetchedAt, "winner"), listedHost: "typed.example.net", accountId });
  const bad = snapshotOf(HOST, "2026-12-22T01:00:00.000Z");
  bad.pages[0]!.status = 503;
  const c = await listedAnalysis(d, { snapshot: bad, accountId });
  const foreign = await listedAnalysis(d, { snapshot: bad, accountId: await newAccount(admin) });
  const result = await admin.rpc("store_analysis_candidates", { p_account: accountId, p_ids: [b.id, foreign.id, a.id, c.id] });
  expect(result.error).toBeNull();
  const expected = (record: typeof a) => ({ id: record.id, version: 1, expiresAt: record.expiresAt, host: HOST, fetchedAt, complete: true });
  expect(result.data).toEqual([expected(b), expected(a), { ...expected(c), fetchedAt: bad.fetchedAt, complete: false }]);
  const chosen = await publishSource(d, accountId, HOST);
  expect(chosen.analysis?.id).toBe(b.id);
  expect(chosen.analysis?.snapshot.pages[0]?.text).toBe("winner");
  const excess = await admin.rpc("store_analysis_candidates", { p_account: accountId, p_ids: Array(51).fill(a.id) });
  expect(excess.data).toEqual([]);
});
