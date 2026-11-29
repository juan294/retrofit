"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { JUDGE_UNAVAILABLE, turnOnJudge, type JudgeAnswer } from "./judge";
import { StatusMessage } from "./StatusMessage";
import { useHydrated } from "./useHydrated";
import { buttonState, useOneAtATime } from "./useOneAtATime";

async function post(path: string, body: unknown): Promise<JudgeAnswer> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const parsed = (await res.json().catch(() => null)) as { pool?: unknown; message?: unknown } | null;
  return { ok: res.ok, pool: typeof parsed?.pool === "string" ? parsed.pool : null, message: typeof parsed?.message === "string" ? parsed.message : null };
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
    await run("judge", async () => {
      setStatus(null);
      try {
        const judge = await turnOnJudge(post, code);
        setStatus(judge);
        if (judge.ok) form.reset();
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
