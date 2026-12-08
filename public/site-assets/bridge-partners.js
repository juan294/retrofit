function exactHttpOrigin(value) {
  if (typeof value !== "string" || value.includes("*")) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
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
    if (!Array.isArray(bookingPartners) || !bookingPartners.every(exactHttpOrigin)) return [];

    // Registry definitions have a 64 KiB limit, including the form's schema.
    if (JSON.stringify(bookingPartners).length > 60_000) return [];
    return [...new Set(bookingPartners)];
  } catch {
    return [];
  }
}
