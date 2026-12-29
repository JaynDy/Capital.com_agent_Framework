// Build results/results.csv (one row per bug) from results/coverage.csv.
//
//   node scripts/report.js                 # bugs that are not in results.csv yet
//   node scripts/report.js --team 1 --id "Web 637" --again   # rebuild rows that exist
//
// Status rules (section 6):
//   UNCLEAR   - the spec is unclear (test.fixme)
//   NOT FIXED - reproduced in at least one combination
//   BLOCKED   - the main run (any main language) could not be finished (BLOCKED or N/A)
// Several main languages (SCB "ZH" = ZH-HANS + ZH-HANT) are all main combinations;
// the bug is reproduced if any of them reproduces.
//   FIXED     - not reproduced anywhere AND every language of every reported
//               license was really checked (no BLOCKED, nothing missing)
// If a bug looks FIXED but the matrix is not complete, no row is written.

import { parseArgs } from '../src/cli.js';
import { ALL_LICENSES, bugKey, getRetestBugs } from '../src/bugs.js';
import { languagesOf, loadSites } from '../src/matrix.js';
import { RESULT, STATUS, doneBugKeys, readCoverage, upsertResults } from '../src/results.js';

const options = parseArgs(process.argv.slice(2), { lists: ['team', 'id', 'num'], flags: ['again'] });
const bugs = getRetestBugs({ teams: options.team, ids: options.id, nums: options.num });
const done = doneBugKeys();
const sites = loadSites();
const coverage = readCoverage();

// Last row per combination wins (a new run replaces an old one).
function combinationsOf(bug) {
  const rows = coverage.filter((r) => bugKey(r.Team, r['№'], r.ID) === bug.key);
  const byCombo = new Map();
  for (const row of rows) byCombo.set(`${row.License}|${row.Language}`, row);
  return { all: rows, latest: [...byCombo.values()] };
}

// "FCA (EN), CMA (EN, AR)"
function groupText(rows) {
  const byLicense = new Map();
  for (const row of rows) {
    if (!byLicense.has(row.License)) byLicense.set(row.License, []);
    byLicense.get(row.License).push(row.Language);
  }
  return ALL_LICENSES.filter((l) => byLicense.has(l))
    .map((l) => `${l} (${byLicense.get(l).join(', ')})`)
    .join(', ');
}

function coverageText(latest) {
  const parts = [];
  const add = (label, result, withNote = false) => {
    const rows = latest.filter((r) => r.Result === result);
    if (!rows.length) return;
    let text = `${label}: ${groupText(rows)}`;
    if (withNote) {
      const notes = [...new Set(rows.map((r) => r.Note).filter(Boolean))];
      if (notes.length) text += ` (${notes.join('; ')})`;
    }
    parts.push(text + '.');
  };
  add('Reproduces', RESULT.REPRODUCED);
  add('Not reproduced', RESULT.NOT_REPRODUCED);
  add('N/A', RESULT.NA, true);
  add('Blocked', RESULT.BLOCKED, true);
  return parts.join(' ');
}

// Languages of reported licenses that have no checked result yet.
function missingCombinations(bug, latest) {
  const missing = [];
  for (const license of bug.licenses) {
    let languages;
    try {
      languages = Object.keys(languagesOf(license, sites));
    } catch {
      missing.push(`${license} (no languages in config/sites.json)`);
      continue;
    }
    for (const language of languages) {
      const row = latest.find((r) => r.License === license && r.Language === language);
      if (!row || row.Result === RESULT.BLOCKED) missing.push(`${license} ${language}`);
    }
  }
  return missing;
}

