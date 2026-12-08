import { randomBytes } from "node:crypto";
import { URLSearchParams } from "node:url";

const MAX_FORM_BYTES = 8192;

export async function readForm(request) {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return receipt(422, "Send the form as URL-encoded fields.");
  }
  if (!request.body) return receipt(422, "Fill in the form before sending.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > MAX_FORM_BYTES) return receipt(422, "Shorten your entry and try again.");
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

export const hasEmail = (form) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.get("email")?.trim() ?? "");

export function receipt(status, message) {
  // Both the title and the message come from the application. No request values are rendered.
  const title = status === 200 ? "Request received" : "Check your details";
  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Larch &amp; Loaf Bakery</title>
  <link rel="stylesheet" href="/bakery.css">
</head>
<body>
  <main class="receipt">
    <h1>${title}</h1>
    <p>${message}</p>
    <p>Demo site: no booking is made and nothing is stored.</p>
    <a class="button" href="/">Back to Larch &amp; Loaf</a>
  </main>
</body>
</html>`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export function received() {
  const reference = randomBytes(3).toString("hex").toUpperCase();
  return receipt(200, `Request received, reference LL-${reference}.`);
}
