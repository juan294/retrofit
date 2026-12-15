// Turns one fetched HTML page into plain-text data for the Snapshot. Fetched content is
// untrusted: everything here is data for the UI and tools, never markup or instructions.

import { createHash } from "node:crypto";
import { load, type CheerioAPI } from "cheerio";
import {
  FORM_NATIVE_CONSTRAINTS,
  KEPT_HEADERS,
  MAX_FORMS,
  MAX_FORM_INPUTS,
  MAX_JSON_DEPTH,
  MAX_JSON_LD_ITEMS,
  MAX_LINKS,
  MAX_RECORD_ID_CHARS,
  MAX_TEXT_CHARS,
  type FormExtract,
  type FormInput,
  type JsonValue,
  type KeptHeaders,
  type LinkExtract,
  type PageExtract,
  type RecordCollections,
  type SiteRecord,
} from "@/lib/snapshot/types";

export { MAX_TEXT_CHARS };

export const THIN_MAIN_CHARS = 200;
export const EMAIL_PLACEHOLDER = "[email removed]";

export interface ExtractInput {
  url: string;
  html: string;
  headers: Record<string, string>;
}

// Structural view of the domhandler nodes that cheerio returns.
interface DomNode {
  type: string;
  name?: string;
  data?: string;
  children?: DomNode[];
}

