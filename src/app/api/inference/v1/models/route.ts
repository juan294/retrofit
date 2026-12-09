import { getConfig } from "@/lib/config";
import { handleInferencePreflight } from "@/lib/inference/demo-access";
import { handleModels } from "@/lib/inference/proxy";
import { getServerDeps } from "@/lib/server/runtime";

export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleModels(request, getServerDeps());
}

export function OPTIONS(request: Request): Response {
  return handleInferencePreflight(request, getConfig(), "GET");
}
