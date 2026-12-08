import { classifyForm, type FormKind } from "@/lib/forms/classify";
import { agentSnapshot, type AgentSnapshot, type FormInput, type FormOmission } from "@/lib/snapshot/types";

const URLENCODED = "application/x-www-form-urlencoded";
const MULTIPART = "multipart/form-data";
const MAX_ACTIONS = 6;
const MAX_TOOL_BYTES = 4096; // FREE_MAX_TOOL_BYTES default, including the tool wrapper.
const MAX_FORM_SLUG = 40;

type Property = {
  type: "string" | "number";
  description: string;
  format?: "date";
  enum?: string[];
  minimum?: number;
  maximum?: number;
  maxLength?: number;
};

export type ActionSchema = {
  type: "object";
  properties: Record<string, Property>;
  required: string[];
  additionalProperties: false;
};

export type ActionField = Pick<FormInput, "type" | "maxLength" | "min" | "max" | "options" | "autocomplete" | "placeholder" | "accessibleLabel" | "nativeConstraints"> & {
  name: string;
  label: string;
  required: boolean;
};

export interface FormAction {
  name: string;
  kind: FormKind;
  description: string;
  pageUrl: string;
  actionUrl: string;
  method: "post";
  enctype: typeof URLENCODED | typeof MULTIPART;
  inputSchema: ActionSchema;
  agentFields: ActionField[];
  personalFields: ActionField[];
  hiddenFields: string[];
  signature: string[];
}

interface ActionInventory {
  actions: FormAction[];
  skipped: FormOmission[];
}

export interface SiteForms extends ActionInventory {
  mode: "installed" | "dryRun";
}

const names = { booking: "request_booking", order: "place_order", contact: "send_message", signup: "sign_up" } as const;

const descriptions: Record<FormKind, string> = {
  booking: "Request a booking using the site's form. Ask for missing booking details. The visitor reviews the request and enters their contact details separately.",
  order: "Request an order using the site's form. Ask for missing order details. The visitor reviews the request and enters their contact details separately.",
  contact: "Send a message using the site's contact form. The visitor reviews the message and enters their contact details separately.",
  signup: "Request a subscription or sign-up using the site's form. The visitor reviews it and enters their contact details separately.",
  other: "Send the site's form for the visitor's requested task. The visitor reviews the request and enters any personal details separately.",
};

const agentTypes = new Set(["text", "textarea", "search", "url", "date", "time", "datetime-local", "month", "week", "number", "select", "radio"]);
const personalTypes = new Set(["text", "textarea", "search", "url", "email", "tel", "date", "month", "number", "select", "radio"]);
const safeName = /^[a-z\d_][a-z\d_.[\]-]{0,127}$/i;
const genericFieldName = /^(?:custom|field|input|form|value|option|choice|select|q|f)[_-]*\d*$/i;
const codedValue = /^[a-z\d_.-]{1,40}$/i;
const timeValue = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;

// Only known vocabulary enters descriptions. Merchant labels themselves stay in the local dialog.
const fieldHints = new Map([
  ["date", "Date"], ["booking date", "Booking date"], ["fecha", "Date"],
  ["time", "Time"], ["booking time", "Booking time"], ["pickup time", "Pickup time"], ["hora", "Time"],
  ["party size", "Party size"], ["number of guests", "Party size"], ["guests", "Party size"], ["personas", "Party size"],
  ["seating", "Seating"], ["preferred seating", "Seating"], ["asientos", "Seating"],
  ["quantity", "Quantity"], ["cantidad", "Quantity"], ["item", "Item"], ["product", "Product"],
  ["message", "Message"], ["mensaje", "Message"], ["subject", "Subject"], ["note", "Note"], ["notes", "Notes"],
]);
const choiceHints = new Map([
  ["inside", "Inside"], ["indoors", "Indoors"], ["interior", "Inside"],
  ["outside", "Outside"], ["outdoors", "Outdoors"], ["exterior", "Outside"],
  ["terrace", "Terrace"], ["terraza", "Terrace"], ["window seat", "Window seat"],
  ["dine in", "Dine in"], ["takeaway", "Takeaway"], ["pickup", "Pickup"], ["delivery", "Delivery"],
  ["small", "Small"], ["medium", "Medium"], ["large", "Large"],
]);

