# Retrofit technical overview

## Site analysis and assistant

- Site reads follow robots rules and enforce request-rate, size, time, and network address limits. The crawler treats fetched content as data.
- The score comes from deterministic checks. See the [crawler and score API](https://retrofit.thecreativetoken.com/bot) for limits and the JSON endpoint.
- The preview uses a validated agent network. The vendored [Open Agentic Web runtime](../public/runtime/README.md) runs in the browser. A preview of an unclaimed site stays private and is marked unofficial. Cross-site access requires consent.
- With an account, you can save reports, claim a site by meta tag or DNS record, and publish its report and assistant on Retrofit. The downloadable bundle can also be installed on a site you own.
- Free AI is the default in the preview. Under Advanced, visitors can connect their own provider account. Their browser sends the key and chat requests directly to that provider. See the [judges page](https://retrofit.thecreativetoken.com/judges) for challenge access and [pricing](https://retrofit.thecreativetoken.com/pricing) for current terms.

Retrofit's own assistant offers the read-only `website_score_site` tool. `GET /api/score?url=<public website address>` returns the score as JSON. [Public agent manifest](https://retrofit.thecreativetoken.com/agent-manifest.json)

## Confirmed actions and peer calls

The local candidate turns eligible same-origin HTML forms into actions. The generated `site-forms.json` carries form structure. The agent schema carries only the fields the model needs, and the browser confirmation dialog collects personal details. Hosted previews and published pages do a dry run. The installed assistant checks the live form again and sends one same-origin POST after confirmation. The agent receives a safe status. Merchant response text stays in the browser's receipt display. An uncertain submission blocks an identical repeat from the page. [Form action contract](research/form-action-tool-contract.md)

The published and installed bridges share public content search and structured records. The installed bridge also offers eligible booking, order and contact actions to the exact origins in the site owner's `bridge/partners.json`. The visitor first approves contact with the partner origin, then takes any write action in a confirmation window on the form owner's site. The requesting site receives a fixed outcome without the details entered in that window. [Bridge registration](../public/site-assets/bridge-actions.js#L6) and [partner confirmation](../public/site-assets/write-window.js#L10)

An allow-listed Retrofit demo origin can use the existing public free-AI pool with a short-lived token bound to that origin. The bakery and Harbor use this path in local tests. An installed assistant outside that allow-list uses the existing direct-provider setup. [Demo routing](../src/lib/peer/bakery.ts#L11) and [session implementation](../src/lib/inference/session.ts#L165)

## Local development

Use Node.js 24 and pnpm 12. The Next.js app runs on `http://127.0.0.1:3009` with an in-memory store and requires no AI provider for the site score.

```sh
pnpm install
pnpm dev
```

For test and release instructions, see [AGENTS.md](../AGENTS.md), [resource ownership](development/resource-lifecycle.md), and the [release procedure](release/release-playbook.md). The local database tests require Docker and the Supabase CLI. See the [stack and hosting decision](decisions/2026-11-15-stack-and-hosting.md) for production architecture.
