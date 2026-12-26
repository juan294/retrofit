import { test, expect } from "./fixtures/csp";
import { accountFault, mailboxLink, newEmail, signIn } from "./support/account";
import { analyzeFixture } from "./support/agent";
import { buyPlan, startBilling } from "./support/billing";
import { addClaimTag, CLAIM_HOST, claimPanel, panelButton, setClockOffset, shownToken } from "./support/claims";
import { verifiedOwner } from "./support/publish";
import { API_KEY_TEXT, BILLING_TEXT } from "@/lib/site/billing-texts";
import { CLAIMS_TEXT } from "@/lib/site/claims-texts";
import { PUBLISH_TEXT } from "@/lib/site/publish-texts";
import { SAVE_REPORT_TEXT } from "@/lib/site/account-texts";
import { SIGN_IN_TEXT } from "@/lib/site/sign-in-texts";

const broken = { status: 200, contentType: "application/json", body: '{"ok":' };
const uncertain = /could not confirm/i;

test("a truncated signup keeps the address and consent until a deliberate, confirmed submission", async ({ page }) => {
  let posts = 0;
  await page.route("/api/notify", async route => {
    if (++posts === 1) {
      expect((await route.fetch()).status()).toBe(200);
      return route.fulfill(broken);
    }
    await route.continue();
  });
  await page.goto("/pricing");
  const email = newEmail("notify");
  const address = page.getByLabel("Email");
  const submit = page.getByRole("button", { name: "Notify me" });
  await address.fill(email);
  const consent = page.getByRole("checkbox");
  await consent.check();
  await submit.click();
  await expect(page.locator("#notify-status")).toContainText(uncertain);
  await expect(address).toHaveValue(email);
  await expect(consent).toBeChecked();
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  expect(posts).toBe(1);
  await submit.click();
  await expect(address).toHaveValue("");
  await expect(consent).not.toBeChecked();
  expect(posts).toBe(2);
});

test("a lost mail acknowledgement leaves the email in place and tells the visitor to check mail", async ({ page }) => {
  let sent = 0;
  await page.route("/api/auth/sign-in", async route => {
    sent++;
    expect((await route.fetch()).status()).toBe(200);
    await route.fulfill({ json: { sent: "true", message: SIGN_IN_TEXT.sent } });
  });
  const email = newEmail("sent");
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: SIGN_IN_TEXT.submit }).click();
  await expect(page.locator("#sign-in-status")).toContainText(/could not confirm.*check your email/i);
  await expect(page.getByLabel("Email")).toHaveValue(email);
  expect(await mailboxLink(page, email)).toBeTruthy();
  expect(sent).toBe(1);
});

test("a malformed start preserves the address and warns that another report may already exist", async ({ page }) => {
  let starts = 0;
  await page.route("/api/analyze", route => {
    starts++;
    return route.fulfill({ json: { id: "../account" } });
  });
  await page.goto("/");
  const address = page.getByLabel("Your website address");
  await address.fill("example.test");
  await page.getByRole("button", { name: "Score my site" }).click();
  await expect(page.locator("#site-url-error")).toContainText(/could not confirm.*report/i);
  await expect(address).toHaveValue("example.test");
  expect(starts).toBe(1);
});

test("judge activation checks the session once without sending the code again", async ({ page }) => {
  const calls: string[] = [];
  await page.route("/api/inference/session/judge", async route => {
    calls.push("activate");
    expect((await route.fetch()).status()).toBe(200);
    await route.fulfill(broken);
  });
  await page.route("/api/inference/status", route => {
    calls.push("check");
    return route.continue();
  });
  await page.goto("/judges");
  await page.getByLabel("Judge code").fill("judge-code-e2e");
  await page.getByRole("button", { name: "Turn on judge access" }).click();
  await expect(page.locator("#judge-code-status")).toHaveText("Judge access is on for this browser.");
  await expect(page.getByLabel("Judge code")).toHaveValue("");
  expect(calls).toEqual(["activate", "check"]);
});

