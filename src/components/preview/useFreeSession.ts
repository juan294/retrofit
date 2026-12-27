"use client";

import { useEffect, useState } from "react";
import { FREE_PLACEHOLDER_KEY, JUDGE_UNAVAILABLE_MESSAGE, UNAVAILABLE_MESSAGE } from "@/lib/inference/errors";
import type { Inference } from "./Preview";

export const RENEW_EVERY_MS = 30 * 60 * 1000;

export type FreePool = "public" | "judge";
export type FreeState =
  | { readonly status: "starting" }
  | { readonly status: "ready"; readonly inference: Inference; readonly pool: FreePool; readonly startedAt: number; readonly retry: () => void }
  | { readonly status: "unavailable"; readonly message: string; readonly retry: () => void };

/** A judge is never told to bring a key. */
export const unavailableText = (pool: FreePool | null) => (pool === "judge" ? JUDGE_UNAVAILABLE_MESSAGE : UNAVAILABLE_MESSAGE);

type Session = { pool: FreePool; expiresAt: number };
type Answer = { session: Session } | { refusal: string };

async function startSession(signal: AbortSignal): Promise<Answer> {
  const res = await fetch("/api/inference/session", { method: "POST", credentials: "same-origin", signal });
  const body = await res.json() as { message?: unknown; pool?: unknown; expiresAt?: unknown } | null;
  if (!res.ok) return { refusal: typeof body?.message === "string" && body.message.trim() ? body.message : UNAVAILABLE_MESSAGE };
  if (body?.pool !== "judge" && body?.pool !== "public") return { refusal: UNAVAILABLE_MESSAGE };
  const expiresAt = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : NaN;
  if (!(expiresAt > Date.now())) return { refusal: unavailableText(body.pool) };
  return { session: { pool: body.pool, expiresAt } };
}

async function freeModel(signal: AbortSignal): Promise<string | null> {
  const res = await fetch("/api/inference/v1/models", { credentials: "same-origin", cache: "no-store", signal });
  const body = await res.json() as { data?: { id?: unknown }[] } | null;
  const id = Array.isArray(body?.data) && body.data[0]?.id;
  return res.ok && typeof id === "string" && id.trim() ? id.trim() : null;
}

/** Bound headers and body together. A component unmount cancels all remaining reads. */
async function timed<T>(owner: AbortSignal, read: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    return await read(AbortSignal.any([controller.signal, owner]));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function useFreeSession(active: boolean): FreeState {
  const [state, setState] = useState<FreeState>({ status: "starting" });
  const [reuse, setReuse] = useState<{ session?: Session; model?: string } | null>(null);
  useEffect(() => {
    if (!active) {
      setReuse(null);
      setState({ status: "starting" });
      return;
    }
    const owner = new AbortController();
    const { signal } = owner;
    let pending = false;
    let current = reuse?.session;
    let timer: ReturnType<typeof setInterval> | undefined;
    // Renewal can change the pool (judge activation in another tab). Keep the live inference and conversation.
    async function renew() {
      if (pending || signal.aborted) return;
      pending = true;
      const answer = await timed(signal, startSession);
      pending = false;
      if (signal.aborted) return;
      current = answer && "session" in answer ? answer.session : undefined;
      if (current) {
        const { pool } = current;
        setState(s => s.status === "ready" && s.pool !== pool ? { ...s, pool } : s);
      }
    }
    const onVisible = () => document.visibilityState === "visible" && void renew();
    async function begin() {
      setState({ status: "starting" });
      const startedAt = Date.now();
      const [answer, id] = await Promise.all([
        current ? { session: current } : timed(signal, startSession),
        reuse?.model || timed(signal, freeModel),
      ]);
      if (signal.aborted) return;
      current = answer && "session" in answer ? answer.session : undefined;
      const retry = () => {
        if (signal.aborted) return;
        const now = Date.now();
        setReuse({
          // A new timer starts when setup succeeds. The existing cookie must last through that renewal.
          session: !pending && current && current.expiresAt > now + RENEW_EVERY_MS + 30_000 ? current : undefined,
          model: id && now - startedAt < RENEW_EVERY_MS ? id : undefined,
        });
      };
      if (!current || !id || current.expiresAt <= Date.now()) {
        const message = answer && "refusal" in answer ? answer.refusal : unavailableText(current?.pool ?? null);
        setState({ status: "unavailable", message, retry });
        return;
      }
      const inference = { router: `${window.location.origin}/api/inference/v1`, key: FREE_PLACEHOLDER_KEY, model: id };
      setState({ status: "ready", pool: current.pool, inference, startedAt, retry });
      timer = setInterval(renew, RENEW_EVERY_MS);
      document.addEventListener("visibilitychange", onVisible);
    }
    void begin();
    return () => {
      owner.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, reuse]);
  return state;
}
