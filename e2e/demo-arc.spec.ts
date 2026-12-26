import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { SAVE_REPORT_TEXT } from "@/lib/site/account-texts";
import { CLAIMS_TEXT } from "@/lib/site/claims-texts";
import { PUBLISH_TEXT } from "@/lib/site/publish-texts";
import { networkNameFor } from "@/lib/generate/network";
import { OWNER_REREAD_S } from "@/lib/crawl/jobs";
import { test, expect } from "./fixtures/csp";
import { newEmail, signIn } from "./support/account";
import { checkAgain, panelButton, setClockOffset, shownToken } from "./support/claims";
import {
  BAKERY_ORIGIN, analyzeBakery, askForBooking, bookingArgs, downloadBakeryBundle, enterBookingDetails,
  expectPrivateDetails, serveDemoBakery, visitor,
} from "./support/demo-bakery";
import { resetUpstreamLog, upstreamLog } from "./support/mock-upstream";
import {
  allowHarborPartner, askHarbor, HARBOR_BOOK_ANSWER, HARBOR_ORIGIN, HARBOR_READ_ANSWER, openBakeryWindow, openHarbor,
} from "./support/partner-bakery";

const exec = promisify(execFile);
const host = new URL(BAKERY_ORIGIN).host;
// The form tests can already have a completed report for this exact loopback origin.
const freshReadMs = 24 * 3600_000 + 1000;
const ownerRereadMs = (OWNER_REREAD_S + 60) * 1000;
const installChecks = ["aw.manifest", "aw.network-valid", "aw.cors"];

// Request traces can include signed demo headers. The screenshots contain no typed details.
test.use({ trace: "off", viewport: { width: 1440, height: 980 } });

