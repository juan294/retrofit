import { registerContent } from "./catalog.js";
import { actionKey, formReviewState } from "./form-dialog.js";
import { loadFormInventory, repeatRefusal, submitConfirmedForm } from "./form-submit.js";

const FORM_EXECUTE_TIMEOUT_MS = 15_000;

export function registerFormActions(actions, inventory) {
  for (const form of inventory.actions) {
    actions.register({
      name: form.name,
      description: form.description,
      inputSchema: form.inputSchema,
      effect: "irreversible",
      availability: "local-only",
      timeoutMs: FORM_EXECUTE_TIMEOUT_MS,
      async execute(args, { signal } = {}) {
        const state = formReviewState(inventory);
        const key = actionKey(form, args);
        const refused = reason => ({ ok: false, reason, pageUrl: form.pageUrl });
        if (state.unknown.has(key)) return refused(repeatRefusal);
        const approval = state.pending;
        if (!approval || approval.key !== key || approval.signal?.aborted) return refused("Confirm this request in the form dialog before sending.");
        state.pending = null;
        clearTimeout(approval.timer);
        if (inventory.mode === "dryRun") {
          return {
            ok: true, dryRun: true,
            wouldSend: [...form.agentFields.filter(field => Object.hasOwn(args, field.name)), ...form.personalFields].map(field => field.label),
            message: "Preview only: nothing was sent. Install the assistant on the site to send requests.",
          };
        }
        if (inventory.mode !== "installed") return refused("This installation cannot send the form.");
        state.executing = true;
        const signals = [signal, approval.signal].filter(Boolean);
        try {
          return await submitConfirmedForm(form, args, approval.personal, {
            signal: signals.length ? AbortSignal.any(signals) : undefined,
            onUnknown: () => state.unknown.add(key),
            onReceipt: approval.onReceipt,
          });
        } finally {
          state.executing = false;
        }
      },
    });
  }
}

export async function registerActions(actions) {
  // The host serves the unchanged vendored content module from this same directory.
  const contentUrl = new URL("./content-actions.js", import.meta.url).href;
  const content = await import(/* @vite-ignore */ contentUrl);
  await registerContent(content.ContentActions, actions);
  registerFormActions(actions, await loadFormInventory());
}
