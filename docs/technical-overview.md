# Retrofit technical overview

## Site analysis and assistant

- Site reads follow robots rules and enforce request-rate, size, time, and network address limits. The crawler treats fetched content as data.
- The score comes from deterministic checks. See the [crawler and score API](https://retrofit.thecreativetoken.com/bot) for limits and the JSON endpoint.
- The preview uses a validated agent network. The vendored [Open Agentic Web runtime](../public/runtime/README.md) runs in the browser. A preview of an unclaimed site stays private and is marked unofficial. Cross-site access requires consent.
- With an account, you can save reports, claim a site by meta tag or DNS record, and publish its report and assistant on Retrofit. The downloadable bundle can also be installed on a site you own.
- Free AI is the default in the preview. Under Advanced, visitors can connect their own provider account. Their browser sends the key and chat requests directly to that provider. See the [judges page](https://retrofit.thecreativetoken.com/judges) for challenge access and [pricing](https://retrofit.thecreativetoken.com/pricing) for current terms.

The [agent manifest](https://retrofit.thecreativetoken.com/agent-manifest.json) describes the read-only `website_score_site` tool. `GET /api/score?url=<public website address>` returns the score as JSON.

## Local development

Use Node.js 24 and pnpm 12. The Next.js app runs on `http://127.0.0.1:3009` with an in-memory store and requires no AI provider for the site score.

```sh
pnpm install
pnpm dev
```

For test and release instructions, see [AGENTS.md](../AGENTS.md), [resource ownership](development/resource-lifecycle.md), and the [release procedure](release/release-playbook.md). The local database tests require Docker and the Supabase CLI. See the [stack and hosting decision](decisions/2026-11-15-stack-and-hosting.md) for production architecture.
