import { book } from "../lib/book.mjs";

export function POST(request) {
  return book(request);
}
