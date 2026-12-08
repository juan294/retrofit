import { describe, expect, it } from "vitest";
import { loadConfig } from "@/lib/config";
import { handleInferencePreflight } from "@/lib/inference/demo-access";

const origin = "https://bakery.thecreativetoken.com";
const endpoint = "https://retrofit.thecreativetoken.com/api/inference/v1/chat/completions";
const config = loadConfig({ SESSION_SECRET: "x".repeat(32), FREE_AI_DEMO_ORIGINS: origin });

function preflight(overrides: Record<string, string> = {}) {
  return new Request(endpoint, { method: "OPTIONS", headers: {
    origin, "access-control-request-method": "POST", "access-control-request-headers": "content-type, authorization",
    ...overrides,
  } });
}

describe("demo inference preflight", () => {
  it("grants only the requesting origin, method and runtime headers", () => {
    const res = handleInferencePreflight(preflight(), config, "POST");
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(origin);
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
    expect(res.headers.get("access-control-allow-methods")).toBe("POST");
    expect(res.headers.get("access-control-allow-headers")).toBe("Authorization, Content-Type");
    expect(res.headers.get("vary")).toBe("Origin, Access-Control-Request-Method, Access-Control-Request-Headers");
  });

  const refusals: Record<string, string>[] = [
    { origin: "https://unlisted.thecreativetoken.com" },
    { origin: origin + "/" },
    { origin: origin + ", https://other.example" },
    { "access-control-request-method": "DELETE" },
    { "access-control-request-headers": "authorization, x-api-key" },
    { "sec-fetch-site": "same-origin" },
  ];
  it.each(refusals)("refuses invalid preflight %j without CORS", (headers) => {
    const res = handleInferencePreflight(preflight(headers), config, "POST");
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(res.headers.get("access-control-allow-credentials")).toBeNull();
  });
});
