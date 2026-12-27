const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** True for a lower-case UUID (an account or saved report id). */
export function isUuid(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}
