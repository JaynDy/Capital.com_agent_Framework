// The harness for one bug spec. It creates one test per license x language
// combination, runs the steps, decides the result and writes coverage.csv.
//
// Usage in a spec:
//   defineRetest({ team: '1', num: '28', id: 'Web 637', main: { license: 'SCB', language: 'EN' } },
//     async ({ page, combo, step, check, notAvailable, record }) => { ... });
//
// Result of a combination:
//   error inside check()            -> REPRODUCED (the Expected Result is not seen)
//   notAvailable('reason')          -> N/A
//   any other error before check()  -> BLOCKED
//   no error                        -> NOT REPRODUCED
//
// Environment variables:
//   RETEST_LEVEL = main | 1 | 2   (default: main)
//   RETEST_AGAIN = 1              (also run bugs that are already in results/results.csv)
//   RETEST_LOCALE = zh-hans       (only this locale, instead of the level's combinations)

import fs from 'node:fs';
import { test } from '@playwright/test';
import { findBug } from './bugs.js';
import { buildMatrix, ConfigError, localeMatrix, mainLanguages } from './matrix.js';
import { RESULT, appendCoverage, environmentText, isBugDone, screenshotPath } from './results.js';
import { SiteNotReadyError, popupNotes } from './site.js';

class NotAvailableError extends Error {}
class CheckFailedError extends Error {}

const LEVEL = process.env.RETEST_LEVEL || 'main';
const AGAIN = process.env.RETEST_AGAIN === '1';
const LOCALE = process.env.RETEST_LOCALE || '';

// Errors of the framework itself: no result is written, the test just fails.
function isFrameworkError(error) {
  return error instanceof SiteNotReadyError || error instanceof ConfigError;
}

// Load the bug from the CSV, so the spec and the sheet stay in sync.
function loadBug(meta) {
  const bug = findBug(meta.team, meta.num, meta.id);
  if (!bug) throw new Error(`Bug Team ${meta.team} № ${meta.num} ${meta.id} is not in the bug files.`);
  if (bug.status.toLowerCase() !== 'retest') {
    throw new Error(`Bug ${meta.id} № ${meta.num} has status "${bug.status}", not "Retest".`);
  }
  return bug;
}

function title(meta, combo) {
  return `${meta.id} №${meta.num} | ${combo.license} ${combo.language} | level ${combo.level}`;
}

// meta: { team, num, id, main: { license, language } or { license, languages: [] },
//         clarifications?: [], unclear?: 'reason', draft?: 'reason' }
// Every main language is its own main combination (e.g. SCB ZH -> ZH-HANS and ZH-HANT).
export function defineRetest(meta, run) {
  const bug = loadBug(meta);

  test.describe(`Team ${meta.team} | ${meta.id} №${meta.num}`, () => {
    // Spec is not written yet: no run, no result.
    if (meta.draft) {
      test.fixme(`${meta.id} №${meta.num} (draft)`, () => {});
      return;
    }

    test.skip(isBugDone(meta.team, meta.num, meta.id) && !AGAIN, 'Already in results/results.csv (use RETEST_AGAIN=1)');

    // Steps are incomplete or contradict: write UNCLEAR once (main level only).
    if (meta.unclear) {
      if (LEVEL !== 'main') return;
      test(`${meta.id} №${meta.num} | UNCLEAR`, async () => {
        appendCoverage({
          Team: meta.team, '№': meta.num, ID: meta.id,
          License: meta.main?.license ?? '', Language: meta.main ? mainLanguages(meta.main).join(', ') : '',
          Result: RESULT.UNCLEAR, Level: 'main', Main: 'yes',
          Note: meta.unclear, Clarification: (meta.clarifications ?? []).join('; '),
        });
        test.fixme(true, meta.unclear);
      });
      return;
    }

    let combos;
    try {
      combos = LOCALE ? localeMatrix(meta.main, LOCALE) : buildMatrix(bug, meta.main, LEVEL);
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      test(`${meta.id} №${meta.num} | config`, () => {
        throw error;
      });
      return;
    }

    for (const combo of combos) {
      test(title(meta, combo), async ({ page, browser }, testInfo) => {
        await runCombination({ meta, bug, combo, run, page, browser, testInfo });
      });
    }
  });
}

