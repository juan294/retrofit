"use client";

import { createContext, useContext, type ReactNode } from "react";

const Session = createContext<string | null>(null);

/** A different session must also replace every locally held receipt and one-time secret. */
export function AccountForms({ binding, children }: { binding: string | null; children: ReactNode }) {
  return <Session.Provider key={binding} value={binding}>{children}</Session.Provider>;
}

export const useSessionBinding = () => useContext(Session);
