import { getConfig } from "@/lib/config";
import { getFixtureAuth } from "@/lib/server/runtime";
import { setFixtureOutage } from "@/lib/test-fixtures/outage";

export const dynamic = "force-dynamic";

/** A fixture outage can affect all account data, just account lists, or Auth deletion. */
export async function POST(request: Request) {
  if (!getConfig().fixturesEnabled) return new Response("Not found", { status: 404 });
  const body = (await request.json().catch(() => null)) as { on?: unknown; target?: unknown } | null;
  if (typeof body?.on !== "boolean") return new Response("on required", { status: 400 });
  if (body.target === "deleteUser") {
    const auth = getFixtureAuth();
    if (body.on) auth?.fail("deleteUser");
    else auth?.heal();
  } else {
    setFixtureOutage(body.on, body.target === "lists");
  }
  return Response.json({ on: body.on });
}
