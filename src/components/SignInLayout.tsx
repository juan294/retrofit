import type { ReactNode } from "react";
import { MonoLabel } from "./ui/Surface";

const STEPS = {
  address: "Step 1 of 3 · Your address",
  link: "Step 2 of 3 · The link",
  confirm: "Step 3 of 3 · Confirm",
};

export function SignInLayout({ step, title, intro, children }: {
  step: keyof typeof STEPS;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <main className="fi-auth-page">
      <header className="fi-auth-copy fi-on-accent">
        <MonoLabel>{STEPS[step]}</MonoLabel>
        <h1 className="fi-display">{title}</h1>
        {intro ? <p>{intro}</p> : null}
      </header>
      <div className="fi-auth-content">{children}</div>
    </main>
  );
}
