const HAS_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:\/\//;

/** Trims, and prefixes `https://` when the value has no scheme (score contract validation rule 3). */
export function withDefaultScheme(raw: string): string {
  const v = raw.trim();
  return v === "" || HAS_SCHEME.test(v) ? v : `https://${v}`;
}
