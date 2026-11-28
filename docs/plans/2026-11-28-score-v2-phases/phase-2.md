# Phase 2: the score/v2 rules

Plan: `docs/plans/2026-11-28-score-v2.md` (gaps G2, G3, G4, G5, G6, G8; decisions D1, D2, D4). Entry: Phase 1 accepted.

One owner: every file here depends on the new rule text. Files: `src/lib/score/checks.ts`, `src/lib/score/score.ts`, `src/lib/score/fixes.ts`, a new `src/lib/score/task-words.ts`, `tests/score/checks.test.ts`, `tests/score/score.test.ts`, `tests/score/fixes.test.ts`, `tests/score/task-words.test.ts`, `tests/fixtures/expected-scores.json`, `tests/fixtures/sites/index.ts`, `tests/helpers/fixture-snapshots.ts`.

## Changes

- `SCORE_VERSION = "score/v2"` (`score.ts:12`). Rule texts in `CHECK_DEFINITIONS` (`checks.ts:13-30`) take the plan's score/v2 table word for word. Ids, groups and weights do not change.

### The site's own entity (D1)

```
@ ownerEntities(snapshot) -> { node, kind: "organization" | "person" }[]
ctx: page.jsonLd of every read page
do:
  1. collect top-level nodes per page (array items, @graph members)
  2. add publisher, author and mainEntity of WebSite and WebPage-family nodes
  3. resolve {"@id": x} values to the same page's top-level node with that @id
  4. keep nodes typed Organization/LocalBusiness subtypes (kind organization) or Person (kind person)
risk: never descend into other properties (worksFor, brand, sponsor, memberOf stay out)
```

- `checkBusiness`: pass when an owner entity has a filled `name` and a filled `address` or `url`; evidence names the type and the fields (`"Person with name, address and url."`). Fail texts: "The site's own entity has no name and no address or URL." / "No Organization, LocalBusiness or Person runs the site on N pages."; not checked without pages (as today).
- `checkOffers`: found types pass as today; else `not-checked` with "A person runs the site, so offers were not checked." when owner entities include a person and no organization; else fail as today.
- `checkHours`: unchanged (D1 leaves it as v1).

### Task links (D2, G5)

- `src/lib/score/task-words.ts` exports one frozen set of words per language (en, es, fr, de, pt, it) and `taskWords(text) -> string[]`: NFD-normalize, drop combining marks, lower-case, split on anything that is not a letter. English adds "get in touch", "hire", "quote", "appointment", "schedule", "checkout", "shop" as words or two-word phrases (phrases match on adjacent words).
- `checkTaskLinks`: a link whose href starts with `mailto:` or `tel:` is a contact link (shown as "a contact address" or "a phone number"); other links match the words of their text and decoded path.

### Smaller rules

- `checkSitemap` (G4): pass only when `probes.sitemap` answered 2xx with XML (by type or by the first bytes); evidence names the probed URL and says whether robots.txt declared it. Not checked when the probe was not read. The robots line alone no longer passes.
- `checkLang` (G6): a value that is not a well-formed tag fails with "lang is present but is not a well-formed language tag."
- `checkServerText`: uses `THIN_MAIN_CHARS` from `src/lib/fetch/extract.ts` as its minimum; text unchanged otherwise.

### Coverage (D4, G8)

```
@ scoreChecks(checks, { homeRead }) -> score fields          (score.ts:41)
do:
  1. count checked and passed as today
  2. if !homeRead -> score null, summary "Retrofit could not read the home page, so there is no score."
  3. if checked < MIN_CHECKED -> score null with today's summary
  4. else floor(passed weight x 100 / checked weight), summary names score/v2
```

- `scoreSnapshot` passes `homeRead: snapshot.pages.some(p => p.url === snapshot.finalUrl)` (the same test as `homePage`, `checks.ts:107-109`).

### Fixes texts

- `src/lib/score/fixes.ts`: the texts for `data.business`, `data.offers`, `disc.sitemap`, `read.lang`, `act.task-links` and `read.server-text` match the v2 rules (for example "Describe who runs the site with JSON-LD: an Organization or a Person with a name and a URL."). `tests/score/fixes.test.ts` keeps "every check has a fix".

### Golden file and a new fixture

- Add a fixture site `personal` to `tests/fixtures/sites/index.ts` (synthetic, no real person): a top-level `Person` with name, `url` and `address`, an employer nested as `worksFor` with name and `url`, a `<main>` of headings under 200 characters with more than 600 characters of body text outside it, a `mailto:` link "Escríbeme", a Spanish "Contacto" page link, robots.txt declaring `/maps/site.xml` served as XML, and no `/sitemap.xml`.
- Rewrite `tests/fixtures/expected-scores.json` by hand for score/v2: for each site and check, derive the result from the v2 rule and the fixture markup, and write the reason for every changed result in the `note`. Never copy output. `blocked` stays out.

## Tests (write first; each must fail on the Phase 1 commit)

- `ownerEntities`: a nested `worksFor` Organization with `url` does not pass `data.business` (the audit probe B2); a top-level Person with `url` passes; `WebSite.publisher` by `@id` reference passes; a `ProfilePage.mainEntity` Person passes.
- `data.offers`: not checked for a Person-run site without offers; passes for a Person-run site with a `Service`; fails for an Organization-run site without offers.
- `act.task-links`: one positive case per language with an accented word (for example "Réserver", "Kontakt", "Contacto", "Comprar", "Prenota", "Encomendar"), `mailto:` and `tel:` pass, "Email me" to an `https:` address alone fails.
- `disc.sitemap`: a declared sitemap answering 404 fails (the audit probe A); a declared XML sitemap passes; a probe not read is not checked.
- `read.lang`: "!!" fails; "en-GB" passes.
- Coverage: `scoreSnapshot` of a snapshot with no home page gives `score: null` and the new summary, even with 7 probe checks checked.
- `tests/score/score.test.ts`: the five old sites and `personal` match the new golden file; the summary test names score/v2.
- `tests/site/own-site.test.ts`: Retrofit's own home page still passes `data.jsonld`, `data.business` and `data.offers`.

## Automated success criteria

- `pnpm typecheck && pnpm lint && pnpm test && pnpm test:coverage` pass (statements 80%, branches 70% for `src/lib/**`).

## Manual success criteria

None in this phase; Phase 3 runs the live check.

## Exit

Golden file reviewed by an independent reviewer against the v2 table (not against output). Notes record every golden-file change and its reason. Stop for acceptance.
