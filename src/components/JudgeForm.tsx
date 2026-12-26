"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { JUDGE_UNAVAILABLE, turnOnJudge, type JudgeAnswer } from "./judge";
import { checkJson, postJson, refused } from "./post";
import { StatusMessage } from "./StatusMessage";
import { useHydrated } from "./useHydrated";
import { buttonState, useOneAtATime } from "./useOneAtATime";

async function post(path: string, body: unknown, signal: AbortSignal): Promise<JudgeAnswer> {
  type Session = { pool?: unknown };
  const answer = await postJson<Session>(path, body, { signal });
  if (refused(answer)) return { ok: false, pool: null, message: String(answer.body?.message) };
  const proof = answer.status === 200 && answer.ok && answer.body?.pool === "judge" || signal.aborted
    ? answer : await checkJson<Session>("/api/inference/status", { signal });
  const active = proof.status === 200 && proof.ok && proof.body?.pool === "judge";
  return { ok: active, pool: active ? "judge" : null, message: active ? null : "Retrofit could not confirm judge access. Check your connection and try again." };
}

export function JudgeForm() {
  const hydrated = useHydrated();
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const { busy, run } = useOneAtATime();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const code = String(new FormData(form).get("code") ?? "").trim();
    if (!code) {
      setStatus({ ok: false, text: "Enter the judge code." });
      return;
    }
    await run("judge", async signal => {
      setStatus(null);
      try {
        const judge = await turnOnJudge((path, body) => post(path, body, signal), code);
        if (signal.aborted) return;
        setStatus(judge);
        if (judge.ok && String(new FormData(form).get("code")).trim() === code) form.reset();
      } catch {
        setStatus({ ok: false, text: JUDGE_UNAVAILABLE });
      }
    });
  }

  return (
    <form method="post" onSubmit={submit} className="fi-judge-form fi-auth-form" noValidate>
      <label htmlFor="judge-code" className="fi-mono">Judge code</label>
      <Field
        id="judge-code"
        name="code"
        type="password"
        autoComplete="off"
        aria-describedby="judge-code-status"
      />
      <Button type="submit" display lift {...buttonState(hydrated, busy !== null)}>
        {busy ? "Checking…" : "Turn on judge access"}
      </Button>
      <StatusMessage status={status} id="judge-code-status" />
    </form>
  );
}
