import { acceptsFormValues, formValueRefusal, inspectLiveForm, loadFormInventory, repeatRefusal } from "./form-submit.js";

export { loadFormInventory };

const PREVIEW_TITLE = "Preview only: nothing will be sent";
const presentation = {
  booking: ["Review your booking request", "Request a table"],
  order: ["Review your order", "Place order"],
  contact: ["Review your message", "Send message"],
  signup: ["Review your sign-up", "Sign up"],
  other: ["Review the form", "Send form"],
};
const boundedTypes = new Set(["date", "month", "number"]);
const personalTypes = new Set(["text", "email", "tel", "url", "search", ...boundedTypes]);

const states = new WeakMap();
export function formReviewState(inventory) {
  let state = states.get(inventory);
  if (!state) {
    state = { pending: null, reviewing: false, executing: false, unknown: new Set() };
    states.set(inventory, state);
  }
  return state;
}

export function actionKey(action, args) {
  return JSON.stringify([action.name, Object.keys(args).sort().map(key => [key, args[key]])]);
}

function element(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function applyStyle() {
  const href = new URL("./form-dialog.css", import.meta.url).href;
  if (Array.from(document.querySelectorAll("link[rel=stylesheet]")).some(link => link.href === href)) return;
  const stylesheet = element("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = href;
  document.head.append(stylesheet);
}

function chosenLabel(field, value) {
  return field.options?.find(option => option.value === value)?.label || String(value);
}

function createInput(field) {
  if (field.type === "select" || field.type === "radio") {
    const select = element("select");
    const prompt = element("option", "Choose an option");
    prompt.value = "";
    select.append(prompt);
    for (const [index, { value, label }] of (field.options ?? []).entries()) {
      if (!value && field.type === "select" && field.required) continue;
      const option = element("option", label || value || "Empty choice");
      option.value = String(index + 1);
      select.append(option);
    }
    return select;
  }
  if (field.type === "textarea") return element("textarea");
  const input = element("input");
  input.type = personalTypes.has(field.type) ? field.type : "text";
  if (boundedTypes.has(field.type)) {
    if (field.min !== undefined) input.min = field.min;
    if (field.max !== undefined) input.max = field.max;
    // The live form still checks the exact step and its original base after review.
    input.step = "any";
  }
  if (input.type === "email" && Object.hasOwn(field.nativeConstraints ?? {}, "multiple")) input.multiple = true;
  return input;
}

/**
 * Collect personal details in a native modal. A decline resolves with null.
 * @param {object} action
 * @param {object} args
 * @param {{mode?: string, signal?: AbortSignal, callerOrigin?: string, cancelLabel?: string}} options
 */
export function showFormDialog(action, args, { mode = "installed", signal, callerOrigin, cancelLabel = "Don't send" } = {}) {
  if (signal?.aborted) return Promise.resolve(null);
  applyStyle();
  return new Promise(resolve => {
    const [title, confirm] = presentation[action.kind] ?? presentation.other;
    const dialog = element("dialog");
    dialog.className = callerOrigin ? "retrofit-form-dialog retrofit-form-dialog-partner" : "retrofit-form-dialog";
    const heading = element("h2", mode === "dryRun" ? PREVIEW_TITLE : title);
    heading.id = "retrofit-form-title";
    heading.tabIndex = -1;
    heading.autofocus = true;
    dialog.setAttribute("aria-labelledby", heading.id);

    const description = element("p", mode === "dryRun"
      ? "Review the values and try the form here. The owner can install the assistant to send requests."
      : `Check the values before sending this form to ${new URL(action.actionUrl).host}.`);
    const form = element("form");
    form.method = "dialog";

    const details = element("dl");
    details.className = "retrofit-form-values";
    for (const field of action.agentFields) {
      if (Object.hasOwn(args, field.name)) {
        details.append(element("dt", field.label), element("dd", chosenLabel(field, args[field.name])));
      }
    }
    if (details.children.length) form.append(details);

    const inputs = new Map();
    if (action.personalFields.length) {
      const fieldset = element("fieldset");
      fieldset.append(element("legend", "Your details"));
      for (const field of action.personalFields) {
        const input = createInput(field);
        input.required = field.required;
        if (field.autocomplete) input.autocomplete = field.autocomplete;
        if ("maxLength" in input && Number.isInteger(field.maxLength)) input.maxLength = field.maxLength;
        const label = element("label");
        label.append(element("span", field.label), input);
        fieldset.append(label);
        inputs.set(field.name, () => {
          if (field.type !== "select" && field.type !== "radio") return input.value;
          return input.value ? field.options[Number(input.value) - 1].value : undefined;
        });
      }
      form.append(fieldset);
    }

    const buttons = element("div");
    buttons.className = "retrofit-form-buttons";
    const decline = element("button", cancelLabel);
    decline.type = "button";
    const submit = element("button", mode === "dryRun" ? PREVIEW_TITLE : confirm);
    submit.type = "submit";
    buttons.append(decline, submit);
    form.append(buttons);
    dialog.append(heading, description);
    if (callerOrigin) {
      dialog.append(element("p", `Requested by ${new URL(callerOrigin).host}. Your details go only to this site. The requesting site receives the outcome.`));
    }
    dialog.append(form);

    const finish = value => {
      signal?.removeEventListener("abort", cancel);
      dialog.removeEventListener("close", cancel);
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };
    const cancel = () => finish(null);
    form.addEventListener("submit", event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      finish(Object.fromEntries([...inputs].flatMap(([name, read]) => {
        const value = read();
        return value === undefined ? [] : [[name, value]];
      })));
    });
    decline.addEventListener("click", cancel);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      cancel();
    });
    dialog.addEventListener("close", cancel, { once: true });
    signal?.addEventListener("abort", cancel, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

function displayReceipt({ summary, reference, details = [] }) {
  const chat = document.querySelector("#ns-msgs");
  if (!chat) return;
  const message = element("div");
  message.className = "retrofit-form-receipt";
  message.setAttribute("data-retrofit-form-receipt", "");
  const status = element("p", reference ? `${summary} Reference ${reference}.` : summary);
  status.setAttribute("role", "status");
  message.append(status);
  if (details.length) {
    const response = element("details");
    response.append(element("summary", "Site response"), ...details.map(line => element("p", line)));
    message.append(response);
  }
  chat.append(message);
  chat.scrollTop = chat.scrollHeight;
}

/**
 * Undefined delegates to the original runtime review for actions we do not own.
 * @param {any[]} items
 * @param {object} inventory
 * @param {{signal?: AbortSignal, ask?: typeof showFormDialog, onReceipt?: typeof displayReceipt}} options
 */
export async function reviewFormAction(items, inventory, { signal, ask = showFormDialog, onReceipt = displayReceipt } = {}) {
  const item = items.find(item => item.origin === location.origin && item.effect === "irreversible" &&
    inventory.actions.some(action => action.name === item.action));
  if (!item) return undefined;
  if (items.length !== 1) throw new Error("Review one form at a time.");
  const action = inventory.actions.find(action => action.name === item.action);
  const state = formReviewState(inventory);
  const key = actionKey(action, item.arguments);
  if (state.unknown.has(key)) throw new Error(repeatRefusal);
  if (state.reviewing || state.pending || state.executing) throw new Error("Finish reviewing the current form first.");
  if (signal?.aborted) return false;

  state.reviewing = true;
  try {
    if (inventory.mode === "installed") {
      const live = await inspectLiveForm(action, signal);
      if (!acceptsFormValues(action, live, item.arguments)) throw new Error(formValueRefusal(action));
    }
    const personal = await ask(action, item.arguments, { mode: inventory.mode, signal });
    if (personal === null || signal?.aborted) return false;
    const pending = { key, personal: inventory.mode === "installed" ? personal : {}, onReceipt, signal, timer: null };
    // A native review grants one immediate execution. It does not leave saved personal details behind.
    pending.timer = setTimeout(() => {
      if (state.pending === pending) state.pending = null;
    }, 1_000);
    state.pending = pending;
    return true;
  } catch (error) {
    if (signal?.aborted) return false;
    throw error;
  } finally {
    state.reviewing = false;
  }
}

/**
 * @param {object} engine
 * @param {{signal?: AbortSignal}} options
 */
export async function installFormReview(engine, { signal } = {}) {
  const inventory = await loadFormInventory();
  if (signal?.aborted || !inventory.actions.length) return () => {};
  const controller = new AbortController();
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  const original = engine.onActionConfirm;
  const confirm = async items => {
    if (active.aborted) return false;
    const decision = await reviewFormAction(items, inventory, { signal: active });
    return decision ?? original?.call(engine, items) ?? false;
  };
  engine.onActionConfirm = confirm;
  return () => {
    controller.abort();
    const state = formReviewState(inventory);
    if (state.pending?.signal === active) {
      clearTimeout(state.pending.timer);
      state.pending = null;
    }
    if (engine.onActionConfirm === confirm) engine.onActionConfirm = original;
  };
}
