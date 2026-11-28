# Notes: score/v2

Plan: `docs/plans/2026-11-28-score-v2.md`.

## State

- 2026-11-28: plan written at base `4e28068` (`develop`, local, one commit ahead of `origin/develop`). Owner decisions D1 to D4 taken by Juan the same day. Not accepted yet; no phase started.

## Evidence kept from the audit

- Live probe files and the parse script: `/private/tmp/claude-501/-Users-juan-code-retrofit/be23caf0-e49f-4c59-ad62-663d77232603/scratchpad/audit/` (scratch, may be cleared; the findings are restated in the plan's gap table).
- Probe results against `src/lib/score/checks.ts` at `4e28068` (throwaway test, deleted): a declared sitemap answering 404 passed `disc.sitemap`; a nested `worksFor` Organization with `url` passed `data.business`; a Person with `url` and `address` failed it; `lang="!!"` passed; "Email me" to `mailto:`, "Contacto", "Hire me" and "Get in touch" failed `act.task-links`; with no page read, 7 checks were checked and `data.business` was not checked.

## Next

Juan's acceptance of the plan. Then `/rpi-implement` Phase 1 in a worktree; units 1A and 1B are batch-eligible with one integration owner.