test("a lost key response reveals only the active hint and requires an explicit revoke", async ({ page }) => {
  await signIn(page, newEmail("lost-key"));
  let posts = 0;
  await page.route("/api/account/keys", async route => {
    posts++;
    expect((await route.fetch()).status()).toBe(201);
    await route.fulfill({ ...broken, status: 201 });
  });
  const create = page.getByRole("button", { name: API_KEY_TEXT.create });
  await create.click();
  await expect(page.getByTestId("api-keys-message")).toContainText(/could not confirm.*revoke/i);
  await expect(page.getByTestId("api-key-item")).toHaveCount(1);
  await expect(page.getByTestId("api-key")).toHaveCount(0);
  await expect(create).toBeDisabled();
  expect(posts).toBe(1);
  let revokes = 0;
  await page.route("/api/account/keys/revoke", async route => {
    revokes++;
    expect((await route.fetch()).status()).toBe(200);
    await route.fulfill({ json: { message: API_KEY_TEXT.created } });
  });
  const item = page.getByTestId("api-key-item");
  await item.getByRole("button", { name: API_KEY_TEXT.revoke }).click();
  await item.getByRole("button", { name: API_KEY_TEXT.revokeConfirm }).click();
  await expect(page.getByTestId("api-keys-message")).toContainText(/could not confirm revocation.*no longer active/i);
  await expect(item).toHaveCount(0);
  await expect(create).toBeEnabled();
  expect(revokes).toBe(1);
  expect(posts).toBe(1);
});

test("a lost save answer reconciles by the exact read and a broken ZIP can be downloaded again", async ({ page }) => {
  await signIn(page, newEmail("save"));
  const id = await analyzeFixture(page, "bakery.fixture.test");
  let saves = 0;
  await page.route("/api/account/reports", async route => {
    saves++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    await route.fulfill({ json: { ...await response.json(), href: "/account/reports/wrong" } });
  });
  await page.getByRole("button", { name: SAVE_REPORT_TEXT.button }).click();
  await expect(page.getByTestId("save-report").getByRole("status")).toContainText(SAVE_REPORT_TEXT.alreadySaved);
  expect(saves).toBe(1);
  const path = "/p/" + id + "/bundle.zip";
  await page.route(path, route => route.abort("connectionreset"), { times: 1 });
  expect(await page.evaluate(url => fetch(url).then(() => true, () => false), path)).toBe(false);
  await expect(page.locator("#report-install")).toContainText(/interrupted/i);
  const next = await page.request.get(path);
  expect(next.status()).toBe(200);
  const archive = await next.body();
  expect(archive.readUInt32LE(archive.length - 22)).toBe(0x06054b50);
});

test("an interrupted token rotation retires the old token and never starts over by itself", async ({ page }) => {
  await signIn(page, newEmail("rotate"));
  await analyzeFixture(page, CLAIM_HOST);
  await page.goto("/account");
  await page.getByRole("button", { name: CLAIMS_TEXT.claimButton }).click();
  const panel = claimPanel(page, CLAIM_HOST);
  const original = await shownToken(panel);
  let rotations = 0;
  await page.route("/api/claims/start-over", async route => {
    rotations++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const body = await response.json();
    await route.fulfill({ json: { ...body, claim: { ...body.claim, host: "other.example" } } });
  });
  await panelButton(panel, CLAIMS_TEXT.startOver).click();
  await expect(page.getByTestId("claims-message")).toContainText(/could not confirm.*start over/i);
  await expect(panel.getByTestId("claim-token")).toHaveCount(0);
  expect(rotations).toBe(1);
  await page.unroute("/api/claims/start-over");
  await panelButton(panel, CLAIMS_TEXT.startOver).click();
  expect(await shownToken(panel)).not.toBe(original);
});