// Differences between the report and the real picture.
function clarificationText(bug, latest, mainRows) {
  const parts = [];
  for (const row of mainRows) if (row.Clarification) parts.push(row.Clarification);
  parts.push(...bug.licenseNotes);

  const reproduced = new Set(latest.filter((r) => r.Result === RESULT.REPRODUCED).map((r) => r.License));
  const checked = new Set(latest.filter((r) => r.Result !== RESULT.BLOCKED).map((r) => r.License));
  const naOnly = (l) => latest.filter((r) => r.License === l).every((r) => r.Result === RESULT.NA);

  const extra = ALL_LICENSES.filter((l) => reproduced.has(l) && !bug.licenses.includes(l));
  if (extra.length) parts.push(`License: also ${extra.join(', ')}`);

  if (reproduced.size) {
    const notThere = bug.licenses.filter((l) => checked.has(l) && !reproduced.has(l) && !naOnly(l));
    if (notThere.length) parts.push(`License: not reproduced on ${notThere.join(', ')}`);
  }
  const na = bug.licenses.filter((l) => checked.has(l) && naOnly(l));
  if (na.length) parts.push(`License: N/A on ${na.join(', ')}`);

  // Several main languages (SCB "ZH" = ZH-HANS and ZH-HANT): say on which ones it reproduced.
  if (mainRows.length > 1) {
    const on = (result) => mainRows.filter((r) => r.Result === result).map((r) => r.Language);
    const text = [
      on(RESULT.REPRODUCED).length && `reproduces on ${on(RESULT.REPRODUCED).join(', ')}`,
      on(RESULT.NOT_REPRODUCED).length && `not reproduced on ${on(RESULT.NOT_REPRODUCED).join(', ')}`,
      on(RESULT.NA).length && `N/A on ${on(RESULT.NA).join(', ')}`,
      on(RESULT.BLOCKED).length && `blocked on ${on(RESULT.BLOCKED).join(', ')}`,
    ].filter(Boolean);
    parts.push(`${mainRows[0].License} ${mainRows.map((r) => r.Language).join(' / ')}: ${text.join(', ')}`);
  }

  // Languages: reproduced in other languages than the main ones.
  if (mainRows.length) {
    const mainLangs = new Set(mainRows.map((r) => r.Language));
    const otherLanguages = [
      ...new Set(latest.filter((r) => r.Result === RESULT.REPRODUCED && !mainLangs.has(r.Language)).map((r) => r.Language)),
    ];
    if (otherLanguages.length) parts.push(`Language: also ${otherLanguages.join(', ')}`);
  }

  if (bug.platform === 'mobile') {
    parts.push('Mobile: checked in Chrome emulation (landscape, 767 px), not on a real device');
  }
  return [...new Set(parts.filter(Boolean))].join('; ');
}

function observedText(mainRows) {
  if (!mainRows.length) return 'Main run was not done';
  return mainRows.map(oneObserved).join(' | ');
}

function oneObserved(mainRow) {
  const where = `${mainRow.License} ${mainRow.Language}${mainRow.Locale ? ` (${mainRow.Locale})` : ''}`;
  const url = mainRow['Final URL'] ? `, ${mainRow['Final URL']}` : '';
  const http = mainRow['HTTP status'] ? `, HTTP ${mainRow['HTTP status']}` : '';
  const note = mainRow.Note ? `: ${mainRow.Note}` : '';
  return `${mainRow.Result} on ${where}${url}${http}${note}`;
}

const newRows = [];
const warnings = [];

for (const bug of bugs) {
  if (done.has(bug.key) && !options.again) continue;
  const { all, latest } = combinationsOf(bug);
  if (!all.length) continue; // not run yet

  // Main combinations (one per main language), last row of each wins.
  const mainRows = latest.filter((r) => r.Main === 'yes');
  // The row for Stopped at step / Screenshot / Environment: a reproduced main row first.
  const mainRow = mainRows.find((r) => r.Result === RESULT.REPRODUCED) ?? mainRows[0];
  let status;
  if (mainRows.some((r) => r.Result === RESULT.UNCLEAR)) status = STATUS.UNCLEAR;
  else if (latest.some((r) => r.Result === RESULT.REPRODUCED)) status = STATUS.NOT_FIXED;
  // Main run not finished: BLOCKED, or N/A (a step of the report cannot be done
  // because the page / block does not exist) -> "Not available" in the sheet.
  else if (!mainRows.length || mainRows.some((r) => r.Result === RESULT.BLOCKED || r.Result === RESULT.NA)) {
    status = STATUS.BLOCKED;
  }
  else {
    const missing = missingCombinations(bug, latest);
    const allNa = latest.every((r) => r.Result === RESULT.NA);
    if (missing.length) {
      warnings.push(`Team ${bug.team} № ${bug.num} ${bug.id}: looks FIXED, but not checked: ${missing.join(', ')}. No row written.`);
      continue;
    }
    if (allNa) {
      warnings.push(`Team ${bug.team} № ${bug.num} ${bug.id}: all combinations are N/A. Check the screenshots. No row written.`);
      continue;
    }
    status = STATUS.FIXED;
  }

  const dates = all.map((r) => r.Date).filter(Boolean).sort();
  newRows.push({
    Team: bug.team,
    '№': bug.num,
    ID: bug.id,
    Status: status,
    Observed: observedText(mainRows),
    Coverage: status === STATUS.UNCLEAR ? '' : coverageText(latest),
    Clarification: clarificationText(bug, latest, mainRows),
    'Stopped at step': mainRow?.['Stopped at step'] ?? '',
    Environment: mainRow?.Environment || latest.find((r) => r.Environment)?.Environment || '',
    Screenshot: mainRow?.Screenshot ?? '',
    Date: dates.at(-1) ?? '',
  });
}

if (newRows.length) upsertResults(newRows);

const count = (s) => newRows.filter((r) => r.Status === s).length;
console.log(`Rows written: ${newRows.length}`);
for (const s of Object.values(STATUS)) console.log(`  ${s}: ${count(s)} ${newRows.filter((r) => r.Status === s).map((r) => `${r.ID}(№${r['№']})`).join(', ')}`);
if (warnings.length) {
  console.log('\nCheck these bugs:');
  for (const w of warnings) console.log(`  ${w}`);
}
