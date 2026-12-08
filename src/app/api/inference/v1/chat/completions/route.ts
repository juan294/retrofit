import { getConfig } from "@/lib/config";
import { handleInferencePreflight } from "@/lib/inference/demo-access";
import { handleChat } from "@/lib/inference/proxy";
import { getServerDeps } from "@/lib/server/runtime";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleChat(request, getServerDeps());
}

export function OPTIONS(request: Request): Response {
  return handleInferencePreflight(request, getConfig(), "POST");
}
