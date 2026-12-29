# Capital.com retest framework

Playwright + JavaScript framework to retest the release bugs from
`Release bugs (17.12.2026)_CCW_Jayn - <N> команда.csv` (in the folder above),
check on which licenses and languages each bug really reproduces,
and fill the result columns N–S of the bug files.

## Install

```bash
cd retest-framework
npm install
npx playwright install chromium   # does not work on macOS 13, see "Browser"
node scripts/selftest.js          # sanity check, no browser, no file changes
```

### Browser

Playwright 1.66 has no bundled Chromium for macOS 13 (Ventura).
So by default the tests use the installed **Google Chrome** (`channel: 'chrome'`).
On other systems you can use the bundled Chromium: `PW_CHANNEL=chromium`.

## Before the first real retest

License and language = **locale** (user decision 2026-12-29). Every run, the
main run too, opens `/<locale>` directly (`openLocaleHome`). There is no license,
language or country selection in the site UI.

1. `config/sites.json` has every license with its languages and locales
   (from the user, not yet checked on the site). Each language is `{ "locale": ... }`.
2. Fill the remaining `null` locators in `src/site.js` (menus, burger menu)
   after the site discovery. Until then the helpers throw `SiteNotReadyError`.
   The cookie banner locator is set ("Cookie banner" dialog, "Reject all").
3. Write the specs (see below).

## Files

| File | What it does |
|---|---|
| `src/csv-file.js` | Read / write CSV with `csv-parse` / `csv-stringify`. Keeps the exact bytes of rows that do not change (UTF-8, `\r\n`, no final newline). |
| `src/bugs.js` | Read the bug files, skip the header rows and section rows (`Mobile`), normalize licenses (`CYSEC` -> `CySEC`, `All` -> all 5, `SCA` -> `CMA`), key = Team + № + ID. |
| `src/matrix.js` | License x language combinations (levels `main`, `1`, `2`). |
| `src/site.js` | Site helpers: open a locale, cookies, menus, locale of URL. |
| `src/checks.js` | Shared checks: locale, HTTP status of links, visible blocks, new tab. |
| `src/retest.js` | `defineRetest()`: one test per combination, result, screenshot, `coverage.csv`. |
| `src/results.js` | `coverage.csv`, `results.csv`, screenshots, environment text. |
| `src/sheet.js` | Rules for columns N–S. |
| `scripts/run.js` | Runner: all / team / ID. |
| `scripts/new-spec.js` | Create a draft spec from the bug file. |
| `scripts/report.js` | `coverage.csv` -> `results.csv`. |
| `scripts/apply-to-sheet.js` | `results.csv` -> columns N–S of the bug files. |
| `scripts/selftest.js` | Sanity check without a browser. |

## Write a spec

```bash
node scripts/new-spec.js --team 1 --num 28 --id "Web 637"
```

This creates `tests/team-1/web-637-28.spec.js` with the header comment
(Team, №, ID, Title, Steps, Expected Result) and one `step()` per report step.
Steps "Navigate to capital.com", "Select ... license" and "Select ... language"
are filled already: they open `/<locale>` and check the locale. Then:

- write each other step with the helpers from `src/site.js`;
- the last step is `check(N, ...)`. Its assertion comes from **Expected Result**.
  A failed assertion inside `check()` = `REPRODUCED`;
- `notAvailable('reason')` = `N/A` (no such page / block / link here);
- any other error before `check()` = `BLOCKED`;
- if the steps cannot be done without guessing: replace `draft` with
  `unclear: 'reason'` (the bug becomes UNCLEAR);
- remove the `draft:` line when the spec is ready.

Bugs with `Mob` IDs (file name `mob-*.spec.js`) run in the `mobile-landscape`
project (Chrome emulation, 767 x 360, touch). This is emulation, not a real device.

## Run

```bash
node scripts/run.js --list                         # all Retest bugs: spec state, done or not, licenses
node scripts/run.js                                # all Retest bugs that are not done
node scripts/run.js --team 2                       # one team
node scripts/run.js --id "Web 637"                 # one ID (in every team where it is)
node scripts/run.js --team 1 --num 31 --id "Loc 664"   # one exact bug
node scripts/run.js --team 1 --level main          # only the main combination
node scripts/run.js --id "Web 637" --again         # retest a bug that is already in results.csv
node scripts/run.js --team 1 -- --headed           # options after -- go to Playwright
```

Levels: `main` (example from the steps), `1` (all 5 licenses, main language or EN),
`2` (all languages of the licenses where it reproduced + the reported licenses).
`all` (default) runs `main`, `1`, `2` one after another.

You can also run Playwright directly: `RETEST_LEVEL=1 npx playwright test tests/team-1/web-637-28.spec.js`.

## Results

- `results/coverage.csv` – one row per combination:
  `Team,№,ID,License,Language,Locale,Result,Final URL,HTTP status,Stopped at step,Screenshot,Date`
  plus `Level,Main,Note,Clarification,Environment` (used by `report.js`).
- `results/screenshots/<ID>_<№>_<license>_<lang>.png` – full page, every combination.
- `results/results.csv` – one row per bug, built by:

```bash
node scripts/report.js                     # bugs not in results.csv yet
node scripts/report.js --id "Web 637" --again   # rebuild existing rows
```

A bug is FIXED only if no combination reproduced and every language of every
reported license was checked without BLOCKED. Otherwise `report.js` writes no
row and prints a warning.

Bugs already in `results.csv` are skipped by `run.js` and `report.js`, unless `--again`.

## Fill the bug files

```bash
node scripts/apply-to-sheet.js --dry-run   # check the output first
node scripts/apply-to-sheet.js             # backup to results/backup/, then write
```

| Status | reproduce | Not available | didn't reproduce | environment | Comments (`@nick: ...`) |
|---|---|---|---|---|---|
| NOT FIXED | nick | | | | Coverage; Clarification |
| FIXED | | | nick | Environment | Observed; Coverage; Clarification |
| BLOCKED / UNCLEAR | | nick | | | Observed; Clarification |

`Date` = `DD.MM.YYYY`. The nick is in `config/settings.json`.
Columns A–M are never changed. Rows that are not retested keep their exact bytes.
Running the script twice does not add the comment twice.

## Options for checks

- `BUGS_DIR=/path` – read bug files from another folder.
- `RESULTS_DIR=/path` – write results to another folder (for a trial run).
