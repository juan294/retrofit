"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { SAVE_REPORT_TEXT as T } from "@/lib/site/account-texts";
import { useSessionBinding } from "../AccountForms";
import { isUuid } from "@/lib/accounts/id";
import { checkJson, type PostAnswer, refused, unconfirmed, postJson, statusOf, type Status } from "../post";
import { StatusMessage } from "../StatusMessage";
import { useHydrated } from "../useHydrated";
import { buttonState, useOneAtATime } from "../useOneAtATime";

type Receipt = { id?: unknown };

function savedCopy({ ok, status, body }: PostAnswer<Receipt>): boolean {
  return ok && status === 200 && isUuid(body?.id) && body.href === `/account/reports/${body.id}`;
}

/** "Save this report" for a signed-in visitor: copies the ready report to the account (POST /api/account/reports). */
export function SaveReportButton({ analysisId }: { analysisId: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const session = useSessionBinding();
  const { busy, run } = useOneAtATime();
  const [saved, setSaved] = useState(false);
  const hydrated = useHydrated();

  function save() {
    if (saved) return;
    void run("save", async signal => {
      setStatus(null);
      const options = { signal, session };
      const answer = await postJson<Receipt>("/api/account/reports", { analysisId }, options);
      if (signal.aborted) return;
      if (refused(answer)) {
        setStatus(statusOf(answer, T.unavailable, `/r/${analysisId}`));
        return;
      }
      const proof = savedCopy(answer) ? answer : await checkJson<Receipt>(`/api/account/reports?analysisId=${analysisId}`, options);
      if (signal.aborted) return;
      if (!savedCopy(proof)) {
        setStatus(unconfirmed("Retrofit could not confirm the save. Check your saved reports before saving again."));
        return;
      }
      setStatus({ ok: true, text: proof.body?.message === T.alreadySaved ? T.alreadySaved : T.saved, href: "/account", linkText: T.openAccount });
      setSaved(true);
    });
  }

  return (
    <div className="flex flex-col items-start gap-2" data-testid="save-report">
      <Button onClick={save} {...buttonState(hydrated, busy !== null || saved)}>
        {busy ? T.busy : T.button}
      </Button>
      <StatusMessage status={status} />
    </div>
  );
}