const numeric = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
const sensitiveName = /\b(?:password|passwd|passcode|pin|otp|cvv2?|cvc2?|ssn|iban|passport|username|token|secret|card\s*(?:number|expiry|expiration|verification)|(?:bank\s*)?account\s*number|routing\s*number|security\s*(?:code|question|answer)|verification\s*code|postal\s*identification|tax\s*id|national\s*id)\b/i;

function sensitive(field: ActionField): boolean {
  const hints = [field.name, field.label, field.accessibleLabel, field.placeholder].join(" ")
    .replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ");
  return sensitiveName.test(hints) ||
    /(?:^|\s)(?:cc-\S+|transaction-\S+|one-time-code|username|(?:new|current)-password|webauthn)(?:\s|$)/i.test(field.autocomplete ?? "");
}

function actionField({ name, label, type, required, maxLength, min, max, options, autocomplete, placeholder, accessibleLabel, nativeConstraints }: FormInput & { name: string }): ActionField {
  return {
    name, label: label || accessibleLabel || name, type, required: required === true,
    ...(maxLength === undefined ? {} : { maxLength }),
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
    ...(options === undefined ? {} : { options }),
    ...(autocomplete === undefined ? {} : { autocomplete }),
    ...(placeholder === undefined ? {} : { placeholder }),
    ...(accessibleLabel === undefined ? {} : { accessibleLabel }),
    ...(nativeConstraints === undefined ? {} : { nativeConstraints }),
  };
}

function choices(field: ActionField): string[] {
  return [...new Set((field.options ?? []).map(({ value }) => value))]
    .filter((value) => field.type !== "select" || !field.required || value !== "");
}

const choiceType = (type: string) => type === "radio" || type === "select";
const normalizedLabel = (label: string) => label.trim().toLowerCase().replace(/[-_\s]+/g, " ").replace(/:$/, "");

function fieldHint(field: ActionField): string | undefined {
  return fieldHints.get(normalizedLabel(field.label)) ?? fieldHints.get(normalizedLabel(field.accessibleLabel ?? ""));
}

function optionHint(value: string, label: string): string | undefined {
  if (codedValue.test(value)) return choiceHints.get(normalizedLabel(label));
}

function ambiguous(field: ActionField): boolean {
  const options = field.options ?? [];
  if (choiceType(field.type) && options.some(({ value, label }) => value &&
    normalizedLabel(value) !== normalizedLabel(label) && !timeValue.test(value) && !optionHint(value, label))) return true;
  return genericFieldName.test(field.name) && !fieldHint(field) &&
    field.type !== "date" && field.type !== "time" &&
    !options.some(({ value, label }) => optionHint(value, label));
}

function bound(raw?: string): number | undefined {
  if (raw === undefined || !numeric.test(raw)) return;
  const number = Number(raw);
  if (Number.isFinite(number)) return number;
}

function property(field: ActionField): Property {
  const hint = fieldHint(field);
  const describe = (description: string) => hint ? `${hint}. ${description}` : description;
  if (field.type === "number") {
    const minimum = bound(field.min);
    const maximum = bound(field.max);
    return {
      type: "number", description: describe("Number requested by the visitor."),
      ...(minimum === undefined ? {} : { minimum }),
      ...(maximum === undefined ? {} : { maximum }),
    };
  }
  if (choiceType(field.type)) {
    const mappings = (field.options ?? []).flatMap(({ value, label }) => {
      const known = optionHint(value, label);
      return known && normalizedLabel(value) !== normalizedLabel(known) ? [`${JSON.stringify(value)} = ${known}`] : [];
    });
    const details = mappings.length ? ` Choices: ${mappings.join("; ")}.` : "";
    return { type: "string", description: describe(`The listed value for the visitor's choice.${details}`), enum: choices(field) };
  }
  if (field.type === "date") return { type: "string", description: describe("Date requested by the visitor, in YYYY-MM-DD format."), format: "date" };
  return {
    type: "string", description: describe("Value requested by the visitor. Omit personal details."),
    ...(["text", "textarea", "search", "url"].includes(field.type) && field.maxLength !== undefined ? { maxLength: field.maxLength } : {}),
  };
}

function unsupported(field: ActionField, types: Set<string>): boolean {
  return !types.has(field.type) || !safeName.test(field.name) ||
    (choiceType(field.type) && choices(field).length === 0);
}

function baseName(kind: FormKind, heading: string): string {
  if (kind !== "other") return names[kind];
  const slug = heading.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
    .replace(/[^a-z\d]+/g, "_").replace(/^_+/, "").slice(0, MAX_FORM_SLUG).replace(/_+$/, "");
  return `submit_${slug || "form"}`;
}