// Bounded repetitions keep matching linear on hostile input (a long run of word characters).
const EMAIL = /[A-Z0-9._%+-]{1,64}(?:@|%40)[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63}){0,8}\.[A-Z]{2,24}/gi;
const NON_CONTENT_TAGS = ["script", "style", "noscript", "template", "textarea"];
const NON_CONTENT = new Set(NON_CONTENT_TAGS);
const NON_CONTENT_OR_CHROME = new Set([...NON_CONTENT_TAGS, "nav", "header", "footer", "aside"]);
const LABEL_SKIP = new Set([...NON_CONTENT_TAGS, "select", "option", "datalist"]);
const BLOCK = new Set(
  "address article aside blockquote br dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);

const COLLECTIONS: Record<string, string> = {
  Product: "products",
  Offer: "offers",
  MenuItem: "menu_items",
  Event: "events",
  Service: "services",
  OpeningHoursSpecification: "opening_hours",
};
const LODGING = new Set(["LodgingBusiness", "Hotel", "Motel", "Hostel", "BedAndBreakfast", "Resort", "Campground"]);
const ROOMS = new Set(["HotelRoom", "Room", "Suite"]);

/** Replace every email address with the placeholder. */
export function scrubEmails(text: string): string {
  if (!text.includes("@") && !/%40/i.test(text)) return text;
  return text.replace(EMAIL, EMAIL_PLACEHOLDER);
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

function cleanText(text: string, max: number): string {
  return clip(scrubEmails(normalize(text)), max);
}

function nodeText(node: DomNode | undefined, skip: ReadonlySet<string>): string {
  const parts: string[] = [];
  const visit = (current: DomNode): void => {
    if (current.type === "text") {
      parts.push(current.data ?? "");
      return;
    }
    if (current.type === "comment" || current.type === "directive") return;
    const name = current.name?.toLowerCase();
    if (name && skip.has(name)) return;
    const block = name !== undefined && BLOCK.has(name);
    if (block) parts.push(" ");
    for (const child of current.children ?? []) visit(child);
    if (block) parts.push(" ");
  };
  if (node) visit(node);
  return parts.join("");
}

/** Convert a possibly-HTML string to plain text without emails. */
function plain(value: string, max = 4096): string {
  const text = /[<&]/.test(value) ? nodeText(load(value, null, false).root().get(0) as unknown as DomNode, NON_CONTENT) : value;
  return cleanText(text, max);
}

function keptHeaders(headers: Record<string, string>): KeptHeaders {
  const out: KeptHeaders = {};
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if ((KEPT_HEADERS as readonly string[]).includes(key)) out[key as keyof KeptHeaders] = value;
  }
  return out;
}

const NAMED_DIRECTIVE = new Set(["unavailable_after", "max-snippet", "max-image-preview", "max-video-preview"]);

function headerNoindex(value: string | undefined): boolean {
  if (!value) return false;
  let agent: string | null = null;
  for (const raw of value.split(",")) {
    let token = raw.trim().toLowerCase();
    const scoped = /^([a-z0-9_*-]+)\s*:\s*(.*)$/.exec(token);
    if (scoped && !NAMED_DIRECTIVE.has(scoped[1]!)) {
      agent = scoped[1]!;
      token = scoped[2]!.trim();
    }
    if ((agent === null || agent === "*" || agent === "retrofitbot") && (token === "noindex" || token === "none")) return true;
  }
  return false;
}

function metaNoindex($: CheerioAPI): boolean {
  return $("meta[name]")
    .toArray()
    .some((el) => {
      const name = ($(el).attr("name") ?? "").trim().toLowerCase();
      if (name !== "robots" && name !== "retrofitbot") return false;
      return ($(el).attr("content") ?? "")
        .toLowerCase()
        .split(",")
        .some((d) => d.trim() === "noindex" || d.trim() === "none");
    });
}

function httpUrl(href: string, base: string): URL | null {
  try {
    const parsed = new URL(href.trim(), base);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

/** Remove emails from a URL and return it normalized, or null if it no longer parses. */
const MAX_URL_CHARS = 4096;

function scrubUrl(url: URL): string | null {
  try {
    const href = new URL(scrubEmails(url.href)).href;
    return href.length <= MAX_URL_CHARS ? href : null;
  } catch {
    return null;
  }
}

const MAX_LINK_TEXT_CHARS = 2048;

function extractLinks($: CheerioAPI, base: string, host: string): LinkExtract[] {
  const links = new Map<string, LinkExtract>();
  for (const el of $("a[href]").toArray()) {
    const raw = ($(el).attr("href") ?? "").trim();
    let href: string | null;
    let sameHost = false;
    if (/^mailto:/i.test(raw)) {
      href = `mailto:${EMAIL_PLACEHOLDER}`;
    } else if (/^tel:/i.test(raw)) {
      href = clip(raw, 256);
    } else {
      const parsed = httpUrl(raw, base);
      if (!parsed) continue;
      parsed.hash = "";
      sameHost = parsed.hostname === host;
      href = scrubUrl(parsed);
    }
    if (!href) continue;
    const kept = links.get(href);
    if ((!kept && links.size >= MAX_LINKS) || kept?.text.length === MAX_LINK_TEXT_CHARS) continue;
    const text = cleanText(nodeText(el, NON_CONTENT), MAX_LINK_TEXT_CHARS);
    if (!kept) {
      links.set(href, { href, text, sameHost });
    } else if (text) {
      kept.text = kept.text ? clip(`${kept.text} ${text}`, MAX_LINK_TEXT_CHARS) : text;
    }
  }
  return [...links.values()];
}

const STEP_BASE_TYPES = new Set(["number", "date", "datetime-local", "time", "month", "week"]);

function extractForms($: CheerioAPI, pageUrl: string, base: string): FormExtract[] {
  const labelText = (el: unknown): string | null => {
    if (!el) return null;
    const text = cleanText(nodeText(el as DomNode, LABEL_SKIP), 2048);
    return text || null;
  };
  // The first <label for=id> in document order, built once per page instead of once per input.
  const labels = $("label").toArray();
  const labelFor = new Map<string, (typeof labels)[number]>();
  for (const l of labels) {
    const target = $(l).attr("for");
    if (target !== undefined && !labelFor.has(target)) labelFor.set(target, l);
  }
  const byId = new Map<string, DomNode>();
  for (const element of $("[id]").toArray()) {
    const id = $(element).attr("id");
    if (id && !byId.has(id)) byId.set(id, element);
  }
  const forms = [];
  let heading = "";
  for (const element of $("h1,h2,h3,h4,h5,h6,form").toArray()) {
    if (element.name === "form") {
      forms.push({ form: element, heading });
      if (forms.length === MAX_FORMS) break;
    } else if (!$(element).closest("form").length) {
      heading = labelText(element) ?? heading;
    }
  }
  const externallyAssociated = new Set($("[form]").toArray().map((field) => $(field).attr("form")));
  return forms.map(({ form, heading }) => {
    const $form = $(form);
    const method = clip(($form.attr("method") ?? "get").toLowerCase() || "get", 32);
    const actionAttr = ($form.attr("action") ?? "").trim();
    const resolved = actionAttr ? httpUrl(actionAttr, base) : new URL(pageUrl);
    const action = scrubUrlOrNull(resolved);
    const enctype = clip(($form.attr("enctype") ?? "application/x-www-form-urlencoded").toLowerCase(), 64);
    const controls = $form.find("input, select, textarea").toArray();
    const submitters = $form.find('button:not([type="button" i],[type="reset" i]),input[type="submit" i]');
    const submit = submitters.first();
    let unsupportedControls = controls.length > MAX_FORM_INPUTS ||
      externallyAssociated.has($form.attr("id") ?? "") ||
      $form.find("[form],[formaction],[formmethod],[formenctype],[dirname],select[multiple],input[type=image i]").length > 0 ||
      submitters.filter("[name]").length > 0;
    let hasStepBaseValue = false;
    const radios = new Map<string, FormInput>();
    const inputs: FormInput[] = controls.slice(0, MAX_FORM_INPUTS).map((field) => {
      const $field = $(field);
      const tag = field.name.toLowerCase();
      const rawType = $field.attr("type") ?? "text";
      const type = tag === "input" ? clip(rawType.trim().toLowerCase() || "text", 64) : tag;
      if (tag === "input" && rawType !== rawType.trim()) unsupportedControls = true;
      const hidden = type === "hidden";
      const rawName = $field.attr("name");
      const name = rawName === undefined ? null : clip(scrubEmails(rawName), 1024);
      if (rawName !== undefined && rawName !== name) unsupportedControls = true;
      const id = $field.attr("id");
      const forLabel = id ? labelFor.get(id) : undefined;
      const wrapping = $field.closest("label").get(0);
      const label = hidden ? null : (forLabel && labelText(forLabel)) || (wrapping && labelText(wrapping)) ||
        cleanText($field.attr("aria-label") ?? "", 2048) || null;
      const input: FormInput = { name, type, label, hidden };
      if ($field.is("[disabled]") || $field.closest("fieldset[disabled]").length) input.disabled = true;
      if (hidden) return input;
      if (name && !input.disabled && STEP_BASE_TYPES.has(type) && $field.attr("value") !== undefined) {
        hasStepBaseValue = true;
      }
      if (name && !input.disabled && ($field.is("[readonly]") || $field.closest('[hidden],[aria-hidden="true"],[inert]').length)) {
        unsupportedControls = true;
      }
      const ariaLabelledBy = ($field.attr("aria-labelledby") ?? "").trim().split(/\s+/).slice(0, 10)
        .map((id) => labelText(byId.get(id))).filter(Boolean).join(" ");
      const accessibleLabel = cleanText(`${$field.attr("aria-label") ?? ""} ${ariaLabelledBy}`, 2048);
      if (accessibleLabel && accessibleLabel !== label) input.accessibleLabel = accessibleLabel;
      if ($field.is("[required]")) input.required = true;
      for (const key of ["min", "max", "autocomplete", "placeholder"] as const) {
        const value = cleanText($field.attr(key) ?? "", 256);
        if (value) input[key] = value;
      }
      input.nativeConstraints = {};
      for (const key of FORM_NATIVE_CONSTRAINTS) {
        const value = $field.attr(key);
        if (value === undefined) continue;
        if (value.length > 256 || scrubEmails(value) !== value) unsupportedControls = true;
        else input.nativeConstraints[key] = value;
      }
      const maxLength = $field.attr("maxlength");
      if (maxLength && /^\d+$/.test(maxLength) && Number.isSafeInteger(Number(maxLength))) input.maxLength = Number(maxLength);
      function addOption(target: FormInput, value: string, label: string) {
        target.options ??= [];
        if (target.options.length >= 50 || value.length > 256 || scrubEmails(value) !== value) {
          unsupportedControls = true;
        } else {
          target.options.push({ value, label: clip(label, 256) });
        }
      }
      if (type === "select") {
        for (const option of $field.find("option:not([disabled])").toArray().slice(0, 51)) {
          const $option = $(option);
          if ($option.closest("optgroup[disabled]").length) continue;
          const text = $option.text().trim().replace(/\s+/g, " ");
          addOption(input, $option.attr("value") ?? text, cleanText($option.attr("label") ?? text, 256));
        }
      }
      if (type === "radio" && name && !input.disabled) {
        const first = radios.get(name) ?? input;
        radios.set(name, first);
        if (input.required) first.required = true;
        const value = $field.attr("value") ?? "on";
        addOption(first, value, label ?? cleanText(value, 256));
      }
      return input;
    });
    return {
      method, action: action ?? pageUrl, enctype, inputs,
      heading: cleanText($form.attr("aria-label") ?? heading, 2048),
      submitLabel: cleanText(submit.attr("aria-label") ??
        (submit.is("input") ? submit.attr("value") ?? "" : submit.text()), 2048),
      hasInlineHandler: $form.attr("onsubmit") !== undefined,
      ...(action && action === resolved?.href && !resolved.username && !resolved.password ? {} : { invalidAction: true }),
      ...(unsupportedControls ? { unsupportedControls } : {}),
      ...(hasStepBaseValue ? { hasStepBaseValue } : {}),
    };
  });
}

function scrubUrlOrNull(url: URL | null): string | null {
  return url ? scrubUrl(url) : null;
}

// ---------------------------------------------------------------------------
// JSON-LD

function sanitizeJson(value: unknown, depth: number): JsonValue {
  if (depth > MAX_JSON_DEPTH) return null;
  // A container at the depth limit becomes null, so no value lies deeper than the validator allows.
  if (depth >= MAX_JSON_DEPTH - 1 && typeof value === "object" && value !== null) return null;
  if (typeof value === "string") return scrubEmails(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeJson(item, depth + 1));
  if (typeof value === "object") {
    const out: { [key: string]: JsonValue } = {};
    for (const [key, item] of Object.entries(value)) out[key] = sanitizeJson(item, depth + 1);
    return out;
  }
  return null;
}

function parseJsonLd(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    const unwrapped = raw
      .replace(/^\s*(?:\/\/\s*)?(?:<!\[CDATA\[|<!--)/, "")
      .replace(/(?:\/\/\s*)?(?:\]\]>|-->)\s*$/, "")
      .trim();
    if (unwrapped === raw.trim()) throw new Error("invalid JSON-LD");
    return JSON.parse(unwrapped);
  }
}

function isObject(value: unknown): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function extractJsonLd($: CheerioAPI): { items: JsonValue[]; invalid: number } {
  const items: JsonValue[] = [];
  let invalid = 0;
  const push = (value: unknown): void => {
    if (isObject(value) && items.length < MAX_JSON_LD_ITEMS) items.push(value);
  };
  for (const el of $("script[type]").toArray()) {
    const type = ($(el).attr("type") ?? "").trim().toLowerCase();
    if (!/^application\/ld\+json\s*(;|$)/.test(type)) continue;
    let parsed: unknown;
    try {
      parsed = sanitizeJson(parseJsonLd($(el).text()), 0);
    } catch {
      invalid += 1;
      continue;
    }
    for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
      if (isObject(item) && Array.isArray(item["@graph"])) {
        for (const node of item["@graph"]) push(node);
      } else {
        push(item);
      }
    }
  }
  return { items, invalid };
}

// ---------------------------------------------------------------------------
// Records

function schemaName(value: string): string {
  return value.replace(/^(?:https?:\/\/schema\.org\/|schema:)/i, "");
}

function typesOf(node: { [key: string]: JsonValue }): string[] {
  const raw = node["@type"];
  const list = Array.isArray(raw) ? raw : [raw];
  return list.filter((t): t is string => typeof t === "string").map(schemaName);
}

function collectionOf(types: string[]): [string, string] | null {
  for (const type of types) {
    const collection = COLLECTIONS[type];
    if (collection) return [type, collection];
  }
  const event = types.find((t) => t.endsWith("Event"));
  return event ? [event, "events"] : null;
}

function scalar(value: JsonValue | undefined): string | undefined {
  if (typeof value === "string") return plain(value) || undefined;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (isObject(value) && typeof value.name === "string") return plain(value.name) || undefined;
  return undefined;
}

function enumValue(value: JsonValue | undefined): string | undefined {
  return typeof value === "string" ? scalar(schemaName(value)) : undefined;
}

function list(value: JsonValue | undefined): string[] | undefined {
  const items = (Array.isArray(value) ? value : [value])
    .map((item) => (typeof item === "string" ? scalar(schemaName(item)) : scalar(item)))
    .filter((item): item is string => item !== undefined);
  return items.length ? items : undefined;
}

function place(value: JsonValue | undefined): string | undefined {
  if (typeof value === "string") return scalar(value);
  const first = Array.isArray(value) ? value[0] : value;
  if (!isObject(first)) return undefined;
  if (typeof first.name === "string") return scalar(first.name);
  const address = first.address ?? first;
  if (typeof address === "string") return scalar(address);
  if (!isObject(address)) return undefined;
  const parts = ["streetAddress", "addressLocality", "addressRegion", "postalCode", "addressCountry"]
    .map((key) => scalar(address[key]))
    .filter((part): part is string => part !== undefined);
  return parts.length ? parts.join(", ") : undefined;
}

type Fields = Record<string, string | string[] | undefined>;

function priceFields(offer: JsonValue | undefined): Fields {
  const first = Array.isArray(offer) ? offer[0] : offer;
  if (!isObject(first)) return {};
  const spec = isObject(first.priceSpecification) ? first.priceSpecification : undefined;
  return {
    price: scalar(first.price) ?? scalar(first.lowPrice) ?? scalar(spec?.price),
    priceCurrency: scalar(first.priceCurrency) ?? scalar(spec?.priceCurrency),
    availability: enumValue(first.availability),
  };
}

function recordFields(type: string, node: { [key: string]: JsonValue }): Fields {
  const base: Fields = { name: scalar(node.name), description: scalar(node.description) };
  if (type === "OpeningHoursSpecification") {
    return {
      dayOfWeek: list(node.dayOfWeek),
      opens: scalar(node.opens),
      closes: scalar(node.closes),
      validFrom: scalar(node.validFrom),
      validThrough: scalar(node.validThrough),
    };
  }
  if (type === "Offer") {
    return { ...base, name: base.name ?? scalar(node.itemOffered), ...priceFields(node) };
  }
  const fields: Fields = { ...base, ...priceFields(node.offers) };
  if (type === "Product") Object.assign(fields, { sku: scalar(node.sku), brand: scalar(node.brand) });
  if (type === "MenuItem") fields.suitableForDiet = list(node.suitableForDiet);
  if (type === "Service") Object.assign(fields, { serviceType: scalar(node.serviceType), areaServed: place(node.areaServed) });
  if (collectionOf([type])?.[1] === "events") {
    Object.assign(fields, {
      startDate: scalar(node.startDate),
      endDate: scalar(node.endDate),
      location: place(node.location),
      eventStatus: enumValue(node.eventStatus),
    });
  }
  return fields;
}

class RecordBuilder {
  readonly records: RecordCollections = {};
  private readonly contents = new Map<string, string>();
  private readonly collisions = new Map<string, { next: number; seen: Set<string> }>();

  constructor(private readonly url: string) {}

  /** Return the first free ID, or null if identical content precedes that gap. */
  private generatedId(collection: string, base: string, content: string): string | null {
    const key = `${collection}\n${base}`;
    const first = this.contents.get(key);
    if (first === undefined) return base;
    if (first === content) return null;

    // Only index the contiguous prefix. A site may supply an explicit -3 while -2 is still free.
    let group = this.collisions.get(key);
    if (!group) {
      group = { next: 2, seen: new Set() };
      this.collisions.set(key, group);
    }
    if (group.seen.has(content)) return null;
    for (;;) {
      const id = `${base}-${group.next++}`;
      const existing = this.contents.get(`${collection}\n${id}`);
      group.seen.add(existing ?? content);
      if (existing === undefined) return id;
      if (existing === content) return null;
    }
  }

  add(collection: string, type: string, node: { [key: string]: JsonValue }, fields: Fields): void {
    const clean: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) clean[key] = value;
    const content = JSON.stringify([collection, type, clean]);
    const bucket = (this.records[collection] ??= []);
    const rawId = typeof node["@id"] === "string" ? clip(normalize(scrubEmails(node["@id"])), MAX_RECORD_ID_CHARS + 1) : "";
    let id: string;
    if (rawId && rawId.length <= MAX_RECORD_ID_CHARS) {
      id = rawId;
      if (this.contents.has(`${collection}\n${id}`)) return;
    } else {
      const name = typeof clean.name === "string" ? clean.name : "";
      const hash = createHash("sha256")
        .update(JSON.stringify([type, name, this.url, name ? "" : content]))
        .digest("hex")
        .slice(0, 16);
      const generated = this.generatedId(collection, `${type.toLowerCase().slice(0, 100)}-${hash}`, content);
      if (generated === null) return;
      id = generated;
    }
    this.contents.set(`${collection}\n${id}`, content);
    bucket.push({ id, type: type.slice(0, 200), url: this.url, ...clean } as SiteRecord);
  }
}

