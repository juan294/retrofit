import { getConfig } from "@/lib/config";
import { handleInferencePreflight } from "@/lib/inference/demo-access";
import { handleSession } from "@/lib/inference/session";
import { getServerDeps } from "@/lib/server/runtime";

export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleSession(request, getServerDeps());
}

export function OPTIONS(request: Request): Response {
  return handleInferencePreflight(request, getConfig(), "POST");
}