async function runCombination({ meta, bug, combo, run, page, browser, testInfo }) {
  const state = {
    page, // the page for the screenshot and the final URL (can be a new tab)
    lastStep: '',
    finalUrl: '',
    httpStatus: '',
    notes: [],
  };

  const step = async (number, text, fn) => {
    const value = await test.step(`Step ${number}: ${text}`, fn);
    state.lastStep = String(number);
    return value;
  };

  // The check from Expected Result. A failed assertion here means REPRODUCED.
  const check = async (number, text, fn) => {
    try {
      const value = await test.step(`Step ${number}: ${text}`, fn);
      state.lastStep = String(number);
      return value;
    } catch (error) {
      if (error?.matcherResult !== undefined || error instanceof CheckFailedError) {
        state.lastStep = String(number);
        const wrapped = new CheckFailedError(error.message);
        wrapped.stack = error.stack;
        throw wrapped;
      }
      throw error;
    }
  };

  const notAvailable = (reason) => {
    throw new NotAvailableError(reason);
  };

  // Save facts for coverage.csv: { finalUrl, httpStatus, note, page }
  const record = (facts) => {
    if (facts.page) state.page = facts.page;
    if (facts.finalUrl !== undefined) state.finalUrl = facts.finalUrl;
    if (facts.httpStatus !== undefined) state.httpStatus = String(facts.httpStatus);
    if (facts.note) state.notes.push(facts.note);
  };

  let result = RESULT.NOT_REPRODUCED;
  let failure = null;

  try {
    if (!combo.available) {
      notAvailable(`language ${combo.language} is not available on ${combo.license}`);
    }
    await run({ page, context: page.context(), combo, bug, step, check, notAvailable, record });
  } catch (error) {
    if (isFrameworkError(error)) throw error;
    if (error instanceof NotAvailableError) {
      result = RESULT.NA;
      state.notes.push(error.message);
    } else if (error instanceof CheckFailedError) {
      result = RESULT.REPRODUCED;
      failure = error;
      // The spec note (record) says what was seen; the assertion text is only a fallback.
      if (!state.notes.length) state.notes.push(firstLine(error.message));
    } else {
      result = RESULT.BLOCKED;
      failure = error;
      state.notes.push(firstLine(error?.message ?? String(error)));
    }
  }

  // Full-page screenshot at the end of every combination (pass or fail).
  const shot = screenshotPath(meta.id, meta.num, combo.license, combo.language);
  try {
    await state.page.screenshot({ path: shot, fullPage: true, type: 'jpeg', quality: 60 });
  } catch {
    state.notes.push('screenshot failed');
  }

  state.notes.push(...popupNotes(page));

  let finalUrl = state.finalUrl;
  try {
    finalUrl ||= state.page.url();
  } catch {
    // page is closed
  }

  appendCoverage({
    Team: meta.team,
    '№': meta.num,
    ID: meta.id,
    License: combo.license,
    Language: combo.language,
    Locale: combo.locale,
    Result: result,
    'Final URL': finalUrl,
    'HTTP status': state.httpStatus,
    'Stopped at step': state.lastStep,
    Screenshot: shot,
    Level: combo.level,
    Main: combo.isMain ? 'yes' : 'no',
    Note: state.notes.join('; '),
    Clarification: combo.isMain ? (meta.clarifications ?? []).join('; ') : '',
    Environment: environmentText(browser.browserType().name(), browser.version(), testInfo.project.use.channel),
  });

  // Screenshot and notes in the HTML / Allure report.
  if (fs.existsSync(shot)) await testInfo.attach('screenshot', { path: shot, contentType: 'image/jpeg' });
  await testInfo.attach('retest result', {
    body: [`Result: ${result}`, `Locale: ${combo.locale}`, `Final URL: ${finalUrl ?? ''}`, `HTTP status: ${state.httpStatus ?? ''}`, `Note: ${state.notes.join('; ')}`].join('\n'),
    contentType: 'text/plain',
  });

  testInfo.annotations.push({ type: 'retest-result', description: result });
  if (result === RESULT.NA) testInfo.annotations.push({ type: 'N/A', description: state.notes.join('; ') });
  if (failure) throw failure; // REPRODUCED and BLOCKED are shown as failed tests
}

function firstLine(text) {
  return String(text ?? '')
    .replace(/\u001b\[[0-9;]*m/g, '') // remove terminal colors
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
}
