import { WIDGET_STYLESHEET } from "@/lib/generate/site-assets";
import type { FormKind } from "@/lib/forms/classify";

/** The caller supplies the generator's validated host and ISO date. */
export function assistantHtml(host: string, date: string, hasActions: boolean): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${host} assistant</title>
  <link rel="stylesheet" href="retrofit-assistant.css">
  <link rel="stylesheet" href="${WIDGET_STYLESHEET}">
  <script type="module" src="site.js"></script>
</head>
<body>
  <main id="assistant" class="assistant">
    <header class="assistant-heading">
      <p class="assistant-label">Assistant · built with Retrofit</p>
      <h1>Ask <span>${host}</span></h1>
    </header>
    <div class="assistant-notice">
      <p>Answers come from the public pages of <a href="/">${host}</a>, saved on ${date}. ${hasActions ? "You review each form request and enter your personal details before your browser sends it." : "Follow the source links to order, book or pay."}</p>
      <p>Your messages and the page data the assistant reads go to the AI provider you choose.</p>
      <p id="assistant-status" role="status">Connecting the assistant…</p>
    </div>
    <div id="agent-app" class="rf-widget rf-widget-fi rf-quiet-badge">
      <div data-ns-slot="header"></div>
      <div data-ns-slot="chat"></div>
      <div data-ns-slot="agents"></div>
      <div data-ns-slot="settings"></div>
    </div>
  </main>
</body>
</html>
`;
}

const formEffects: Record<FormKind, string> = {
  booking: "request a booking",
  order: "place an order",
  contact: "send a message",
  signup: "sign up",
  other: "submit a form",
};

export function assistantScript(host: string, date: string, kinds: FormKind[], demo?: { router: string; byok: string }): string {
  const opening = `I answer questions about ${host} from its public pages, saved on ${date}.`;
  const actions = kinds.length ? ` I can also ${new Intl.ListFormat("en", { type: "disjunction" }).format(kinds.map(kind => formEffects[kind]))} after you confirm.` : "";
  const demoImports = demo ? `import { demoBootOptions, demoSignInPending, setDemoProviderFallback } from "../demo-ai.js";
import { loadTabByokSetup } from "../runtime/byok.js";
import { OpenRouterConnect } from "../runtime/openrouter-connect.js";
` : "";
  const demoSetup = demo ? `  const free = await demoBootOptions(
    ${JSON.stringify(demo.router)}, ${JSON.stringify(demo.byok)}, status, loadTabByokSetup(), demoSignInPending(OpenRouterConnect.PENDING_ITEM),
  );
` : "";
  const demoFallback = demo ? `  setDemoProviderFallback(document, ${JSON.stringify(demo.router)}, ${JSON.stringify(demo.byok)}, Boolean(free.model));
` : "";
  return `import { watchEmoji } from "./runtime-icons.js";
import { installFormReview } from "../form-dialog.js";
${demoImports}
const root = new URL("../", import.meta.url);
const status = document.querySelector("#assistant-status");
// The runtime writes emoji as icons; runtime-icons.js shows line icons in their place.
watchEmoji(document.querySelector("#agent-app"));
try {
  const { boot } = await import("../runtime/index.js");
${demoSetup}  const { engine } = await boot("#agent-app", {
    originUrl: root.href,
    sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", root).href,
${demo ? "    ...free,\n" : ""}  });
  await installFormReview(engine);
${demoFallback}  const connected = engine.byokKey && engine.byokKey !== "demo";
  if (status.textContent === "Connecting the assistant…") {
    status.textContent = connected
      ? "Assistant connected to this page."
      : "Assistant needs your AI provider key. Add it in AI model settings below.";
  }
  if (connected) {
    const greeting = document.querySelector("#ns-msgs .ns-msg.bot");
    if (greeting) greeting.textContent = ${JSON.stringify(opening + actions)};
  }
} catch (error) {
  status.textContent = "The assistant could not load. You can still use the site directly.";
  console.error("Assistant startup failed", error);
}
`;
}
