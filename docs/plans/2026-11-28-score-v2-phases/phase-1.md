# Phase 1: snapshot inputs

Plan: `docs/plans/2026-11-28-score-v2.md` (gaps G1, G4 and G7). The snapshot shape stays `snapshot/v1`. This phase does not ship alone (see the plan's Phases).

## Changes

### Unit 1A `[batch-eligible]`: thin-`<main>` fallback and joined link texts

Files: `src/lib/fetch/extract.ts`, `tests/fetch/extract.test.ts`.

```
@ extractText($) -> { text, textTruncated }        (extract.ts:507-518)
ctx: cheerio document of one fetched page
pre: NON_CONTENT and NON_CONTENT_OR_CHROME as today
do:
  1. compute mainText from <main>, else <article> (skip NON_CONTENT)
  2. compute bodyText from <body> (skip NON_CONTENT_OR_CHROME) when mainText < THIN_MAIN_CHARS
  3. pick bodyText when it is longer, else mainText
  4. clip to MAX_TEXT_CHARS and set textTruncated
br: no main and no article -> bodyText (today's rule)
risk: THIN_MAIN_CHARS must equal the check's 200; export one constant and test the equality
```

- `THIN_MAIN_CHARS = 200`, exported from `src/lib/fetch/extract.ts`; `src/lib/score/checks.ts:45` (`MIN_MAIN_TEXT`) uses it in Phase 2.
- `extractLinks` (`extract.ts:172-196`): when an address was already seen, append the new link's text to the kept link's text (one space between, the 2,048-character cap holds) instead of dropping it. The order of links and `sameHost` do not change.

Tests (write first, each must fail on `4e28068`):

- A page whose `<main>` holds a 40-character heading and whose body holds 600 characters of text in plain `div`s outside `nav`, `header`, `footer` and `aside` gives `text` of at least 600 characters that contains none of the navigation text.
- A page whose `<main>` holds 300 characters keeps today's result (only the main text).
- Two `<a href="/contact">` with texts "Hi" and "Contact" give one link whose text contains both words.

### Unit 1B `[batch-eligible]`: the declared sitemap probe

Files: `src/lib/fetch/crawl.ts`, `tests/fetch/crawl.test.ts`.

```
@ probes in crawlSite(...)                          (crawl.ts:163-168)
ctx: guardedFetch, robots-parser, probe() with its budget and delay rules
pre: the robots probe is read first, as today
do:
  1. parse the robots body; take the first Sitemap URL that is http or https
  2. probe that URL as probes.sitemap (step "probe sitemap"), else probe /sitemap.xml
br: robots unread or not 2xx -> /sitemap.xml
fail: the declared URL fails the guard or times out -> emptyProbe(url) with that URL
risk: another host goes through the same guard and pacing as the declared network (crawl.ts:170-171)
```

Tests (write first):

- robots.txt declares `{{origin}}/maps/site.xml`: the snapshot's `probes.sitemap.url` is that URL and its body is the served XML.
- robots.txt declares a URL that answers 404: `probes.sitemap.status` is 404 and its URL is the declared one.
- No declaration: `probes.sitemap.url` ends with `/sitemap.xml` (today's behaviour).
- A declared `ftp:` URL is ignored and `/sitemap.xml` is probed.

## Automated success criteria

- `pnpm typecheck && pnpm lint && pnpm vitest run --project unit tests/fetch` pass; the new tests failed before the change.
- `tests/score/score.test.ts` may now fail where v1 golden values depended on the old text or probe; record which in the notes. Phase 2 rewrites the golden file, so a failure here is expected and is not repaired in v1 terms.
- `src/lib/snapshot/types.ts` parsing of an analysis stored before this phase still succeeds (a stored snapshot from `tests/helpers/fixture-snapshots.ts` round-trips).

## Manual success criteria

None in this phase.

## Exit

Units 1A and 1B are integrated by one owner into the phase branch; the phase verification passes except the golden-file test noted above; the notes record the result. Stop for acceptance.
