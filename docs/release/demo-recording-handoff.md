# Retrofit recording handoff

Deliver one 4K master, 1:57 long, with Juan explaining the project in his own words over actual browser footage. Open on Larch & Loaf Bakery. A visitor on the Harbor tour site wants lunch after a tour. By the end, Harbor can ask the bakery about its hours and help the visitor request a table. The bakery still uses the booking form we saw in the first shot.

## Production status · 9 December 2026, 08:16 Madrid

**Rehearsal can start. Hold the live bakery and Harbor takes until the release operator gives the crew the before and after cues below.** Retrofit v0.6.0 is released. The public version endpoint, GitHub’s annotated tag and the remote production branch all resolve to `792d46a6e887e58d7773b4be6265cdea4ed192ba`. The release record binds Retrofit and Harbor to Vercel deployment `dpl_Gb9A51NNwCGab8LfVpDdpenc2oNt` and records 24 accepted production checks. [Live version](https://retrofit.thecreativetoken.com/api/version) · [GitHub Release](https://github.com/juan294/retrofit/releases/tag/v0.6.0) · [Release evidence and configuration](2026-12-09-v0.6.0-notes.md#released-on-2026-12-09)

| Crew destination | What was verified |
| --- | --- |
| [Retrofit](https://retrofit.thecreativetoken.com/) | Production serves the tagged commit. Use this site to score the bakery, open its private preview and download the bundle. |
| [Harbor tours](https://demo-harbor.thecreativetoken.com/) | The page and manifest load. The page mentions Larch & Loaf, but the live tours network contains no bakery origin. The cross-site scene is pending. [Harbor network](https://demo-harbor.thecreativetoken.com/harbor_tours.network.json) |
| Proposed bakery host, `demo-bakery.thecreativetoken.com` | DNS returned NXDOMAIN. The intended public report at `https://retrofit.thecreativetoken.com/s/demo-bakery.thecreativetoken.com` returned 404. Treat the bakery hostname, its `/assistant/` path, the live scores and the badge as pending until the operator supplies verified links. |

## When to roll

1. **Release operator, prepare the live demo.** The application release is complete. Obtain Juan’s approval for the bakery hostname, separate Vercel project, DNS and clean bakery deployment. Use the tagged bakery source. The release record lists `DEMO_BAKERY_ORIGIN` and `FREE_AI_DEMO_ORIGINS` as unset at release. With authorization, configure the exact approved bakery origin and allow-list both the bakery and Harbor, preserving existing authorized origins. Apply the configuration in an authorized production deployment. Verify both aliases, commit, new deployment ID and the bakery partner in Harbor’s network. Check free AI capacity and judge access. [Operator instructions, steps 2–6](demo-runbook.md#production-preparation)
2. **Before cue, record shots 1 and 2.** The operator gives the crew the working HTTPS bakery URL and before deployment ID, verifies that the homepage and booking form load and that `/agent-manifest.json` is absent, then records the actual baseline score, report link and successful-read time. Verify ownership off camera for the later shots. The camera operator captures the original form, baseline and dry run on Juan’s go. Play those takes back and save them with the deployment ID before the operator installs anything.
3. **Release operator, prepare the installed bakery.** Use the bundle from that analysis. Install it into a separate copy of the bakery, merge its headers and list Harbor’s exact origin in `public/bridge/partners.json`. Preserve the original copy for retakes. After the approved deployment, verify the bakery alias, manifest and `/assistant/`. At least one hour after the last successful read, request a fresh read as the verified owner. Record its timestamp and score, publish the report and badge with approval, and check that the badge links to that report. [Installation and verification, steps 8–11](demo-runbook.md#production-preparation)
4. **After cue, record shots 3–7.** The operator hands over the after deployment ID, the verified assistant, report and badge URLs, and the actual before/after scores. First complete the authorized live checks with fictional details: one direct request produces one bakery receipt, Harbor asks permission before its read, and a second request opens the bakery’s own confirmation window and returns an acknowledgment to Harbor. Once those work, capture the same journey on Juan’s go.
5. **Editor, deliver for review.** Keep the clean opening and installed clips labelled with their respective deployment IDs. Deliver one 3840 × 2160 master with Juan’s English explanation, the final product URL and a runtime of 1:57. Review from frame zero with Juan. The release owner obtains separate approval for the public YouTube upload and Devpost submission. The submission deadline is 11 January 2027 at 17:00 Madrid time. [Challenge rules](https://cognizant-agenticweb.devpost.com/rules)

## Run the rehearsal

Juan accepted the bakery page, booking dialog, Harbor chat and shot list on 9 December. The following commands use the production release tag on a crew machine. Install Node.js 24, pnpm 12.15.0, Git and Python 3 first. Start in a directory with room for a fresh checkout. [Acceptance record](../plans/2026-12-08-agent-acts-demo-notes.md#owner-acceptance-2026-12-09)

```sh
git clone https://github.com/juan294/retrofit.git retrofit-demo
cd retrofit-demo
git switch --detach v0.6.0
git rev-parse --short=7 HEAD   # expected: 792d46a
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm demo:rehearse --headed
```

On a prepared checkout of the release, only the last command is needed. Use one operator and one rehearsal at a time. Leave the Chromium window open and let Playwright drive it. The command builds Retrofit, starts local fixtures on ports 3010–3013, runs the sequence with a scripted model and closes its services. It needs no personal AI key. A successful run ends with `1 passed`. [Local resource contract](../development/resource-lifecycle.md)

The headless rehearsal passed on the reviewed application commit `5ab16d1`, and the v0.6.0 release gate passed all 220 Chromium tests. The headed runs on 9 December closed early. If that happens, save the terminal error and copy `.local/demo-rehearsal/results/` before running again. Use `pnpm demo:rehearse` for the headless run and inspect the numbered screenshots in that same directory. Frames 03, 07, 08 and 09 show the preview dialog, installed dialog, Harbor consent and bakery window. This command is a fast walkthrough for practice. Use the approved live sites for the submission footage.

## Record the seven shots

Choose one future opening date and use it in every take. Type dates as YYYY-MM-DD. For the booking dialog use Rosa Demo and rosa-demo@example.test. Leave the optional phone field blank. Put contact details only in the bakery dialog. Use the same date in both assistant prompts. For example, on a December 2026 shoot, Sunday 20 December is `2026-12-20`. Pick another open date if the shoot takes place later.

| Cut | Operator action | What the viewer needs to see |
| --- | --- | --- |
| 0:00–0:13 | Start on the bakery homepage, open **Book a table**, then paste the bakery URL into Retrofit. Cut from the inspection to the baseline score. | Establish the original form and the owner’s problem. Someone browsing a different site has no way to ask this bakery for a table through its agent yet. |
| 0:13–0:34 | In the private preview, type “Request a table for two inside on [date] at 12:30.” Show the values and confirm the dry run. | Hold on **Preview only: nothing will be sent**. The owner can try the interaction before changing the site. |
| 0:34–0:49 | Show the verified owner state and ZIP download. Show the bundle’s `site/` files going into the existing bakery web root. Open `/assistant/` on the bakery. | Keep `agent-manifest.json` and the network JSON legible for a beat. Juan explains that the files describe the agent and its capabilities, and the runtime runs it in the visitor’s browser. |
| 0:49–1:01 | Show the fresh score, the passing manifest, network and CORS checks, and the badge that links to the report. | Use the actual before and after results. The local HTTP rehearsal went from **36 to 67**. Read the production HTTPS values from the verified reports. |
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
