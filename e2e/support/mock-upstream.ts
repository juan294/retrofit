import type { IncomingMessage, ServerResponse } from "node:http";
import { previewScript } from "./agent";
import { callerScript } from "./caller";
import { bookingScript } from "./demo-bakery";
import { sse, toolNames, type ChatBody } from "./mock-router";
import { isPartnerBakeryTurn, partnerBakeryScript } from "./partner-bakery";

/** Path of the mock Otari API on the 3013 test server (host 127.0.0.1). FREE_UPSTREAM_URL points here. */
export const UPSTREAM_PATH = "/otari/v1";
const UPSTREAM_ORIGIN = "http://127.0.0.1:3013";
export const UPSTREAM_BASE = `${UPSTREAM_ORIGIN}${UPSTREAM_PATH}`;
export const UPSTREAM_MODEL = "alibaba/qwen3.8-flash";
/** A visitor message containing this word makes the mock send part of an answer and then break the stream. */
export const PARTIAL_TRIGGER = "free-partial";

interface LogEntry {
  readonly path: string;
  readonly authorization: string;
  readonly cookie: string;
  readonly body: ChatBody | null;
}
const log: LogEntry[] = [];

const userText = (b: ChatBody) => [...b.messages].reverse().find((m) => m.role === "user")?.content ?? "";

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

/** Route handlers for startFixtureServer: the mock upstream plus a log the specs read and reset. */
export function upstreamRoutes() {
  return {
    [`${UPSTREAM_PATH}/models`]: (req: IncomingMessage, res: ServerResponse) => {
      log.push({ path: "models", authorization: req.headers.authorization ?? "", cookie: req.headers.cookie ?? "", body: null });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: UPSTREAM_MODEL }] }));
    },
    [`${UPSTREAM_PATH}/chat/completions`]: async (req: IncomingMessage, res: ServerResponse) => {
      const body = JSON.parse(await readBody(req)) as ChatBody;
      log.push({ path: "chat", authorization: req.headers.authorization ?? "", cookie: req.headers.cookie ?? "", body });
      if (userText(body).includes(PARTIAL_TRIGGER)) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "PARTIAL ANSWER THAT MUST NOT SHOW" } }] })}\n\n`);
        setTimeout(() => res.destroy(), 50);
        return;
      }
      const preview = toolNames(body).includes("content_specialist") || /snapshot|content_specialist/.test(body.messages[0]?.content ?? "");
      const localBooking = toolNames(body).includes("website_request_booking") && userText(body).startsWith("Request a table");
      const script = isPartnerBakeryTurn(body) ? partnerBakeryScript : localBooking ? bookingScript : preview ? previewScript : callerScript;
      const turn = script(body);
      res.writeHead(200, { "content-type": "text/event-stream" }).end(sse(turn, UPSTREAM_MODEL));
    },
    "/otari/_log": (_req: IncomingMessage, res: ServerResponse) => {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(log));
    },
    "/otari/_reset": (_req: IncomingMessage, res: ServerResponse) => {
      log.length = 0;
      res.writeHead(204).end();
    },
  };
}

export async function upstreamLog(): Promise<LogEntry[]> {
  return (await fetch(`${UPSTREAM_ORIGIN}/otari/_log`)).json() as Promise<LogEntry[]>;
}
export async function resetUpstreamLog(): Promise<void> {
  await fetch(`${UPSTREAM_ORIGIN}/otari/_reset`);
}
