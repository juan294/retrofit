# Field Inspection interface

Juan chose Field Inspection on 26 November 2026 and asked for a color from the challenge sponsor in place of orange. This decision supersedes the interim neutral key panel style. The plan records the source of the color values, contrast measurements, canvas and implementation constraints. [Design plan](../plans/2026-11-26-field-inspection-ui.md) · [Previous key panel decision](2026-11-15-open-source-and-key-panel-style.md)

| Decision | Outcome and evidence |
| --- | --- |
| D0 | Use Field Inspection across Retrofit. The canvas and the plan are the design references. |
| D1 | Use Cognizant teal `#26EFE9` for the accent and indigo `#2E308E` for link hover. Ink text has a contrast ratio of 13.43:1 on teal. The plan records the sponsor stylesheet read on 26 November. |
| D2 | Use one light theme. The browser tests verify the same page colors under both system color schemes. See `e2e/field-inspection.spec.ts:70`. |
| D3 | Serve Archivo and IBM Plex Mono locally through Next font loading. This meets the first-party font policy. See `src/app/fonts.ts:1` and the license in `NOTICE`. |
| D4 | Keep colors in the shared tokens and use the form, panel and notice components. The test rejects legacy color and radius aliases. See `tests/site/design-tokens.test.ts:114`. |
| D5 | Theme the vendored runtime from the host stylesheet. Its primary controls use ink because the runtime puts white text on them. See `src/app/globals.css:366`. |
| D6 | Preserve headings, hooks, names, routes and live regions. The homepage uses the new design headline as planned. The browser gate exercises the existing sign-in, claim, install, billing and publishing paths. |
| D7 | Open failed check rows by default. Passed rows reveal their evidence on request, including by keyboard. See `src/components/analysis/ScoreReport.tsx:58`. |
| D8 | Keep points in the form `(N points)`. Reports take scores and group weights from the stored checks. See `src/components/analysis/ScoreReport.tsx:64`. |
| D9 | Keep the release-required test files and titles so the analyzer can identify their results. See `tools/release/required-tests.json:1`. |

The implementation notes record review findings, the released scan and key-panel behavior that the redesign carries forward, and where to find the final screenshots. [Implementation notes](../plans/2026-11-26-field-inspection-ui-notes.md)
