import { contact } from "../lib/contact.mjs";

export function POST(request) {
  return contact(request);
}
