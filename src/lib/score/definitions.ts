// The score/v2 table shared by the scorer and the report UI.
export const SCORE_VERSION = "score/v2";

export const CHECK_DEFINITIONS = [
  { id: "aw.manifest", group: "Agentic web", weight: 15, rule: "/agent-manifest.json returns JSON with a network that has name, front_man and hocon" },
  { id: "aw.network-valid", group: "Agentic web", weight: 10, rule: "The declared network loads and passes validateNetwork" },
  { id: "aw.cors", group: "Agentic web", weight: 5, rule: "The manifest response permits other origins" },
  { id: "disc.robots-agents", group: "Discoverability", weight: 8, rule: "robots.txt does not disallow / for GPTBot, ClaudeBot, PerplexityBot, Google-Extended or RetrofitBot" },
  { id: "disc.sitemap", group: "Discoverability", weight: 4, rule: "The sitemap robots.txt declares (or /sitemap.xml when none is declared) returns XML" },
  { id: "disc.llms-txt", group: "Discoverability", weight: 4, rule: "/llms.txt returns text" },
  { id: "read.server-text", group: "Readable content", weight: 12, rule: "Home page HTML has at least 200 characters of main text without JavaScript (the body outside navigation when main is thinner)" },
  { id: "read.title-description", group: "Readable content", weight: 4, rule: "Title and meta description on the home page" },
  { id: "read.lang", group: "Readable content", weight: 2, rule: "<html lang> holds a well-formed language tag" },
  { id: "data.jsonld", group: "Structured data", weight: 8, rule: "At least one valid JSON-LD block" },
  { id: "data.business", group: "Structured data", weight: 6, rule: "The site's own entity is an Organization, LocalBusiness or Person with a name and an address or URL" },
  { id: "data.offers", group: "Structured data", weight: 6, rule: "Product, Offer, MenuItem, Event or Service present (not checked when a Person runs the site)" },
  { id: "data.hours", group: "Structured data", weight: 3, rule: "OpeningHoursSpecification present (not checked without LocalBusiness)" },
  { id: "act.form-labels", group: "Actionability", weight: 5, rule: "Every visible input in fetched forms has a label or aria-label" },
  { id: "act.task-links", group: "Actionability", weight: 4, rule: "Home page links to a task page or a contact address (contact, book, order, reserve, buy, menu in six languages, mailto: or tel:)" },
  { id: "sec.https", group: "Security", weight: 4, rule: "Final URL uses HTTPS" },
] as const;

export type CheckId = (typeof CHECK_DEFINITIONS)[number]["id"];
