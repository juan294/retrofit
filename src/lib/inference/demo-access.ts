import type { Config } from "@/lib/config";

type InferenceOrigins = Pick<Config, "publicOrigin" | "freeAiDemoOrigins">;
export type InferenceCaller = { type: "firstParty" } | { type: "demo"; origin: string } | { type: "denied" };

/** An explicit Origin takes precedence. Refuse Fetch Metadata that contradicts its transport. */
export function inferenceCaller(request: Request, config: InferenceOrigins, publicRead = false): InferenceCaller {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (origin === null) {
    return fetchSite === "same-origin" || (publicRead && (fetchSite === null || fetchSite === "none"))
      ? { type: "firstParty" } : { type: "denied" };
  }
  if (origin === config.publicOrigin) {
    return fetchSite === null || fetchSite === "same-origin" ? { type: "firstParty" } : { type: "denied" };
  }
  // A deployment alias can serve a first-party request without being the canonical public origin.
  if (fetchSite === "same-origin" && origin === new URL(request.url).origin) return { type: "firstParty" };
  if ((fetchSite === null || fetchSite === "same-site" || fetchSite === "cross-site") && config.freeAiDemoOrigins.includes(origin)) {
    return { type: "demo", origin };
  }
  return { type: "denied" };
}

/** Echo only an already-approved demo origin. No cross-origin cookies or credentialed CORS. */
export function withDemoCors(response: Response, origin: string): Response {
  response.headers.set("access-control-allow-origin", origin);
  response.headers.set("access-control-expose-headers", "Retry-After");
  response.headers.append("vary", "Origin");
  return response;
}

const CORS_HEADERS = ["authorization", "content-type"];

export function handleInferencePreflight(request: Request, config: InferenceOrigins, method: "POST" | "GET"): Response {
  const caller = inferenceCaller(request, config, true);
  const allow = method === "GET" ? "GET, HEAD, OPTIONS" : "POST, OPTIONS";
  if (caller.type === "firstParty") return new Response(null, { status: 204, headers: { allow } });

  const vary = "Origin, Access-Control-Request-Method, Access-Control-Request-Headers";
  const requestedHeaders = request.headers.get("access-control-request-headers");
  const accepted = !requestedHeaders || requestedHeaders.split(",").every((header) => CORS_HEADERS.includes(header.trim().toLowerCase()));
  if (caller.type !== "demo" || request.headers.get("access-control-request-method") !== method || !accepted) {
    return new Response(null, { status: 403, headers: { vary } });
  }
  return new Response(null, {
    status: 204,
    headers: {
      allow,
      vary,
      "access-control-allow-origin": caller.origin,
      "access-control-allow-methods": method,
      "access-control-allow-headers": "Authorization, Content-Type",
    },
  });
}
