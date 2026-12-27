import { ContentActions } from "../content-actions.js";
import { registerContent } from "../catalog.js";
import { loadFormInventory } from "../form-submit.js";

const sharedFormKinds = new Set(["booking", "order", "contact"]);

export async function registerActions(actions) {
  // Public snapshot reads use the same data and schema as the site's own assistant.
  await registerContent(ContentActions, {
    register: definition => actions.register({ ...definition, availability: "bridge", callerOrigins: ["*"] }),
  });

  // Keep the baseline read bridge available if the optional form inventory is slow or missing.
  const inventory = await loadFormInventory({ signal: AbortSignal.timeout(3_000) }).catch(() => null);
  if (inventory?.mode !== "installed") return;
  const forms = inventory.actions.filter(form => sharedFormKinds.has(form.kind));
  if (!forms.length) return;

  const { loadBookingPartners } = await import("./bridge-partners.js");
  const callerOrigins = await loadBookingPartners();
  if (!callerOrigins.length) return;

  const { executeWriteWindow } = await import("./write-window.js");
  for (const form of forms) {
    actions.register({
      name: form.name,
      description: form.description + " The visitor enters their details in the site's own window.",
      inputSchema: form.inputSchema,
      effect: "irreversible",
      availability: "bridge",
      confirmsInWindow: true,
      callerOrigins,
      execute: (args, context) => executeWriteWindow(form, callerOrigins, args, context),
    });
  }
}