function collectRecords(items: JsonValue[], url: string): RecordCollections {
  const builder = new RecordBuilder(url);
  const visit = (value: JsonValue, parentKey: string | null, parentTypes: string[], parentIsRecord: boolean): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, parentKey, parentTypes, parentIsRecord);
      return;
    }
    if (!isObject(value)) return;
    const types = typesOf(value);
    const lodgingParent = parentTypes.some((t) => LODGING.has(t));
    const room = types.find((t) => ROOMS.has(t));

    if (types.includes("Offer") && parentKey === "offers" && parentIsRecord) return; // folded into the parent's price
    if (types.includes("Offer") && lodgingParent && parentKey === "makesOffer" && isObject(value.itemOffered)) {
      const offered = value.itemOffered;
      const offeredRoom = typesOf(offered).find((t) => ROOMS.has(t));
      if (offeredRoom) {
        builder.add("rooms", offeredRoom, offered, { ...recordFields(offeredRoom, offered), ...priceFields(value) });
        return;
      }
    }

    let isRecord = false;
    if (room && lodgingParent && parentKey === "containsPlace") {
      builder.add("rooms", room, value, recordFields(room, value));
      isRecord = true;
    } else {
      const match = collectionOf(types);
      if (match) {
        builder.add(match[1], match[0], value, recordFields(match[0], value));
        isRecord = true;
      }
    }
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith("@")) continue;
      visit(child, key, types, isRecord);
    }
  };
  for (const item of items) visit(item, null, [], false);
  return builder.records;
}

