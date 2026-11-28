// Plain-language fixes for the score/v2 checks, and the "fix these first" selection.
import { CHECK_DEFINITIONS, type CheckId } from "./definitions";

/** One sentence per check: what a site owner can change so the check passes. */
export const FIX_HINTS: Record<CheckId, string> = {
  "aw.manifest": "Publish /agent-manifest.json naming your agent network, so other agents and browsers can find it.",
  "aw.network-valid": "Make the network file that your manifest points to load and pass the runtime's validation.",
  "aw.cors": "Serve /agent-manifest.json with Access-Control-Allow-Origin: * so agents on other sites can read it.",
  "disc.robots-agents": "Let AI agents read your public pages: remove the Disallow: / rules for them in robots.txt.",
  "disc.sitemap": "Serve an XML sitemap at the URL declared in robots.txt, or at /sitemap.xml if you omit the declaration.",
  "disc.llms-txt": "Add /llms.txt: a short Markdown summary of your site with links to its most useful pages.",
  "read.server-text": "Include at least 200 characters of main content in the HTML your server sends so agents can read it without JavaScript.",
  "read.title-description": "Give the home page a clear title and a meta description.",
  "read.lang": "Set a well-formed language tag on the html element, for example <html lang=\"en-GB\">.",
  "data.jsonld": "Add schema.org JSON-LD to your pages so agents can read your facts without guessing.",
  "data.business": "Describe who runs the site in JSON-LD as an Organization, LocalBusiness or Person with a name and an address or URL.",
  "data.offers": "If your site offers products, services, menu items or events, describe them in JSON-LD as Product, Offer, MenuItem, Event or Service.",
  "data.hours": "Add your opening hours to your LocalBusiness JSON-LD as OpeningHoursSpecification.",
  "act.form-labels": "Give every form field a label, so an agent knows what to type where.",
  "act.task-links": "Link from the home page to a task such as booking or purchasing, or include an email or phone link so visitors can contact you.",
  "sec.https": "Serve the whole site over HTTPS.",
};

const ORDER = new Map<string, number>(CHECK_DEFINITIONS.map((d, i) => [d.id, i]));

/** The failed checks worth the most points, at most `n`, ties in definition order. */
export function fixFirst<T extends { id: string; weight: number; result: string }>(checks: readonly T[], n = 3): T[] {
  return checks
    .filter((c) => c.result === "fail")
    .sort((a, b) => b.weight - a.weight || (ORDER.get(a.id) ?? 99) - (ORDER.get(b.id) ?? 99))
    .slice(0, n);
}
