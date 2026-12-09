# Retrofit recording handoff

Deliver one 4K master, 1:57 long, with Juan explaining the project in his own words over actual browser footage. Open on Larch & Loaf Bakery. A visitor on the Harbor tour site wants lunch after a tour. By the end, Harbor can ask the bakery about its hours and help the visitor request a table. The bakery still uses the booking form we saw in the first shot.

## Run the rehearsal

Juan accepted the bakery page, booking dialog, Harbor chat and shot list on 9 December. The following commands reproduce that version on a crew machine. Install Node.js 24, pnpm 12.15.0, Git and Python 3 first. Start in a directory with room for a fresh checkout. [Acceptance record](../plans/2026-12-08-agent-acts-demo-notes.md#owner-acceptance-2026-12-09)

```sh
git clone https://github.com/juan294/retrofit.git retrofit-demo
cd retrofit-demo
git switch --detach 4a55b0c2bfe26c3de4cc837c73da80eaf1d164eb
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm demo:rehearse --headed
```

On Juan’s prepared checkout at `/Users/juan/code/retrofit`, only the last command is needed. Use one operator and one rehearsal at a time. Leave the Chromium window open and let Playwright drive it. The command builds Retrofit, starts local fixtures on ports 3010–3013, runs the sequence with a scripted model and closes its services. It needs no personal AI key. A successful run ends with `1 passed`. [Local resource contract](../development/resource-lifecycle.md)

The headless rehearsal passed on the reviewed application commit `5ab16d1`. The headed runs on 9 December closed early. If that happens, save the terminal error and copy `.local/demo-rehearsal/results/` before running again. Use `pnpm demo:rehearse` for the headless run and inspect the numbered screenshots in that same directory. Frames 03, 07, 08 and 09 show the preview dialog, installed dialog, Harbor consent and bakery window. This command is a fast walkthrough for practice. Use the approved live sites for the submission footage.

## Record the seven shots

Choose one future opening date and use it in every take. Type dates as YYYY-MM-DD. For the booking dialog use Rosa Demo and rosa-demo@example.test. Leave the optional phone field blank. Put contact details only in the bakery dialog. The prompts below match the rehearsal when you substitute the chosen date.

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

- Get the release operator’s verified bakery and Harbor URLs and the before deployment ID. Capture the original bakery, baseline score and preview **before the installed version goes live**. Save the before takes with that deployment ID. After installation, the verified owner must wait at least one hour after the last successful read for a fresh score. [Production sequence and retakes](demo-runbook.md#production-preparation)
- Juan approves each production step, recording, YouTube upload and Devpost submission separately. For any take that opens or controls Juan’s desktop, announce the action and expected duration, then wait for his go for that take.
- Keep one bakery assistant tab and one Harbor tab for retakes. Reload the affected tab if its 15-minute free session expires. Keep sign-in, claim tokens, judge codes, provider badges, unrelated tabs and real personal details out of frame.
- Review the exported master from 0:00. Check that the first frame shows the bakery, the consent controls and both hostnames are legible, and the file ends before 2:00. Use Juan’s own explanation. Use only material cleared for the submission and keep third-party trademarks off screen. The release owner handles the public YouTube link and Devpost entry after approval. [Official video requirements](https://cognizant-agenticweb.devpost.com/#requirements)
