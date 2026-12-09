import { hasEmail, readForm, receipt, received } from "./forms.mjs";

export async function contact(request) {
  const fields = await readForm(request);
  if (fields instanceof Response) return fields;
  if (!hasEmail(fields)) return receipt(422, "Enter a valid email address.");

  if (new URL(request.url).searchParams.get("form") !== "newsletter") {
    if (!fields.get("name")?.trim()) return receipt(422, "Enter your name.");
    if (!fields.get("message")?.trim()) return receipt(422, "Enter a message.");
  }
  return received();
}
