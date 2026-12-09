import { hasEmail, readForm, receipt, received } from "./forms.mjs";

const TIMES = new Set(["09:00", "10:30", "12:30", "14:00", "15:30"]);

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

export async function book(request, now = new Date()) {
  const fields = await readForm(request);
  if (fields instanceof Response) return fields;

  const date = fields.get("date") ?? "";
  if (!validDate(date)) return receipt(422, "Enter a valid date.");
  if (date < now.toISOString().slice(0, 10)) return receipt(422, "Choose today or a later date.");
  if (!TIMES.has(fields.get("time"))) return receipt(422, "Choose a time from the booking form.");

  const party = Number(fields.get("party"));
  if (!Number.isInteger(party) || party < 1 || party > 12) return receipt(422, "Enter a party size from 1 to 12.");

  const seating = fields.get("seating");
  if (seating !== "inside" && seating !== "outside") return receipt(422, "Choose inside or outside seating.");
  if (!fields.get("name")?.trim()) return receipt(422, "Enter your name.");
  if (!hasEmail(fields)) return receipt(422, "Enter a valid email address.");
  return received();
}