test("a wrong-host publication reply refreshes the authorized panel without publishing twice", async ({ page }) => {
  await verifiedOwner(page, CLAIM_HOST, "lost-publish");
  const panel = claimPanel(page, CLAIM_HOST);
  let posts = 0;
  await page.route("/api/publish", async route => {
    posts++;
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const body = await response.json();
    await route.fulfill({ json: { ...body, site: { ...body.site, host: "wrong.example", url: "https://wrong.example" } } });
  });
  await panelButton(panel, PUBLISH_TEXT.publish).click();
  await expect(page.getByTestId("claims-message")).toContainText(uncertain);
  const link = panel.getByTestId("publish-link");
  await expect(link).toHaveAttribute("href", /\/s\/claim\.fixture\.test/);
  const url = await link.getAttribute("href");
  expect((await page.request.get(url!)).status()).toBe(200);
  let removals = 0;
  await page.route("/api/publish/remove", async route => {
    removals++;
    expect((await route.fetch()).status()).toBe(200);
    await route.fulfill({ json: { message: PUBLISH_TEXT.unpublished } });
  });
  await panelButton(panel, PUBLISH_TEXT.unpublish).click();
  await expect(link).toHaveCount(0);
  await expect(page.getByTestId("claims-message")).toContainText(uncertain);
  expect((await page.request.get(url!)).status()).toBe(404);
  expect(removals).toBe(1);
  expect(posts).toBe(1);
});

test("a missing checkout reply leaves the visitor on pricing with an account check and no replay", async ({ page, request }) => {
  test.setTimeout(60_000);
  try {
    await startBilling(request);
    await signIn(page, newEmail("checkout"));
    await page.goto("/pricing");
    let posts = 0;
    await page.route("/api/billing/checkout", async route => {
      posts++;
      expect((await route.fetch()).status()).toBe(200);
      await route.fulfill(broken);
    });
    await page.getByRole("button", { name: BILLING_TEXT.upgrade("Pro") }).click();
    const notice = page.getByTestId("billing-message").filter({ hasText: uncertain });
    await expect(notice).toBeVisible();
    await expect(notice.getByRole("link")).toHaveAttribute("href", "/account");
    await expect(page).toHaveURL(/\/pricing$/);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    expect(posts).toBe(1);
  } finally {
    await setClockOffset(request, 0);
  }
});

test("interrupted claim creation, verification and removal always read the account back", async ({ page }) => {
  test.setTimeout(60_000);
  await signIn(page, newEmail("lost-claim"));
  await analyzeFixture(page, CLAIM_HOST);
  await page.goto("/account");
  const calls: string[] = [];
  for (const suffix of ["", "/check", "/remove"]) {
    await page.route("/api/claims" + suffix, async route => {
      calls.push(suffix);
      expect((await route.fetch()).status()).toBe(suffix ? 200 : 201);
      await route.abort("connectionreset");
    });
  }
  const alert = page.getByTestId("claims-message");
  await page.getByRole("button", { name: CLAIMS_TEXT.claimButton }).click();
  const panel = claimPanel(page, CLAIM_HOST);
  await expect(alert).toContainText(/could not confirm.*start over/i);
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId("claim-token")).toHaveCount(0);
  await panelButton(panel, CLAIMS_TEXT.startOver).click();
  await addClaimTag(page.request, CLAIM_HOST, await shownToken(panel));
  await panelButton(panel, CLAIMS_TEXT.checkAgain).click();
  await expect(panel.getByTestId("claim-status")).toHaveText(/^Verified on /);
  await expect(alert).toContainText(uncertain);
  await panelButton(panel, CLAIMS_TEXT.remove).click();
  await panelButton(panel, CLAIMS_TEXT.removeConfirm).click();
  await expect(panel).toHaveCount(0);
  await expect(alert).toContainText(uncertain);
  expect(calls).toEqual(["", "/check", "/remove"]);
});

test("a missing portal reply never redirects to a guessed site or replays", async ({ page, request }) => {
  test.setTimeout(60_000);
  try {
    await startBilling(request);
    await signIn(page, newEmail("lost-portal"));
    await buyPlan(page, "Pro");
    let posts = 0;
    await page.route("/api/billing/portal", async route => {
      posts++;
      expect((await route.fetch()).status()).toBe(200);
      await route.fulfill({ json: { url: "https://example.test/invalid" } });
    });
    await page.getByRole("button", { name: BILLING_TEXT.manage }).click();
    await expect(page.getByTestId("billing-message").filter({ hasText: uncertain })).toBeVisible();
    await expect(page.getByTestId("plan-name")).toHaveText("Pro");
    await expect(page).toHaveURL(/\/account/);
    expect(posts).toBe(1);
  } finally {
    await setClockOffset(request, 0);
  }
});

