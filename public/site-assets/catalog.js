// actions.js counts JSON code units. runner.js sends the receipt as text inside another JSON object.
const MAX_UNITS = 65_536;
const MAX_MESSAGE_BYTES = 32 * 1024;
const encoder = new globalThis.TextEncoder();
// The bridge permits 200 characters in a request ID. Reserve the longest escape for each one.
// The provider's call ID is unavailable here. Budget the same width and leave the full request check to the proxy.
const reservedId = "\u0000".repeat(200);
const reservedName = "a".repeat(64);

function fits(result, entry) {
  if (JSON.stringify(result).length > MAX_UNITS) return false;
  if (entry.availability === "bridge" && JSON.stringify({ id: Number.MIN_SAFE_INTEGER, ok: true, value: result }).length > MAX_UNITS) return false;
  const content = JSON.stringify({ action: entry.ref, requestId: reservedId, status: "succeeded", result });
  if (content.length > MAX_UNITS) return false;
  const message = { role: "tool", tool_call_id: reservedId, name: reservedName, content };
  return encoder.encode(JSON.stringify(message)).length <= MAX_MESSAGE_BYTES;
}

function siteUrl(value) {
  if (typeof value !== "string" || value.length > 4096 || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password;
  } catch {
    return false;
  }
}

function timestamp(value) {
  if (typeof value !== "string" || value.length > 64 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  const day = value.slice(0, 10);
  return Number.isFinite(Date.parse(value)) && new Date(day).toISOString().slice(0, 10) === day;
}

const text = value => typeof value === "string";
const unsafeKeys = new Set(["__proto__", "prototype", "constructor"]);

function validResult(value, args) {
  if (!siteUrl(value?.source) || !timestamp(value.fetchedAt) || value.collection !== args.collection ||
      typeof value.truncated !== "boolean" || !Array.isArray(value.records)) return false;
  const ids = new Set();
  for (const record of value.records) {
    if (!text(record?.id) || !record.id.trim() || record.id.length > 200 || ids.has(record.id) ||
        (args.id !== undefined && record.id !== args.id) || !text(record.type) || !record.type || record.type.length > 200 ||
        !siteUrl(record.url)) return false;
    ids.add(record.id);
    for (const [key, field] of Object.entries(record)) {
      if (unsafeKeys.has(key) || !(text(field) || (Array.isArray(field) && field.every(text)))) return false;
    }
  }
  return true;
}

function boundRecords(result, entry) {
  const records = result.records;
  if (records.length <= 50 && fits(result, entry)) return result;

  // Every longer prefix costs more. A full result that missed the budget cannot be relabelled as truncated.
  const prefix = count => ({ ...result, records: records.slice(0, count), truncated: true });
  let low = 0;
  let high = Math.min(50, records.length - 1);
  while (low < high) {
    const count = Math.ceil((low + high) / 2);
    if (fits(prefix(count), entry)) low = count;
    else high = count - 1;
  }
  const selected = prefix(low);
  if (low && fits(selected, entry)) return selected;
  return { ok: false, reason: "This item is too large to show in chat. Read it on the site.", pageUrl: result.source };
}

const unreadable = () => ({ ok: false, reason: "The saved catalog could not be read. Reopen this site to check the available items." });

function withCatalogLimit(definition, snapshot) {
  if (definition.name !== "get_site_records") return definition;
  const collections = definition.inputSchema.properties.collection.enum;
  return {
    ...definition,
    async execute(args, context) {
      context?.signal?.throwIfAborted();
      if (!collections.includes(args?.collection) || !Object.hasOwn(args, "collection") ||
          Object.keys(args).some(key => key !== "collection" && key !== "id") ||
          (args.id !== undefined && (!text(args.id) || args.id.length > 200))) {
        return { ok: false, reason: "Ask which collection or item to show. Use only a listed collection and an optional item ID." };
      }
      // The pinned reader treats a missing or null collection as an empty list.
      if (!Array.isArray(snapshot.records?.[args.collection])) return unreadable();
      const result = await definition.execute.call(this, args, context).catch(() => null);
      context?.signal?.throwIfAborted();
      if (!validResult(result, args)) return unreadable();
      return boundRecords(result, this);
    },
  };
}

/** Reuse the same cached snapshot as the pinned actions. Only the records handler changes. */
export async function registerContent(ContentActions, actions) {
  const snapshot = await ContentActions.load();
  await ContentActions.registerActions({ register: definition => actions.register(withCatalogLimit(definition, snapshot)) });
}
