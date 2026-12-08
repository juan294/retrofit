import { watchEmoji } from "/site-assets/runtime-icons.js";
import { demoBootOptions, demoSignInPending, setDemoProviderFallback } from "/site-assets/demo-ai.js";
import { loadTabByokSetup } from "/runtime/byok.js";
import { OpenRouterConnect } from "/runtime/openrouter-connect.js";
import { boot } from "/runtime/index.js";

const root = document.querySelector("#harbor-app");
const status = document.querySelector("#harbor-status");
const prompt = document.querySelector("#harbor-partner-prompt");
const connecting = "Connecting the assistant…";

watchEmoji(root);
try {
  const response = await fetch("/agent-manifest.json");
  if (!response.ok) throw new Error("Cannot read the Harbor assistant.");
  const manifest = await response.json();
  const router = manifest.llm_router.base_url;
  const provider = manifest.llm_router.byok_router;
  const offersFree = router !== provider && new URL(router).pathname === "/api/inference/v1";
  const free = offersFree ? await demoBootOptions(
    router, provider, status, loadTabByokSetup(), demoSignInPending(OpenRouterConnect.PENDING_ITEM),
  ) : {};
  const { engine } = await boot(root, free);
  if (offersFree) setDemoProviderFallback(root, router, provider, Boolean(free.model));
  if (manifest.allowed_peers.length > 1) prompt.hidden = false;
  if (status.textContent === connecting) {
    status.textContent = engine.byokKey && engine.byokKey !== "demo"
      ? "Harbor assistant ready."
      : "Add your AI provider key in AI model settings to start.";
  }
} catch {
  status.textContent = "The assistant could not load. The tour details are still available on this page.";
}