test("revoking a known key cannot clear a different lost key", async ({ page }) => {
  await signIn(page, newEmail("existing-key"));
  const create = page.getByRole("button", { name: API_KEY_TEXT.create });
  const items = page.getByTestId("api-key-item");
  await create.click();
  await expect(items).toHaveCount(1);
  await page.route("/api/account/keys", async route => {
    expect((await route.fetch()).status()).toBe(201);
    await route.abort();
  }, { times: 1 });
  const release = Promise.withResolvers<void>();
  await page.route(/\/account\?/, async route => {
    await release.promise;
    await route.continue();
  }, { times: 1 });
  try {
    await create.click();
    await expect(page.getByTestId("api-keys-message")).toContainText(uncertain);
    await expect(items.first().getByRole("button", { name: API_KEY_TEXT.revoke })).toBeDisabled();
  } finally {
    release.resolve();
  }
  await expect(items).toHaveCount(2);
  const revoke = async () => {
    await items.first().getByRole("button", { name: API_KEY_TEXT.revoke }).click();
    await items.first().getByRole("button", { name: API_KEY_TEXT.revokeConfirm }).click();
  };
  await revoke();
  await expect(items).toHaveCount(1);
  await expect(create).toBeDisabled();
  await expect(items.first()).toContainText(/new since.*UTC/i);
  await revoke();
  await expect(items).toHaveCount(0);
  await expect(create).toBeEnabled();
});

test("a missing pre-commit key does not lock creation forever", async ({ page }) => {
  await signIn(page, newEmail("no-key"));
  await page.route("/api/account/keys", route => route.abort(), { times: 1 });
  const create = page.getByRole("button", { name: API_KEY_TEXT.create });
  await create.click();
  await expect(page.getByTestId("api-keys-message")).toContainText(uncertain);
  await expect(create).toBeEnabled();
  await create.click();
  await expect(page.getByTestId("api-key-item")).toHaveCount(1);
});

test("if a lost key and the account read both fail, the account can be reopened without a write", async ({ page }) => {
  await signIn(page, newEmail("reopen-key"));
  let posts = 0;
  await page.route("/api/account/keys", async route => {
    posts++;
    expect((await route.fetch()).status()).toBe(201);
    await accountFault(page, "lists", true);
    await route.abort();
  });
  const reopen = page.getByRole("link", { name: "Reopen account" });
  try {
    await page.getByRole("button", { name: API_KEY_TEXT.create }).click();
    await expect(reopen).toBeVisible();
  } finally {
    await accountFault(page, "lists", false);
  }
  await reopen.click();
  await expect(page.getByTestId("api-key-item")).toHaveCount(1);
  await expect(page.getByTestId("api-key")).toHaveCount(0);
  expect(posts).toBe(1);
});

test("two tabs creating keys leave the owner free to revoke only the lost key", async ({ page, context }) => {
  await signIn(page, newEmail("two-keys"));
  const other = await context.newPage();
  await other.goto("/account");
  const items = page.getByTestId("api-key-item");
  const create = page.getByRole("button", { name: API_KEY_TEXT.create });
  let knownHint = "";
  await page.route("/api/account/keys", async route => {
    expect((await route.fetch()).status()).toBe(201);
    await other.getByRole("button", { name: API_KEY_TEXT.create }).click();
    knownHint = (await other.getByTestId("api-key").innerText()).trim().slice(-4);
    await route.abort();
  }, { times: 1 });
  await create.click();
  await expect(items).toHaveCount(2);
  await expect(create).toBeDisabled();
  await items.first().getByRole("button", { name: API_KEY_TEXT.revoke }).click();
  await items.first().getByRole("button", { name: API_KEY_TEXT.revokeConfirm }).click();
  await expect(items).toHaveCount(1);
  await expect(items).toContainText(knownHint);
  await expect(create).toBeEnabled();
});
