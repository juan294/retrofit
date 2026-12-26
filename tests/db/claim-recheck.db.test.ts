import { expect, it } from "vitest";
import { createSupabaseAccountData } from "@/lib/accounts/supabase";
import { sha256Hex } from "@/lib/security/tokens";
import { createServiceClient } from "@/lib/supabase/client";
import { newAccount } from "./new-account";
import { holdTransaction, query, waiterOf } from "./psql";

const url = process.env.SUPABASE_GATE_URL;
const serviceRoleKey = process.env.SUPABASE_GATE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) throw new Error("Run the claim lock tests through pnpm test:db on the disposable gate stack.");
const admin = createServiceClient({ url, serviceRoleKey });
const data = createSupabaseAccountData({ url, serviceRoleKey });

it("rechecks the counted timestamp after a concurrent verification releases its lock", async () => {
  const owner = await newAccount(admin);
  const host = `lock-${crypto.randomUUID()}.example.test`;
  const tokenHash = sha256Hex(host);
  await data.ensureProfile(owner);
  const claim = await data.createClaim(owner, { host, method: "dns", tokenHash });
  if (claim.outcome !== "created") throw new Error(claim.outcome);
  const id = claim.claim.id;
  const countedAt = "2026-03-01T04:41:00.000Z";
  expect((await data.verifyClaim(id, { tokenHash, checkedAt: countedAt })).outcome).toBe("verified");
  const startedAt = "2026-03-03T04:41:00.000Z";
  const passedAt = "2026-03-03T04:41:01.000Z";
  const held = await holdTransaction(`select public.verify_claim('${id}', '${tokenHash}', '${passedAt}')`);
  const attempt = data.recordClaimFailure(id, {
    tokenHash, checkedAt: "2026-03-03T04:41:02Z", result: "record_missing", detail: null,
    scheduled: { startedAt, status: "verified", countedAt },
  });
  try {
    const waiting = await waiterOf(held.pid);
    expect(await query(`select locktype from pg_locks where pid = ${waiting} and not granted`)).toBe("advisory");
  } finally {
    await held.release();
  }
  expect((await attempt).outcome).toBe("stale");
  expect(await data.getClaim(owner, id)).toMatchObject({ lastResult: "verified", lastCheckedAt: passedAt, failures: 0 });
}, 30_000);
