// Read the bug CSV files and return bugs with normalized data.
//
// File structure:
//   row 1 - group header ("Countries and licenses"), skipped
//   row 2 - column names
//   next  - bugs; a row with only the first cell filled ("Mobile") starts a new section
// A bug is identified by Team + № + ID.

import fs from 'node:fs';
import path from 'node:path';
import { readCsvFile } from './csv-file.js';
import { BUGS_DIR, TESTS_DIR } from './paths.js';

export const ALL_LICENSES = ['FCA', 'CySEC', 'SCB', 'ASIC', 'CMA'];

// Bug file name: "Release bugs (17.12.2026)_CCW_Jayn - 1 команда.csv" -> team 1
const BUG_FILE_RE = /^Release bugs .* - (\d+) команда\.csv$/u;

// Column index (A = 0) and the header text we expect there.
export const COLUMNS = {
  num: { index: 0, header: '№' },
  id: { index: 1, header: 'id' },
  status: { index: 2, header: 'status (retest/new)' },
  severity: { index: 3, header: 'severity' },
  environment: { index: 4, header: 'environment' },
  kind: { index: 5, header: 'functional / non functional' },
  title: { index: 6, header: 'title' },
  steps: { index: 7, header: 'steps' },
  expected: { index: 8, header: 'expected result' },
  actual: { index: 9, header: 'actual result' },
  link: { index: 10, header: 'link' },
  license: { index: 11, header: 'license' },
  role: { index: 12, header: 'role (unregistered, authorized, all)' },
  // Result columns N–S
  reproduce: { index: 13, header: 'telegram @nick reproduce' },
  notAvailable: { index: 14, header: 'not available' },
  didntReproduce: { index: 15, header: "telegram @nick didn't reproduce" },
  envNotReproduced: { index: 16, header: "bug didn't reproduce (environment)" },
  date: { index: 17, header: 'date' },
  comments: { index: 18, header: 'comments' },
};

export const HEADER_ROW_INDEX = 1; // row 2
export const FIRST_BUG_ROW_INDEX = 2; // row 3