type FormCandidate = Omit<FormAction, "name"> & { base: string };

function prioritizeForms(candidates: FormCandidate[]): FormCandidate[] {
  const pagesByShape = new Map<string, Set<string>>();
  const unique: FormCandidate[] = [];
  const first: FormCandidate[] = [];
  const repeated: FormCandidate[] = [];
  for (const candidate of candidates) {
    const { base, pageUrl, actionUrl, enctype, agentFields, personalFields, hiddenFields } = candidate;
    const shape = JSON.stringify([base, actionUrl, enctype, agentFields, personalFields, hiddenFields]);
    const pages = pagesByShape.get(shape);
    if (pages?.has(pageUrl)) continue;
    if (pages) {
      pages.add(pageUrl);
      repeated.push(candidate);
    } else {
      pagesByShape.set(shape, new Set([pageUrl]));
      first.push(candidate);
    }
    unique.push(candidate);
  }
  return unique.length <= MAX_ACTIONS ? unique : [...first, ...repeated];
}

function toolSize(name: string, description: string, parameters: ActionSchema): number {
  return Buffer.byteLength(JSON.stringify({ type: "function", function: { name: `website_${name}`, description, parameters } }));
}

/** Build only actions that the browser can confirm and submit with the captured field semantics. */
export function formActions(snapshot: AgentSnapshot): ActionInventory {
  const origin = new URL(snapshot.source).origin;
  const actions: FormAction[] = [];
  const skipped: ActionInventory["skipped"] = [];
  const candidates: FormCandidate[] = [];
  if (!snapshot.pages.some(({ forms }) => forms?.length)) return { actions, skipped };
  const saved = agentSnapshot(snapshot, (omission) => skipped.push(omission));
  for (const page of saved.pages) {
    const omit = (reason: string) => skipped.push({ pageUrl: page.url, reason });
    for (const form of page.forms ?? []) {
      const result = classifyForm(form, origin);
      const kind = result.kind;
      const agentFields = result.agentFields.map(actionField);
      const personalFields = result.personalFields.map(actionField);
      const visible = [...agentFields, ...personalFields];
      if (visible.some(sensitive)) {
        omit("This form requests sensitive payment, identity or security information.");
        continue;
      }
      if (agentFields.some((field) => unsupported(field, agentTypes)) || personalFields.some((field) => unsupported(field, personalTypes))) {
        omit("This form uses unsupported controls.");
        continue;
      }
      if (agentFields.some(ambiguous)) {
        omit("This form has an unclear field or choice. Use the original page.");
        continue;
      }
      const base = baseName(kind, form.heading ?? "");
      const description = descriptions[kind];
      const inputSchema: ActionSchema = {
        type: "object",
        properties: Object.fromEntries(agentFields.map((field) => [field.name, property(field)])),
        required: agentFields.filter(({ required }) => required).map(({ name }) => name),
        additionalProperties: false,
      };
      if (toolSize(base, description, inputSchema) > MAX_TOOL_BYTES) {
        omit("This form is too large to offer as an assistant tool.");
        continue;
      }
      const hiddenFields = form.inputs.flatMap(({ name, hidden, disabled }) => name && hidden && !disabled ? [name] : []);
      candidates.push({
        base, kind, description, pageUrl: page.url, actionUrl: form.action, method: "post",
        enctype: form.enctype === MULTIPART ? MULTIPART : URLENCODED,
        inputSchema, agentFields, personalFields,
        hiddenFields: [...new Set(hiddenFields)],
        signature: visible.map(({ name }) => name).sort(),
      });
    }
  }
  const used = new Set<string>();
  for (const { base, ...action } of prioritizeForms(candidates)) {
    if (actions.length === MAX_ACTIONS) {
      skipped.push({ pageUrl: action.pageUrl, reason: "This site already has six form actions." });
      continue;
    }
    let name = base;
    let index = 2;
    while (used.has(name)) name = `${base}_${index++}`;
    if (name !== base && toolSize(name, action.description, action.inputSchema) > MAX_TOOL_BYTES) {
      skipped.push({ pageUrl: action.pageUrl, reason: "This form is too large to offer as an assistant tool." });
      continue;
    }
    used.add(name);
    actions.push({ name, ...action });
  }
  return { actions, skipped };
}
