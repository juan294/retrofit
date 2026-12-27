# Retrofit recording handoff

Deliver one 4K master, 1:57 long, with Juan explaining the project in his own words over actual browser footage. Open on Larch & Loaf Bakery. A visitor on the Harbor tour site wants lunch after a tour. By the end, Harbor can ask the bakery about its hours and help the visitor request a table. The bakery still uses the booking form we saw in the first shot.

## Production status · 27 December 2026

Retrofit and Harbor now run [v0.8.0](../plans/2026-12-26-performance-and-outage-recovery-notes.md#production-deployment-of-v080) on `dpl_EhVnKKzfF4LR9UbG6wGMRS4Ed7o9`. The bakery runs `dpl_GHTr6bP93sbhT2gMwczNVFXBPSfE`, and its published score is 100. The baseline and steps below describe the recording from 9 December.

## Recording baseline · 9 December 2026

The v0.6.0 before and after takes are recorded. The three v0.7.0 retakes show the full-screen score, the installed assistant and Harbor. Use the existing footage for the original bakery and its private preview. Wait for the release operator’s cues before recording the new screens. [Deployment and recording record](../plans/2026-12-08-agent-acts-demo-notes.md)

| Destination | Recording baseline |
| --- | --- |
| Retrofit and Harbor | Both served v0.7.0 commit `cf1d37f` at `dpl_3pCFWKfDTRxgjceCpt6BvXQPQcR3` for the December 9 baseline. Harbor’s network links to the bakery. |
| Bakery | Before deployment `dpl_6PyFsRQaPkwNwyP6XD9ohFq9qm51` scored 40. Installed deployment `dpl_B3sn16JwJfDSGSiMVg3NXj78Vjr7` scored 71. The v0.7.0 reinstall `dpl_Dy4XyN7FotKZtBSHdd3pn79FC5Z6` now serves the bakery and its assistant at https://demo-bakery.thecreativetoken.com/assistant/. The saved report shows 10 of 15 checks passed. [Published report](https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com) |

## When to roll

1. **Score and Harbor cue.** After Juan approves the Retrofit release and its production checks, the operator confirms the new deployment and the full-screen score of 71. Harbor’s new stylesheet must load from its own origin. Keep the existing bakery deployment available for its compatibility check. [v0.7.0 demo update](demo-runbook.md#v070-demo-update)
2. **Installed assistant cue.** With Juan’s approvals, download the new bundle from the verified account, install into a fresh `retrofit-demo/bakery-after-v0.7.0/` copy, compare its files and set Harbor’s exact partner origin. After the separately authorized bakery deploy and confirmed test booking, give the crew the new deployment ID and assistant URL. Keep the original publication and 71/100 saved read. [Install, redeploy and check](demo-runbook.md#v070-demo-update)
3. **Camera cue.** On Juan’s go for each take, record the published score, the installed bakery and the Harbor exchange at the agreed display size. Save each take with its deployment ID. The editor delivers one 3840 × 2160 master, 1:57 long, and reviews it with Juan from frame zero. Obtain separate approval for YouTube and Devpost. [Recording runbook](demo-runbook.md#shot-list)

## Run the rehearsal

For a v0.6.0 retake on a clean crew machine, use the archived clone, tagged checkout, dependency installation and Chromium setup commands. Confirm the checkout resolves to `792d46a`. [v0.6.0 crew instructions](https://github.com/juan294/retrofit/blob/ee092de6fb1d2abb37d0d987e2338c8480d09aaf/docs/release/demo-recording-handoff.md#run-the-rehearsal)

Use Node.js 24 and pnpm 12.15.0 in the checkout containing the v0.7.0 changes. Run `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium` on a fresh machine. For a headless rehearsal run `pnpm demo:rehearse`. To show a rehearsal on Juan’s desktop, get his go for that take first and run `pnpm demo:rehearse --headed`. The rehearsal uses fixture accounts and a scripted model on ports 3010–3013. One operator runs it at a time. [Local resource contract](../development/resource-lifecycle.md)

The local rehearsal goes from 36 to 67 over HTTP. Its numbered shots are in `.local/demo-rehearsal/results/`. Frame 06b shows the local full-screen score. Frames 03, 07, 08 and 09 show the preview dialog, installed dialog, Harbor consent and bakery window. The five 3008 × 1692 review images in `.local/design/demo-ui-polish/shots/recording-*.png` show the score, installed reply, installed booking dialog, Harbor consent and the bakery window prompt before opening it. Use the live 40 and 71 figures in the film.

## Record the seven shots

Choose one future opening date and use it in every take. Type dates as YYYY-MM-DD. For the booking dialog use Rosa Demo and rosa-demo@example.test. Leave the optional phone field blank. Put contact details only in the bakery dialog. Use the same date in both assistant prompts. For example, on a December 2026 shoot, Sunday 20 December is `2026-12-20`. Pick another open date if the shoot takes place later.

| Cut | Operator action | What the viewer needs to see |
| --- | --- | --- |
| 0:00–0:13 | Start on the bakery homepage, open **Book a table**, then paste the bakery URL into Retrofit. Cut from the inspection to the baseline score. | Establish the original form and the owner’s problem. Someone browsing a different site has no way to ask this bakery for a table through its agent yet. |
| 0:13–0:34 | In the private preview, type “Request a table for two inside on [date] at 12:30.” Show the values and confirm the dry run. | Hold on **Preview only: nothing will be sent**. The owner can try the interaction before changing the site. |
| 0:34–0:49 | Show the verified owner state and ZIP download. Show the bundle’s `site/` files going into the existing bakery web root. Open `/assistant/` on the bakery. | Keep `agent-manifest.json` and the network JSON legible for a beat. Juan explains that the files describe the agent and its capabilities, and the runtime runs it in the visitor’s browser. |
| 0:49–1:01 | Open the full-screen score, then follow **See the full report** to the manifest, network and CORS checks. Show the badge linking to the report. [Recording URL](https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com/score) | Hold on the bakery hostname and **71 / 100**. The baseline was **40 / 100**. |
| 1:01–1:21 | Ask the installed bakery assistant for the same table. Enter the fictional details in its dialog, press **Request a table**, then hold on the bakery reference. | The original form received a request after confirmation. The reference acknowledges receipt. This fictional bakery does not reserve a table or send email. |
| 1:21–1:51 | On Harbor, type “Ask the bakery what time it opens on Sunday.” Frame the entire consent card and click **Allow**. Hold on the hours. Then type “Ask the bakery to book a table for two on [date]”. Allow the request, open the bakery window, confirm there, and return to Harbor. | Keep the bakery hostname and confirmation button in frame together. Finish on Harbor’s acknowledgment. A judge should be able to tell who asked, who received the contact details and what came back. |
| 1:51–1:57 | Hold the Retrofit wordmark and `retrofit.thecreativetoken.com`. | Give the viewer time to read the URL. Juan can close by explaining that another site owner can install the same open-source tool on a site they already run. |

## What matters to the judges

Conformance is the pass/fail first stage. Show the public network description, the browser runtime in use and an interface that performs a site action. In the scored round the four criteria have equal weight. Technical implementation breaks the first tie. [Official judging rules](https://cognizant-agenticweb.devpost.com/rules)

| Criterion | Evidence to protect in the edit |
| --- | --- |
| Technological implementation | Keep the transition from installed files to a working assistant, then show Harbor calling the bakery across two visible origins. |
| Design | Give the viewer time to read the preview warning, the permission to contact the bakery and the final submit button. Each click has a different consequence. |
| Potential impact | Show the same bakery form before and after installation. A small business keeps its site and can receive requests from visitors who began elsewhere. Include the reusable project link in the written submission. [Retrofit source](https://github.com/juan294/retrofit) |
| Quality of the idea | Use the tour visitor’s lunch request to explain why two independent sites would cooperate. The bakery owns the form and receives the details. Harbor receives the outcome. |

If the rough cut runs long, trim typing, loading screens and file copying first. Protect the full Harbor exchange. A judge who watches with the sound off should still see consent, a change of site and the outcome.

## On recording day

- If a before take needs replacing after installation, keep the current deployment intact until Juan authorizes the before redeployment and restoration. A cached crawl can outlive a deployment change. Have the operator verify the read timestamp and deployment ID together. [Retake procedure](demo-runbook.md#retake-from-the-before-state)
- Juan approves each production step, recording, YouTube upload and Devpost submission separately. For any take that opens or controls Juan’s desktop, announce the action and expected duration, then wait for his go for that take.
- Keep one bakery assistant tab and one Harbor tab for retakes. Reload the affected tab if its 15-minute free session expires. If the key panel appears, pause the take and ask the operator to check the machine clock, approved origins and public pool. Each demo origin defaults to six new sessions per network per hour. Keep sign-in, claim tokens, judge codes, provider badges, unrelated tabs and real personal details out of frame.
- Review the exported master from 0:00. Check that the first frame shows the bakery, the consent controls and both hostnames are legible, and the file ends before 2:00. Use Juan’s own explanation. Use only material cleared for the submission and keep third-party trademarks off screen. The release owner handles the public YouTube link and Devpost entry after approval. [Official video requirements](https://cognizant-agenticweb.devpost.com/#requirements)
