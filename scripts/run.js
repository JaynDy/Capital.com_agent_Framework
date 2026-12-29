// Runner: retest all bugs, one team, or some bug IDs.
//
//   node scripts/run.js --list                       # show the bugs, specs and done state
//   node scripts/run.js                              # all Retest bugs that are not done
//   node scripts/run.js --team 1                     # one team
//   node scripts/run.js --id "Web 637"               # one ID (all teams where it is)
//   node scripts/run.js --team 1 --id "Loc 664" --num 31
//   node scripts/run.js --team 2 --level main        # only the main combination
//   node scripts/run.js --id "Web 637" --again       # retest a bug that is already done
//   node scripts/run.js --team 1 --locale zh-hans     # only one locale (no levels)
//   node scripts/run.js --team 1 -- --headed         # extra options for Playwright
//
// Levels: main, 1, 2, all (default all = main, then 1, then 2).
// Level 2 needs the results of level 1, so the levels run one after another.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from '../src/cli.js';
import { getRetestBugs, specPath } from '../src/bugs.js';
import { doneBugKeys } from '../src/results.js';
import { buildMatrix, loadSites } from '../src/matrix.js';
import { FRAMEWORK_DIR } from '../src/paths.js';

const options = parseArgs(process.argv.slice(2), {
  lists: ['team', 'id', 'num'],
  flags: ['list', 'again'],
  values: ['level', 'locale'],
});
const level = options.level ?? 'all';
if (!['main', '1', '2', 'all'].includes(level)) {
  console.error(`Unknown level "${level}". Use main, 1, 2 or all.`);
  process.exit(1);
}

const bugs = getRetestBugs({ teams: options.team, ids: options.id, nums: options.num });
const done = doneBugKeys();

function specState(bug) {
  const file = specPath(bug);
  if (!fs.existsSync(file)) return 'no spec';
  const text = fs.readFileSync(file, 'utf8');
  if (/\bdraft\s*:/.test(text)) return 'draft';
  if (/\bunclear\s*:/.test(text)) return 'unclear';
  return 'ready';
}

if (options.list) {
  const sites = loadSites();
  console.log(`Licenses and languages (config/sites.json, checked ${sites.checkedOn ?? 'never'}):`);
  for (const [license, entry] of Object.entries(sites.licenses)) {
    const langs = Object.entries(entry.languages ?? {}).map(([lang, i]) => `${lang}=/${i.locale}`);
    console.log(`  ${license} (${langs.length}): ${langs.join(' ') || 'NONE'}`);
  }
  console.log(`\nRetest bugs: ${bugs.length}\n`);
  console.log(['Team', '№', 'ID', 'Spec', 'Done', 'Reported licenses', 'Main hint', 'Combinations main / L1 / L2*'].join(' | '));
  for (const bug of bugs) {
    const hint = [bug.hints.license, bug.hints.languages.join(' + ')].filter(Boolean).join(' ') || '?';
    console.log(
      [
        bug.team,
        bug.num,
        bug.id,
        specState(bug),
        done.has(bug.key) ? 'yes' : 'no',
        bug.licenses.join(', ') + (bug.licenseNotes.length ? ` (${bug.licenseNotes.join('; ')})` : ''),
        hint,
        matrixSize(bug, sites),
      ].join(' | '),
    );
  }
  console.log('\n* L2 = all languages of the reported licenses + the main license. Licenses where level 1');
  console.log('  reproduces are added at run time. The main hint is only a hint: each spec sets its main run.');
  process.exit(0);
}

// Number of combinations for level 1 and level 2 (from the main hint).
function matrixSize(bug, sites) {
  if (!bug.hints.license) return '? (no main license hint)';
  const languages = bug.hints.languages.length ? bug.hints.languages : ['EN'];
  const main = { license: bug.hints.license, languages };
  try {
    const mains = buildMatrix(bug, main, 'main', sites);
    const one = buildMatrix(bug, main, '1', sites).length;
    const two = buildMatrix(bug, main, '2', sites).length;
    const missing = mains.filter((c) => !c.available).map((c) => c.language);
    const note = missing.length ? ` (main ${missing.join(', ')} not on ${main.license})` : '';
    return `${mains.length} / ${one} / ${two}${note}`;
  } catch (error) {
    return `error: ${error.message}`;
  }
}

// Choose the specs to run.
const selected = bugs.filter((b) => options.again || !done.has(b.key));
const missing = selected.filter((b) => specState(b) === 'no spec');
const files = selected.filter((b) => specState(b) !== 'no spec').map((b) => path.relative(FRAMEWORK_DIR, specPath(b)));

if (missing.length) {
  console.log(`No spec yet for ${missing.length} bug(s):`);
  for (const b of missing) console.log(`  Team ${b.team} № ${b.num} ${b.id}  (create: node scripts/new-spec.js --team ${b.team} --num ${b.num} --id "${b.id}")`);
}
if (!files.length) {
  console.log('Nothing to run.');
  process.exit(0);
}

// --locale: one pass with only that locale, the level does not matter.
const levels = options.locale ? ['locale'] : level === 'all' ? ['main', '1', '2'] : [level];
let exitCode = 0;
for (const current of levels) {
  console.log(`\n=== ${options.locale ? `Locale ${options.locale}` : `Level ${current}`}: ${files.length} spec file(s) ===`);
  const result = spawnSync('npx', ['playwright', 'test', ...files, ...options.rest], {
    cwd: FRAMEWORK_DIR,
    stdio: 'inherit',
    env: { ...process.env, RETEST_LEVEL: current, RETEST_LOCALE: options.locale ?? '', RETEST_AGAIN: options.again ? '1' : '' },
  });
  // A failed test is normal here (REPRODUCED or BLOCKED), so go on with the next level.
  if (result.status !== 0) exitCode = result.status ?? 1;
}
console.log('\nNext: node scripts/report.js');
process.exit(exitCode);