// "Telegram @nick\nreproduce" -> "telegram @nick reproduce"
export function normalizeHeader(text) {
  return String(text ?? '')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Stop early if the sheet layout is not what the code expects.
export function checkHeader(row, filePath) {
  const problems = [];
  for (const [name, col] of Object.entries(COLUMNS)) {
    const found = normalizeHeader(row[col.index]);
    if (found !== col.header) problems.push(`${name}: expected "${col.header}", found "${found}"`);
  }
  if (problems.length) {
    throw new Error(`Unexpected columns in ${path.basename(filePath)}:\n  ${problems.join('\n  ')}`);
  }
}

// "Web  637 " -> "web 637"
export function normalizeId(id) {
  return String(id ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// " 31.0 " -> "31"
export function normalizeNum(num) {
  const text = String(num ?? '').trim();
  return /^\d+\.0+$/.test(text) ? text.replace(/\.0+$/, '') : text;
}

export function bugKey(team, num, id) {
  return `${String(team).trim()}|${normalizeNum(num)}|${normalizeId(id)}`;
}

// "CMA\nCYSEC, SCA" -> { licenses: ['CMA', 'CySEC'], notes: ['License SCA is now CMA'] }
export function normalizeLicenses(raw) {
  const notes = [];
  const found = new Set();
  const tokens = String(raw ?? '')
    .split(/[,;\n\r/]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const upper = token.toUpperCase();
    if (upper === 'ALL') ALL_LICENSES.forEach((l) => found.add(l));
    else if (upper === 'CYSEC') found.add('CySEC');
    else if (upper === 'SCA') {
      found.add('CMA');
      notes.push('License SCA is now CMA');
    } else if (ALL_LICENSES.includes(upper)) found.add(upper);
    else notes.push(`Unknown license value "${token}"`);
  }
  // Keep the standard order
  return { licenses: ALL_LICENSES.filter((l) => found.has(l)), notes };
}

// "Web 637" -> "web", "Loc 664" -> "loc", "Mob 44" -> "mob"
export function bugType(id) {
  return normalizeId(id).split(' ')[0];
}

// A language from the bug text -> the language keys of config/sites.json.
// User decisions (2026-12-28/29) for Chinese:
//   "ZH" (any case) on SCB             -> ZH-HANS and ZH-HANT
//   "ZH-Traditional", "Traditional Chinese", "ZH-HANT" -> ZH-HANT only
//   "ZH-Simplified", "Simplified Chinese", "ZH-HANS"   -> ZH-HANS only
export const ZH_ON_SCB = ['ZH-HANS', 'ZH-HANT'];

export function expandLanguage(license, language) {
  const key = String(language ?? '').trim().toUpperCase().replace(/[\s_]+/g, ' ');
  if (!key) return [];
  if (/^ZH[- ]?(HANT|TRADITIONAL)\b|^TRADITIONAL CHINESE$/.test(key)) return ['ZH-HANT'];
  if (/^ZH[- ]?(HANS|SIMPLIFIED)\b|^SIMPLIFIED CHINESE$/.test(key)) return ['ZH-HANS'];
  if (license === 'SCB' && key === 'ZH') return [...ZH_ON_SCB];
  return [key];
}

// Chinese variant in a step text: "ZH-Traditional", "Traditional Chinese", "zh-hant", ...
const ZH_VARIANT_RE = /\bzh[- ]?(?:hans|hant|traditional|simplified)\b|\b(?:traditional|simplified) chinese\b/i;

// A country in the license step, "(e.g. Greece)", gives a language only on CySEC,
// where every locale belongs to one country (el-gr = Greece). Other countries
// (SCB Albania, SCB Hong Kong, CMA UAE) give no clear language: the spec decides.
export const CYSEC_COUNTRY_LANGUAGE = {
  austria: 'DE-AT',
  greece: 'EL',
  france: 'FR',
  germany: 'DE',
  italy: 'IT',
  netherlands: 'NL',
  poland: 'PL',
  romania: 'RO',
  hungary: 'HU',
};

export function languageFromCountry(license, text) {
  if (license !== 'CySEC') return '';
  const words = String(text ?? '').toLowerCase().match(/[a-z]+/g) ?? [];
  const found = [...new Set(words.map((w) => CYSEC_COUNTRY_LANGUAGE[w]).filter(Boolean))];
  return found.length === 1 ? found[0] : ''; // two countries = not clear
}

// Hints for the main run, taken from the step text. Only a hint:
// every spec sets its main license and languages itself.
// reportLicenses = licenses from the License column (used if the steps name no license).
export function mainRunHints(steps, reportLicenses = []) {
  const text = String(steps ?? '');
  const licenseLine = text.split('\n').find((l) => /select\b.*\blicen[cs]e/i.test(l)) ?? '';
  const languageLine = text.split('\n').find((l) => /select\b.*\blanguage/i.test(l)) ?? '';

  // Prefer the example "(e.g. X)"; if the example has no match (e.g. a country), use the whole line.
  const pick = (line, re) => {
    const example = line.match(/\(\s*e\.?\s*g\.?[,.]?\s*([^)]*)\)/i);
    const m = (example && example[1].match(re)) || line.match(re);
    return m ? m[0] : '';
  };
  const licenseRe = /\b(FCA|CySEC|CYSEC|SCB|ASIC|CMA|SCA)\b/i;
  let license = pick(licenseLine, licenseRe);
  if (license) license = normalizeLicenses(license).licenses[0] ?? '';
  if (!license && reportLicenses.length === 1) license = reportLicenses[0];

  // A Chinese variant ("ZH-Traditional", "Simplified Chinese", "zh-hans"), then plain "zh"
  // (any case), else a 2-letter code in capitals ("EN", "HU").
  const language =
    pick(languageLine, ZH_VARIANT_RE) || pick(languageLine, /\bzh\b(?!-)/i) || pick(languageLine, /\b[A-Z]{2}\b/);
  // No language in the steps: a CySEC country in the license step, if clear.
  const languages = expandLanguage(license, language || languageFromCountry(license, licenseLine));

  return {
    license,
    language: languages[0] ?? '',
    languages,
    licenseLine: licenseLine.trim(),
    languageLine: languageLine.trim(),
  };
}

// List the bug files in BUGS_DIR: [{ team, filePath }]
export function listBugFiles(dir = BUGS_DIR) {
  return fs
    .readdirSync(dir)
    .map((name) => ({ name, match: name.normalize('NFC').match(BUG_FILE_RE) }))
    .filter((f) => f.match)
    .map((f) => ({ team: f.match[1], filePath: path.join(dir, f.name) }))
    .sort((a, b) => Number(a.team) - Number(b.team));
}

// Is this row a section separator ("Mobile")? Only the first cell is filled.
function isSeparator(row) {
  return row[0]?.trim() && row.slice(1).every((c) => !String(c).trim());
}

// Read one bug file. Returns all bug rows (Retest and New).
export function readBugFile(filePath, team) {
  const csv = readCsvFile(filePath);
  checkHeader(csv.records[HEADER_ROW_INDEX].row, filePath);

  const bugs = [];
  let section = 'Web';
  csv.records.forEach((record, recordIndex) => {
    if (recordIndex < FIRST_BUG_ROW_INDEX) return;
    const row = record.row;
    if (isSeparator(row)) {
      section = row[0].trim();
      return;
    }
    const get = (name) => String(row[COLUMNS[name].index] ?? '');
    // Rows without № or ID are not bugs (empty or stray cells).
    if (!get('num').trim() || !get('id').trim()) return;

    const { licenses, notes } = normalizeLicenses(get('license'));
    bugs.push({
      team: String(team),
      num: normalizeNum(get('num')),
      id: get('id').replace(/\s+/g, ' ').trim(),
      key: bugKey(team, get('num'), get('id')),
      type: bugType(get('id')),
      section,
      platform: section.toLowerCase() === 'mobile' || bugType(get('id')) === 'mob' ? 'mobile' : 'desktop',
      status: get('status').trim(),
      title: get('title').trim(),
      steps: get('steps').trim(),
      expected: get('expected').trim(),
      actual: get('actual').trim(),
      licenseRaw: get('license'),
      licenses,
      licenseNotes: notes,
      role: get('role').trim(),
      comments: get('comments').trim(),
      hints: mainRunHints(get('steps'), licenses),
      filePath,
      recordIndex,
    });
  });
  return bugs;
}

// All bugs from all files.
export function readAllBugs(dir = BUGS_DIR) {
  return listBugFiles(dir).flatMap((f) => readBugFile(f.filePath, f.team));
}

// Bugs with status "Retest", with optional filters.
// filter: { teams: ['1'], ids: ['Web 637'], nums: ['28'] }
export function getRetestBugs(filter = {}, dir = BUGS_DIR) {
  const teams = (filter.teams ?? []).map(String);
  const ids = (filter.ids ?? []).map(normalizeId);
  const nums = (filter.nums ?? []).map(normalizeNum);
  return readAllBugs(dir).filter(
    (b) =>
      b.status.toLowerCase() === 'retest' &&
      (!teams.length || teams.includes(b.team)) &&
      (!ids.length || ids.includes(normalizeId(b.id))) &&
      (!nums.length || nums.includes(b.num)),
  );
}

// Find one bug by Team + № + ID.
export function findBug(team, num, id, dir = BUGS_DIR) {
  const key = bugKey(team, num, id);
  return readAllBugs(dir).find((b) => b.key === key);
}

// Spec file of a bug: tests/team-1/web-637-28.spec.js
export function specFileName(bug) {
  return `${normalizeId(bug.id).replace(/[^a-z0-9]+/g, '-')}-${bug.num}.spec.js`;
}

export function specPath(bug) {
  return path.join(TESTS_DIR, `team-${bug.team}`, specFileName(bug));
}
