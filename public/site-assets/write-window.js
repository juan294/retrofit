import { validateData } from "../runtime/actions.js";
import { actionKey, formReviewState, showFormDialog } from "../form-dialog.js";
import { acceptsFormValues, formValueRefusal, inspectLiveForm, repeatRefusal, submitConfirmedForm } from "../form-submit.js";

const refuse = reason => ({ ok: false, reason });
const closedBeforeSend = "The confirmation window closed before sending.";
const deniedOrigin = "This site did not allow the requesting origin to submit forms.";

/** Validate and confirm in the owner's popup, then return a receipt safe for the partner model. */
export async function executeWriteWindow(form, callerOrigins, args, { callerOrigin, signal } = {}, { ask = showFormDialog } = {}) {
  if (!callerOrigin || callerOrigin === "*" || !callerOrigins.includes(callerOrigin)) return refuse(deniedOrigin);
  const opener = window.opener;
  const connected = () => opener && opener === window.opener && !opener.closed;
  if (window.top !== window || !connected()) {
    return refuse("Open this action in the site's own confirmation window.");
  }
  if (new URL(form.pageUrl).origin !== location.origin || new URL(form.actionUrl).origin !== location.origin) {
    return refuse("This form can be submitted only on the site's own origin.");
  }
  try {
    validateData(form.inputSchema, args);
  } catch {
    return refuse(`Check the form arguments and use the page: ${form.pageUrl}`);
  }
  if (signal?.aborted) return refuse(closedBeforeSend);
  // This guard lasts only as long as this confirmation window.
  const { unknown } = formReviewState(form);
  const key = actionKey(form, args);
  if (unknown.has(key)) return refuse(repeatRefusal);

  const controller = new AbortController();
  const close = () => controller.abort();
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  window.addEventListener("pagehide", close, { once: true });
  try {
    let live;
    try {
      live = await inspectLiveForm(form, active);
    } catch (error) {
      return refuse(active.aborted ? closedBeforeSend : error.message);
    }
    if (active.aborted || !connected()) return refuse(closedBeforeSend);
    if (!acceptsFormValues(form, live, args)) return refuse(formValueRefusal(form));
    document.title = `Confirm a request · ${location.host}`;
    const personal = await ask(form, args, { callerOrigin, signal: active, cancelLabel: "Cancel" });
    if (active.aborted || !connected()) return refuse(closedBeforeSend);
    if (personal === null) {
      return refuse(form.kind === "booking" ? "The visitor cancelled. Nothing was booked." : "The visitor cancelled. Nothing was sent.");
    }

    const result = await submitConfirmedForm(form, args, personal, {
      signal: active, canSend: connected, onUnknown: () => unknown.add(key),
    });
    // The site can echo details even in a reference. Only fixed outcome text returns to the caller.
    return result.ok ? { ok: true, kind: form.kind, summary: result.summary } : refuse(result.reason);
  } finally {
    window.removeEventListener("pagehide", close);
  }
}
