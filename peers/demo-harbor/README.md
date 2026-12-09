# Harbor tours demo

Retrofit serves this synthetic site at `https://demo-harbor.thecreativetoken.com/`. The Harbor assistant answers from the published `harbor_tours` network. `pnpm peer:check` verifies the static tour and loop networks against their sources in `agent/`.

Set `DEMO_BAKERY_ORIGIN` to an exact bakery origin to add the bakery network to the served tour guide. The same origin is used in the network URL, the manifest's closed partner list and the page's connection and frame policies. Without it, the assistant answers about the harbor. Free AI is available when Harbor's exact origin is in `FREE_AI_DEMO_ORIGINS`. Otherwise the assistant uses the visitor's chosen AI provider.

The local Playwright configuration uses `http://demo-harbor.fixture.test:3010` and the bakery fixture at `http://127.0.0.1:3012`. The two hostnames give the runtime distinct origin boundaries. The production preparation and authorization requirements are in the demo plan.

Before contacting the bakery, the runtime shows the partner name, source origin and the proposed request. The visitor can decline, allow once, or allow the origin until they reload the page. The assistant sends the booking date, time, party size and preferences needed for the request. The browser runs the bakery network with Harbor's current AI router. The visitor enters their contact details and confirms in the bakery's own window. The chat can relay the bakery's response without the visitor's contact details.