// ---------------------------------------------------------------------------

/** Extract plain-text content, metadata, forms, links and records from one HTML page. */
export function extractPage(input: ExtractInput): PageExtract {
  const $ = load(input.html);
  const pageUrl = input.url;
  const host = new URL(pageUrl).hostname;
  const baseHref = $("base[href]").first().attr("href");
  const base = (baseHref && httpUrl(baseHref, pageUrl)?.href) || pageUrl;
  const headers = keptHeaders(input.headers);
  const noindex = metaNoindex($) || headerNoindex(headers["x-robots-tag"]);

  const titleEl = $("title")
    .filter((_, el) => $(el).closest("svg").length === 0)
    .first();
  const title = cleanText(titleEl.text(), 4096);
  const descriptionMeta = $("meta[name]")
    .filter((_, el) => ($(el).attr("name") ?? "").trim().toLowerCase() === "description")
    .first()
    .attr("content");
  const description = descriptionMeta === undefined ? null : cleanText(descriptionMeta, 8192) || null;
  const lang = normalize($("html").attr("lang") ?? "").slice(0, 64) || null;

  const links = extractLinks($, base, host);
  const forms = extractForms($, pageUrl, base);

  let text = "";
  let textTruncated = false;
  let jsonLd: JsonValue[] = [];
  let jsonLdInvalid = 0;
  let records: RecordCollections = {};
  if (!noindex) {
    const main = $("main").get(0) ?? $("article").get(0);
    let full = scrubEmails(normalize(nodeText(main, NON_CONTENT)));
    if (full.length < THIN_MAIN_CHARS) {
      const body = scrubEmails(normalize(nodeText($("body").get(0), NON_CONTENT_OR_CHROME)));
      if (body.length > full.length) full = body;
    }
    text = clip(full, MAX_TEXT_CHARS);
    textTruncated = text.length < full.length;
    ({ items: jsonLd, invalid: jsonLdInvalid } = extractJsonLd($));
    records = collectRecords(jsonLd, pageUrl);
  }

  return { url: pageUrl, title, description, lang, text, textTruncated, noindex, headers, jsonLd, jsonLdInvalid, forms, links, records };
}
