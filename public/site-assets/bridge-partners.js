const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

function exactPartnerOrigin(value) {
  if (typeof value !== "string" || value.includes("*")) return false;
  try {
    const url = new URL(value);
    if (url.origin !== value) return false;
    if (url.protocol === "https:") return true;
    if (url.protocol !== "http:" || location.protocol !== "http:" || !loopbackHosts.has(location.hostname)) return false;
    return loopbackHosts.has(url.hostname) || (
      location.origin === "http://127.0.0.1:3012" && url.origin === "http://demo-harbor.fixture.test:3010"
    );
  } catch {
    return false;
  }
}

/** A missing or malformed owner list leaves the public reads available. */
export async function loadBookingPartners() {
  try {
    const response = await fetch(new URL("./partners.json", import.meta.url), {
      mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) return [];
    const { bookingPartners } = await response.json();
    if (!Array.isArray(bookingPartners) || !bookingPartners.every(exactPartnerOrigin)) return [];

    // Registry definitions have a 64 KiB limit, including the form's schema.
    if (JSON.stringify(bookingPartners).length > 60_000) return [];
    return [...new Set(bookingPartners)];
  } catch {
    return [];
  }
}
