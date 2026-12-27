import { checkSavedReport, handleSaveReport } from "@/lib/api/saved-reports";
import { getServerDeps } from "@/lib/server/runtime";

export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return checkSavedReport(request, getServerDeps());
}

export function POST(request: Request): Promise<Response> {
  return handleSaveReport(request, getServerDeps());
}