test("the bakery demo scores, reviews, installs, publishes and confirms two private bookings", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  const date = bookingArgs().date;
  const expectedBooking = { ...bookingArgs(date), party: "2", ...visitor };
  await resetUpstreamLog();
  const project = await mkdtemp(path.join(tmpdir(), "retrofit-bakery-rehearsal-"));
  const publicDir = path.join(project, "public");
  const hostingConfig = path.join(project, "vercel.json");
  const snap = async (label: string) => {
    await page.screenshot({ path: testInfo.outputPath(`${label}.png`), animations: "disabled" });
  };
  const recordingShot = async (label: string) => {
    const originalSize = page.viewportSize()!;
    await page.setViewportSize({ width: 3008, height: 1692 });
    try {
      await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo(0, 0);
      });
      await page.screenshot({ path: `.local/design/demo-ui-polish/shots/recording-${label}.png`, scale: "css", animations: "disabled" });
    } finally {
      await page.setViewportSize(originalSize);
    }
  };
  const checkResults = () => page.locator('[data-testid^="check-"]').evaluateAll(rows => Object.fromEntries(
    rows.map(row => [row.getAttribute("data-testid")?.slice("check-".length), row.querySelector("strong")?.textContent]),
  ));

  try {
    await cp("demo-sites/bakery", project, { recursive: true });
    const { bundle, baseline } = await test.step("Score the original bakery, review a dry run, and verify ownership", async () => {
      const original = await serveDemoBakery({ publicDir, hostingConfig });
      try {
        expect((await request.get(`${BAKERY_ORIGIN}/agent-manifest.json`)).status()).toBe(404);
        const resume = Promise.withResolvers<void>();
        // Start after the shared cache expires, then hold the first read to inspect the map.
        await setClockOffset(request, freshReadMs);
        await page.route(/\/api\/analyze\/[0-9a-f]{32}\?include=result$/, async route => {
          await resume.promise;
          await route.continue();
        }, { times: 1 });
        const analysis = analyzeBakery(page);
        try {
          await expect(page.getByTestId("analysis-progress").locator("canvas")).toBeVisible();
          await snap("01-inspection");
        } finally {
          resume.resolve();
          await analysis;
        }
        await expect(page.getByTestId("analysis-progress")).toHaveCount(0);
        await expect(page.getByRole("status").filter({ hasText: "The report is ready." })).toHaveCount(1);
        await expect(page.getByTestId("score-total")).toHaveText("36");
        const baseline = await checkResults();
        expect(Object.keys(baseline).length).toBeGreaterThan(installChecks.length);
        for (const id of installChecks) expect(baseline[id], id).toMatch(/^(fail|not checked)$/);
        const beforeReport = new URL(page.url()).pathname;
        await snap("02-before-score");

        await askForBooking(page, date);
        const preview = page.getByRole("dialog");
        await expect(preview.getByRole("heading")).toHaveText("Preview only: nothing will be sent");
        await snap("03-dry-run");
        await enterBookingDetails(preview);
        await preview.getByRole("button", { name: "Preview only: nothing will be sent" }).click();
        await expect(page.locator("#ns-msgs")).toContainText("Preview only. Nothing was sent.");
        expect(original.posts).toEqual([]);

        await signIn(page, newEmail("demo-arc"), beforeReport);
        await page.getByRole("button", { name: SAVE_REPORT_TEXT.button }).click();
        await expect(page.getByTestId("save-report").getByRole("status")).toContainText(SAVE_REPORT_TEXT.saved);
        await page.getByRole("link", { name: SAVE_REPORT_TEXT.openAccount }).click();
        const source = CLAIMS_TEXT.sourceFromAnalysis(host);
        await expect(page.getByRole("option", { name: source })).toHaveCount(1);
        await page.getByLabel(CLAIMS_TEXT.sourceLabel).selectOption({ label: source });
        await page.getByLabel(CLAIMS_TEXT.methodMeta).check();
        await page.getByRole("button", { name: CLAIMS_TEXT.claimButton }).click();
        const claim = page.locator(`[data-testid="claim"][data-host="${host}"]`);
        await expect(claim.getByTestId("claim-token")).toBeVisible();
        const home = path.join(publicDir, "index.html");
        const tag = CLAIMS_TEXT.metaTag(await shownToken(claim));
        await writeFile(home, (await readFile(home, "utf8")).replace("</head>", `${tag}\n</head>`));
        await checkAgain(claim);
        await expect(claim.getByTestId("claim-status")).toHaveText(/^Verified on /);
        await page.reload();
        await expect(claim.getByTestId("claim-status")).toHaveText(/^Verified on /);
        await expect(claim.getByTestId("claim-token")).toHaveCount(0);
        await snap("04-verified-ownership");
        await page.goto(beforeReport);
        return { bundle: await downloadBakeryBundle(page, testInfo), baseline };
      } finally {
        await original.close();
      }
    });

    try {
      const { installBundle } = await import("../tools/demo/install-bundle.mjs");
      await installBundle(path.dirname(bundle.installed), project);
      await allowHarborPartner(publicDir);
      const installed = await serveDemoBakery({ publicDir, hostingConfig });
      try {
        await test.step("Analyze the installation after the owner window, publish, and read the badge", async () => {
          await setClockOffset(request, freshReadMs + ownerRereadMs);
          await analyzeBakery(page);
          await expect(page.getByTestId("score-total")).toHaveText("67");
          expect(await checkResults()).toEqual({ ...baseline, ...Object.fromEntries(installChecks.map(id => [id, "pass"])) });
          await snap("05-after-score");
          const retrofitOrigin = new URL(page.url()).origin;
          await page.goto("/account");
          const claim = page.locator(`[data-testid="claim"][data-host="${host}"]`);
          await panelButton(claim, PUBLISH_TEXT.publish).click();
          await expect(claim.getByTestId("claim-message")).toHaveText(PUBLISH_TEXT.published);
          const publication = `${retrofitOrigin}/s/${host}`;
          await expect(claim.getByTestId("publish-link")).toHaveAttribute("href", publication);
          const badge = await request.get(`/badge/${host}.svg`);
          expect(badge.status()).toBe(200);
          expect(await badge.text()).toContain("Agent-ready 67/100 · verified by Retrofit");
          await page.goto(publication);
          await expect(page.getByTestId("score-total")).toHaveText("67");
          await snap("06-published-report");
          await page.getByRole("link", { name: "Show the score full screen" }).click();
          await expect(page).toHaveURL(`${publication}/score`);
          await expect(page.getByTestId("score-total")).toHaveText("67");
          await snap("06b-score-view");
          await recordingShot("score");
          const { stdout } = await exec(process.execPath, ["tools/agentic-web/scripts/check_partner.mjs", `${publication}/${networkNameFor(host)}`, "--origin", HARBOR_ORIGIN], { timeout: 15_000, encoding: "utf8" });
          expect(stdout).toContain(`Its bridge loads ${publication}/bridge/bridge-actions.js.`);
          await testInfo.attach("rehearsal published partner check", { body: stdout, contentType: "text/plain" });
        });

        await test.step("Confirm a booking on the installed bakery using free AI", async () => {
          await page.goto(`${BAKERY_ORIGIN}/assistant/`);
          await expect(page.locator("#assistant-status")).toHaveText("Using Retrofit's free AI.");
          await expect(page.getByPlaceholder("Paste your API key")).toBeHidden();
          await askForBooking(page, date);
          const dialog = page.getByRole("dialog");
          await expect(dialog.getByRole("heading")).toHaveText("Review your booking request");
          await snap("07-installed-confirmation");
          await recordingShot("installed-dialog");
          await enterBookingDetails(dialog);
          await dialog.getByRole("button", { name: "Request a table" }).click();
          await expect(page.locator("[data-retrofit-form-receipt]")).toContainText(/Reference LL-[A-F0-9]{6}/);
          await expect(page.locator("#ns-msgs")).toContainText("The bakery received your request.");
          expect(installed.posts.map(Object.fromEntries)).toEqual([expectedBooking]);
          await recordingShot("installed-answer");
        });

        await test.step("Get Harbor consent, read and confirm a booking in the bakery window", async () => {
          const bakeryContacts: string[] = [];
          page.on("request", outgoing => {
            if (new URL(outgoing.url()).origin === BAKERY_ORIGIN) bakeryContacts.push(outgoing.url());
          });
          await openHarbor(page);
          const read = await askHarbor(page, "read");
          await expect(read).toContainText(host);
          expect(bakeryContacts).toEqual([]);
          await snap("08-harbor-consent");
          await recordingShot("harbor-consent");
          await read.getByRole("button", { name: "Allow", exact: true }).click();
          await expect(page.locator("#ns-msgs")).toContainText(HARBOR_READ_ANSWER);

          const book = await askHarbor(page, "book", date);
          await book.getByRole("button", { name: "Allow", exact: true }).click();
          const prompt = page.locator(".ns-action-window").last();
          await expect(prompt.getByRole("button", { name: /^Open / })).toBeVisible();
          await recordingShot("harbor-window-prompt");
          const { popup, dialog } = await openBakeryWindow(page, prompt);
          await popup.screenshot({ path: testInfo.outputPath("09-bakery-partner-window.png"), animations: "disabled" });
          await enterBookingDetails(dialog);
          await dialog.getByRole("button", { name: "Request a table" }).click();
          await expect(page.locator("#ns-msgs")).toContainText(HARBOR_BOOK_ANSWER);
          expect(installed.posts.map(Object.fromEntries)).toEqual([expectedBooking, expectedBooking]);
        });

        const requests = (await upstreamLog()).flatMap(({ body }) => body ? [body] : []);
        expect(requests.length).toBeGreaterThanOrEqual(10);
        expectPrivateDetails(requests);
      } finally {
        await installed.close();
      }
    } finally {
      await bundle.clean();
    }
  } finally {
    try { await setClockOffset(request, 0); } finally { await rm(project, { recursive: true, force: true }); }
  }
});
