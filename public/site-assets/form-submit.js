// The same-origin submission path shared by the assistant and the site's confirmation window.
const FORM_PAGE_TIMEOUT_MS = 5_000;
const SUBMIT_TIMEOUT_MS = 8_000;
const URL_ENCODED = "application/x-www-form-urlencoded";
const ENCODINGS = new Set([URL_ENCODED, "multipart/form-data"]);
const BUTTON_TYPES = new Set(["submit", "button", "reset", "image"]);
// Match the optional native constraints stored with newly captured form fields.
const FORM_NATIVE_CONSTRAINTS = ["minlength", "pattern", "step", "multiple", "size"];
const SUBMISSION_ATTRIBUTES = [...FORM_NATIVE_CONSTRAINTS, "type", "required", "min", "max", "maxlength", "value"];
const LENGTH_TYPES = new Set(["text", "textarea", "search", "url", "email", "tel"]);
const INERT_LABEL_TAGS = new Set(["script", "style", "noscript", "template", "textarea", "select", "option", "datalist"]);
const BLOCK_LABEL_TAGS = new Set("address article aside blockquote br dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(" "));
const EMAIL = /[A-Z0-9._%+-]{1,64}(?:@|%40)[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63}){0,8}\.[A-Z]{2,24}/gi;

const ownRequest = { mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error" };

// Each check and the send get their own deadline, including the body. A reader
// that ignores cancellation must not hold the dialog open or return a late result.
async function within(ms, signal, run) {
  const controller = new AbortController();
  const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  active.throwIfAborted();
  const deadline = Date.now() + ms;
  const timer = setTimeout(() => controller.abort(), ms);
  let stop;
  const aborted = new Promise((_, reject) => {
    stop = () => reject(active.reason);
    active.addEventListener("abort", stop, { once: true });
  });
  try {
    const result = await Promise.race([aborted, run(active)]);
    if (Date.now() >= deadline) controller.abort();
    active.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
    active.removeEventListener("abort", stop);
  }
}

export const changedForm = ({ pageUrl }) => `This form changed since Retrofit read the site. Use the page: ${pageUrl}`;
export const formValueRefusal = ({ pageUrl }) => `The site cannot accept one of these form values. Check the fields and use the page: ${pageUrl}`;
export const unknownSubmission = "Submission outcome unknown. Check the site before retrying.";
export const repeatRefusal = "Your last request may have gone through. Check your email or the site before you try again.";

let inventory;
/** @param {{signal?: AbortSignal}} options */
export function loadFormInventory({ signal } = {}) {
  inventory ??= (async () => {
    const response = await fetch(new URL("./site-forms.json", import.meta.url), signal ? { ...ownRequest, signal } : ownRequest);
    if (!response.ok) throw new Error("Retrofit could not load the site's form inventory.");
    const data = await response.json();
    if (!["installed", "dryRun"].includes(data.mode) || !Array.isArray(data.actions) || data.actions.length > 6) {
      throw new Error("Retrofit could not read the site's form inventory.");
    }
    return data;
  })().catch(error => {
    inventory = undefined;
    throw error;
  });
  return inventory;
}

class FormOriginError extends Error {}

function ownUrl(value, base = location.href) {
  const url = new URL(value, base);
  if (!["http:", "https:"].includes(url.protocol) || url.origin !== location.origin || url.username || url.password) {
    throw new FormOriginError();
  }
  return url;
}

function cleanLabel(value, limit = 2048) {
  const clean = value.replace(/\s+/g, " ").trim().replace(EMAIL, "[email removed]");
  return clean.length <= limit ? clean : clean.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");
}

function labelContent(node) {
  if (!node) return "";
  if (node.nodeType === 3) return node.nodeValue;
  if (INERT_LABEL_TAGS.has(node.localName)) return "";
  const content = [...node.childNodes].map(labelContent).join("");
  return BLOCK_LABEL_TAGS.has(node.localName) ? ` ${content} ` : content;
}

function templateContents(html) {
  // Template contents remain inert and are never inserted into the page.
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}

async function boundedText(response, limit, signal) {
  signal.throwIfAborted();
  if (!response.body) return "";
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new globalThis.TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return text + decoder.decode();
      length += value.byteLength;
      if (length > limit) throw new Error("The form response exceeds the read limit.");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}

function findLabels(page) {
  const labels = new Map(), ids = new Map();
  for (const label of page.querySelectorAll("label[for]")) {
    const key = label.getAttribute("for");
    if (!labels.has(key)) labels.set(key, label);
  }
  for (const element of page.querySelectorAll("[id]")) {
    const key = element.getAttribute("id");
    if (!ids.has(key)) ids.set(key, element);
  }
  return { labels, ids };
}

function readLabels(control, { labels, ids }) {
  const aria = control.getAttribute("aria-label") ?? "";
  const referenced = (control.getAttribute("aria-labelledby") ?? "").trim().split(/\s+/).slice(0, 10)
    .map(id => cleanLabel(labelContent(ids.get(id)))).filter(Boolean).join(" ");
  const label = cleanLabel(labelContent(labels.get(control.getAttribute("id")))) ||
    cleanLabel(labelContent(control.closest("label"))) || cleanLabel(aria);
  const accessible = cleanLabel(`${aria} ${referenced}`);
  return { label, accessibleLabel: accessible && accessible !== label ? accessible : undefined };
}

function readOptions(control) {
  return Array.from(control.querySelectorAll("option:not([disabled])")).filter(option => !option.closest("optgroup[disabled]")).map(option => {
    const text = option.textContent.trim().replace(/\s+/g, " ");
    return { value: option.getAttribute("value") ?? text, label: cleanLabel(option.getAttribute("label") ?? text, 256) };
  });
}

function readControls(form, labelMaps) {
  const controls = Array.from(form.querySelectorAll("input,textarea,select,button"));
  if (controls.length > 100) return null;
  const fields = new Map();
  const hidden = new Map();
  const elements = new Map();
  for (const control of controls) {
    if (control.matches(":disabled") || control.closest("fieldset[disabled]")) continue;
    const name = control.getAttribute("name");
    const rawType = control.getAttribute("type")?.toLowerCase();
    const type = control.localName === "input" ? rawType || "text"
      : control.localName === "button" ? (rawType === "reset" || rawType === "button" ? rawType : "submit") : control.localName;
    if (["file", "password", "image"].includes(type)) return null;
    if (!name) continue;
    if (BUTTON_TYPES.has(type)) {
      if (type === "submit") return null;
      continue;
    }
    if (type === "hidden") {
      if (hidden.has(name)) return null;
      hidden.set(name, control.getAttribute("value") ?? "");
      continue;
    }
    if (control.closest('[hidden],[aria-hidden="true"],[inert]') || control.hasAttribute("readonly")) return null;
    const first = fields.get(name);
    if (first && (first.type !== "radio" || type !== "radio")) return null;
    if (!elements.has(name)) elements.set(name, []);
    elements.get(name).push(control);
    const labels = readLabels(control, labelMaps);
    const field = first ?? {
      name, type, label: labels.label || labels.accessibleLabel || name,
      accessibleLabel: labels.accessibleLabel, required: false,
    };
    field.required ||= control.hasAttribute("required");
    if (!first) {
      for (const key of ["min", "max", "autocomplete", "placeholder"]) {
        const value = cleanLabel(control.getAttribute(key) ?? "", 256);
        if (value) field[key] = value;
      }
      const maxLength = control.getAttribute("maxlength");
      if (maxLength && /^\d+$/.test(maxLength) && Number.isSafeInteger(Number(maxLength))) field.maxLength = Number(maxLength);
      if (type === "select") field.options = readOptions(control);
    }
    if (type === "radio") {
      const value = control.getAttribute("value") ?? "on";
      (field.options ??= []).push({ value, label: cleanLabel(labels.label || value, 256) });
    }
    fields.set(name, field);
  }
  return { fields, hidden, elements };
}

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function matchesFields(live, expected) {
  if (!live || !same([...live.fields.keys()].sort(), expected.signature) ||
    !same([...live.hidden.keys()].sort(), [...expected.hiddenFields].sort())) return false;
  return [...expected.agentFields, ...expected.personalFields].every(field => {
    const current = live.fields.get(field.name);
    return current && ["type", "label", "required", "min", "max", "maxLength", "autocomplete", "placeholder", "accessibleLabel"]
      .every(key => current[key] === field[key]) &&
      (field.nativeConstraints === undefined || FORM_NATIVE_CONSTRAINTS.every(key =>
        live.elements.get(field.name)[0].getAttribute(key) === (field.nativeConstraints[key] ?? null))) &&
      same(current.options?.map(({ value, label }) => [value, label]), field.options?.map(({ value, label }) => [value, label]));
  });
}

function submissionRules({ hidden, elements }) {
  // Field order, hidden values and default step bases can affect the request.
  return [[...hidden], [...elements].map(([name, controls]) => [name,
    controls.map(control => SUBMISSION_ATTRIBUTES.map(key => control.getAttribute(key))),
  ])];
}

function readLiveForm(page, pageUrl, actionUrl, expected) {
  const baseTag = Array.from(page.querySelectorAll("base[href]"))[0];
  const base = ownUrl(baseTag?.getAttribute("href") || pageUrl, pageUrl);
  const labels = findLabels(page);
  const associatedIds = new Set(Array.from(page.querySelectorAll("[form]"), element => element.getAttribute("form")));
  const matches = [];
  for (const form of Array.from(page.querySelectorAll("form")).slice(0, 50)) {
    if (form.hasAttribute("onsubmit") || form.closest("[data-nsdeploy-ignore],[data-nsdeploy-ui]")) continue;
    if (form.querySelectorAll("[form],[formaction],[formmethod],[formenctype],[dirname],select[multiple]").length) continue;
    const id = form.getAttribute("id");
    if (id && associatedIds.has(id)) continue;
    const rawAction = (form.getAttribute("action") ?? "").trim();
    let candidate;
    try {
      candidate = ownUrl(rawAction || pageUrl, base);
    } catch {
      continue;
    }
    const method = form.getAttribute("method")?.toLowerCase();
    const encoding = form.getAttribute("enctype")?.toLowerCase() || URL_ENCODED;
    if (candidate.href !== actionUrl.href || method !== "post" || encoding !== expected.enctype) continue;
    const live = readControls(form, labels);
    if (matchesFields(live, expected)) matches.push(live);
  }
  const [first, ...others] = matches;
  if (!first) return null;
  if (others.length) {
    const rules = submissionRules(first);
    if (!others.every(match => same(submissionRules(match), rules))) return null;
  }
  return first;
}

export async function inspectLiveForm(action, signal) {
  let pageUrl, actionUrl;
  try {
    pageUrl = ownUrl(action.pageUrl);
    actionUrl = ownUrl(action.actionUrl);
  } catch (error) {
    if (error instanceof FormOriginError) {
      throw new FormOriginError(`This form can be submitted only on the site's own origin. Use the page: ${action.pageUrl}`);
    }
    throw new Error(changedForm(action));
  }
  if (action.method !== "post" || !ENCODINGS.has(action.enctype)) throw new Error(changedForm(action));
  let live;
  try {
    live = await within(FORM_PAGE_TIMEOUT_MS, signal, async active => {
      const response = await fetch(pageUrl, { ...ownRequest, signal: active });
      if (response.status !== 200 || response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/html") {
        void response.body?.cancel().catch(() => {});
        throw new Error();
      }
      const html = await boundedText(response, 1024 * 1024, active);
      if (!html.trim()) throw new Error();
      return readLiveForm(templateContents(html), pageUrl.href, actionUrl, action);
    });
  } catch (error) {
    if (error instanceof FormOriginError) throw new Error(changedForm(action));
    throw new Error(`Retrofit could not check this form. Nothing was sent. Review it again or use the page: ${action.pageUrl}`);
  }
  if (!live) throw new Error(changedForm(action));
  return { actionUrl, hidden: live.hidden, elements: live.elements };
}

function lengthLimit(control, name, fallback) {
  const value = control.getAttribute(name)?.trim();
  return value && /^\d+$/.test(value) ? Number(value) : fallback;
}

function controlAccepts(field, controls, values) {
  const given = Object.hasOwn(values, field.name);
  const value = given ? String(values[field.name]) : "";
  if (field.type === "radio") {
    for (const control of controls) control.checked = given && control.value === value;
    return given ? controls.some(control => control.checked) && controls.every(control => control.checkValidity()) : !field.required;
  }
  if (!value) return !field.required;
  const [control] = controls;
  control.value = value;
  const normalized = field.type === "textarea" ? value.replace(/\r\n?/g, "\n") : value;
  if (control.value !== normalized || !control.checkValidity()) return false;
  // Programmatic assignment does not trigger native minlength and maxlength checks.
  return !LENGTH_TYPES.has(field.type) || (
    control.value.length >= lengthLimit(control, "minlength", 0) &&
    control.value.length <= lengthLimit(control, "maxlength", Infinity)
  );
}

export function acceptsFormValues(action, live, args, personal) {
  return action.agentFields.every(field => controlAccepts(field, live.elements.get(field.name), args)) &&
    (personal === undefined || action.personalFields.every(field => controlAccepts(field, live.elements.get(field.name), personal)));
}

function submitBody(action, args, personal, hidden) {
  const body = action.enctype === URL_ENCODED ? new globalThis.URLSearchParams() : new globalThis.FormData();
  for (const field of action.agentFields) {
    if (Object.hasOwn(args, field.name)) body.append(field.name, String(args[field.name]));
  }
  for (const field of action.personalFields) {
    if (Object.hasOwn(personal, field.name)) body.append(field.name, personal[field.name]);
  }
  for (const [name, value] of hidden) body.append(name, value);
  return body;
}

async function localReceiptDetails(response, personal, hidden, signal) {
  if (!response.headers.get("content-type")?.includes("text/html")) return {};
  try {
    const page = templateContents(await boundedText(response, 32 * 1024, signal));
    if (response.ok) {
      for (const paragraph of page.querySelectorAll("main p")) {
        const found = /^Request received, reference (LL-[A-F0-9]{6})\.$/.exec(paragraph.textContent.trim());
        if (found) return { reference: found[1] };
      }
    }
    const privateValues = [...Object.values(personal), ...hidden.values()]
      .map(value => value.trim()).filter(value => value && value.replace(EMAIL, "") === value).sort((a, b) => b.length - a.length);
    const details = ["title", "h1", "p"].map(selector => {
      const match = Array.from(page.querySelectorAll(selector))[0];
      const text = cleanLabel(match?.textContent ?? "", 512);
      return privateValues.reduce((safe, value) => safe.replaceAll(value, "[removed]"), text);
    }).filter(Boolean);
    return { details: [...new Set(details)] };
  } catch {
    // The site's HTTP status remains useful even when its optional receipt cannot be read.
    return {};
  }
}

export async function submitConfirmedForm(action, args, personal, { signal, canSend = () => true, onUnknown = () => {}, onReceipt = () => {} } = {}) {
  let live;
  try {
    live = await inspectLiveForm(action, signal);
  } catch (error) {
    const reason = signal?.aborted ? "Confirmation closed before sending." : error.message;
    return { ok: false, reason, pageUrl: action.pageUrl };
  }
  if (signal?.aborted || !canSend()) return { ok: false, reason: "Confirmation closed before sending.", pageUrl: action.pageUrl };
  if (!acceptsFormValues(action, live, args, personal)) {
    return { ok: false, reason: formValueRefusal(action), pageUrl: action.pageUrl };
  }

  const body = submitBody(action, args, personal, live.hidden);
  let receipt;
  try {
    receipt = await within(SUBMIT_TIMEOUT_MS, signal, async active => {
      const response = await fetch(live.actionUrl, { ...ownRequest, method: "POST", body, signal: active });
      // An upstream failure may follow a committed booking. A field refusal
      // such as 422 still gives the visitor a specific correction.
      if (response.status < 200 || response.status >= 500 || response.status === 408) {
        void response.body?.cancel().catch(() => {});
        throw new Error(unknownSubmission);
      }
      const display = await localReceiptDetails(response, personal, live.hidden, active);
      return { status: response.status, ok: response.ok, display };
    });
  } catch {
    onUnknown();
    throw new Error(unknownSubmission);
  }

  const { status, ok, display } = receipt;
  const summary = ok ? "The site received the request." : `The site answered ${status}. Nothing is confirmed. Use the page: ${action.pageUrl}`;
  try {
    if (!signal?.aborted) onReceipt({ summary, ...display });
  } catch {
    // A receipt display failure cannot change the site response.
  }
  return ok ? { ok, status, summary, pageUrl: action.pageUrl, businessOutcome: "unverified" }
    : { ok, status, reason: summary, pageUrl: action.pageUrl };
}
