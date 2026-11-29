import { test, expect } from "./fixtures/csp";
import { contrastOf } from "./support/contrast";
import { connectKey, mockOtari } from "./support/agent";
import { callerScript } from "./support/caller";

type Locator = import("@playwright/test").Locator;

test("the agent boot failure is a readable Field Inspection notice", async ({ page }) => {
  const message = "The agent manifest is temporarily unavailable.";
  await page.route("**/agent-manifest.json", (route) => route.fulfill({ status: 503, json: { message } }));
  await page.goto("/");
  const agent = page.getByRole("region", { name: "Agent", exact: true });
  const alert = agent.getByRole("alert");
  await expect(alert).toHaveText(message);
  await expect(agent.getByText("Action needed", { exact: true })).toBeVisible();
  const { ratio, color, background } = await contrastOf(alert);
  expect(ratio, `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
});

async function expectPhoneControl(control: Locator) {
  await expect(control).toBeVisible();
  expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const { ratio, color, background } = await contrastOf(control);
  expect(ratio, `${color} on ${background}`).toBeGreaterThanOrEqual(4.5);
}

test("chat and consent controls stay readable and reachable at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockOtari(page, callerScript);
  await page.goto("/conformance");
  await connectKey(page);
  const mount = page.getByTestId("preview-mount");
  await expectPhoneControl(mount.getByRole("button", { name: "Send", exact: true }));
  const input = mount.getByRole("textbox").last();
  await input.fill("call harbor_tours");
  await input.press("Enter");
  const consent = mount.locator(".ns-consent").last();
  for (const name of ["Allow", "Always allow", "Decline"]) {
    await expectPhoneControl(consent.getByRole("button", { name, exact: true }));
  }
  await consent.getByRole("button", { name: "Decline", exact: true }).click();
});
