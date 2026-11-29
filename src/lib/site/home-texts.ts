import type { CheckId } from "@/lib/score/definitions";

const headlineLines = ["Can AI agents", "read your", "website?"] as const;

export const HOME_TEXT = {
  form: "Form R-01 · Agent readiness inspection",
  eyebrow: "Inspection for the open agentic web",
  headline: headlineLines.join(" "),
  headlineLines,
  lead: "Add an assistant that answers questions from your site and helps visitors find the right page.",
  crawler: "Retrofit reads your public pages, your robots.txt, sitemap, llms.txt and agent manifest. It skips sign-in, account and checkout pages and follows your robots rules.",
  crawlerLink: "How RetrofitBot reads your site",
  outputTitleLines: ["One address in.", "Three things out."],
  outputs: [
    { title: "A score out of 100", text: "Sixteen checks with evidence, and the three fixes that are worth the most points." },
    { title: "A working agent", text: "Built from your public pages. It runs in the browser, so you can try it before you install anything." },
    { title: "The files, yours to keep", text: "Download the bundle and copy it to your web root. No rebuild of your website." },
  ],
  sheetLabel: "The inspection sheet",
  sheetTitle: "Sixteen checks. Evidence for each one.",
  sheetIntro: "Can an agent find your site, read it without JavaScript, understand what you sell and act on it? Every line shows what Retrofit found, and the fixes worth the most points come first.",
  agentLabel: "Live on this page",
  agentTitle: "Ask Retrofit's own agent.",
  agentIntro: "Retrofit runs the same kind of agent it builds for you. It works in your browser, and it asks before it contacts any other site.",
  installLabel: "Work order",
  installTitle: "We can also set it up for you.",
  installIntro: "Send us your address. We install the agent on your site and hand it over.",
  publicReportTitle: "Is your site ready for agents?",
  publicReportAction: "Score my site",
} as const;

export const HOME_EXAMPLE_CHECKS = [
  { id: "aw.manifest", result: "Fail" },
  { id: "read.server-text", result: "Pass" },
  { id: "disc.robots-agents", result: "Pass" },
  { id: "data.jsonld", result: "Pass" },
  { id: "data.offers", result: "Fail" },
] as const satisfies readonly { id: CheckId; result: "Pass" | "Fail" }[];
