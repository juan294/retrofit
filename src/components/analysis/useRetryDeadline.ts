"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Wake the control at its deadline, including after a suspended tab or a wait longer than a browser timer. */
export function useRetryDeadline(retryAt?: string): boolean {
  const at = retryAt ? Date.parse(retryAt) : NaN;
  const subscribe = useCallback((changed: () => void) => {
    if (!Number.isFinite(at)) return () => {};
    let timer: number | undefined;
    function check() {
      window.clearTimeout(timer);
      const remaining = at - Date.now();
      if (remaining > 0) timer = window.setTimeout(check, Math.min(remaining, 2_147_483_647));
      changed();
    }
    document.addEventListener("visibilitychange", check);
    check();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [at]);
  return useSyncExternalStore(subscribe, () => at > Date.now(), () => false);
}
