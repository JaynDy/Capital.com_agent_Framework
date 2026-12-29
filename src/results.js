// Write and read the result files:
//   results/coverage.csv - one row per license x language combination
//   results/results.csv  - one row per bug (built by scripts/report.js)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendCsvObject, headerLine, readCsvObjects, writeCsvObjects } from './csv-file.js';
import { bugKey } from './bugs.js';
import { COVERAGE_FILE, RESULTS_DIR, RESULTS_FILE, SCREENSHOTS_DIR, BACKUP_DIR } from './paths.js';

export const RESULT = {
  REPRODUCED: 'REPRODUCED',
  NOT_REPRODUCED: 'NOT REPRODUCED',
  NA: 'N/A',
  BLOCKED: 'BLOCKED',
  UNCLEAR: 'UNCLEAR', // spec is test.fixme(): steps are incomplete or contradict
};

export const STATUS = {
  NOT_FIXED: 'NOT FIXED',
  FIXED: 'FIXED',
  BLOCKED: 'BLOCKED',
  UNCLEAR: 'UNCLEAR',
};

// The first 12 columns are the standard ones. The last 5 are extra columns
// that report.js needs: run level, main run flag, a short note of what was
// seen, clarifications from the spec, and the real environment.
export const COVERAGE_HEADER = [
  'Team', '№', 'ID', 'License', 'Language', 'Locale', 'Result', 'Final URL', 'HTTP status',
  'Stopped at step', 'Screenshot', 'Date',
  'Level', 'Main', 'Note', 'Clarification', 'Environment',
];

export const RESULTS_HEADER = [
  'Team', '№', 'ID', 'Status', 'Observed', 'Coverage', 'Clarification',
  'Stopped at step', 'Environment', 'Screenshot', 'Date',
];

export function ensureResultDirs() {
  for (const dir of [RESULTS_DIR, SCREENSHOTS_DIR, BACKUP_DIR]) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(COVERAGE_FILE)) fs.writeFileSync(COVERAGE_FILE, headerLine(COVERAGE_HEADER), 'utf8');
}

export function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// results/screenshots/<ID>_<№>_<license>_<lang>.jpg (JPEG keeps the Allure report small) (spaces -> "_")
export function screenshotPath(id, num, license, language) {
  const name = `${id}_${num}_${license}_${language}`.replace(/\s+/g, '_').replace(/[^\w.-]/g, '');
  return path.join(SCREENSHOTS_DIR, `${name}.jpg`);
}

// Add one combination to coverage.csv. Small appends are safe with 2 workers.
export function appendCoverage(row) {
  ensureResultDirs();
  appendCsvObject(COVERAGE_FILE, COVERAGE_HEADER, { Date: today(), ...row });
}

export function readCoverage() {
  return readCsvObjects(COVERAGE_FILE);
}

export function readResults() {
  return readCsvObjects(RESULTS_FILE);
}

export function resultKey(row) {
  return bugKey(row.Team, row['№'], row.ID);
}

// Bugs already in results.csv are skipped, unless RETEST_AGAIN=1.
export function doneBugKeys() {
  return new Set(readResults().map(resultKey));
}

export function isBugDone(team, num, id) {
  return doneBugKeys().has(bugKey(team, num, id));
}

// Add or replace rows in results.csv. A new row wins over an old one.
export function upsertResults(newRows) {
  ensureResultDirs();
  const byKey = new Map(readResults().map((r) => [resultKey(r), r]));
  for (const row of newRows) byKey.set(resultKey(row), row);
  writeCsvObjects(RESULTS_FILE, RESULTS_HEADER, [...byKey.values()]);
}

// "MacOS Ventura 13 Chrome 159 (Playwright Chromium)" from the real run.
const MAC_NAMES = { 13: 'Ventura', 14: 'Sonoma', 15: 'Sequoia', 26: 'Tahoe' };

export function osName() {
  const platform = os.platform();
  if (platform === 'darwin') {
    // Darwin 22 = macOS 13, Darwin 25 = macOS 26
    const darwin = Number(os.release().split('.')[0]);
    const major = darwin >= 25 ? darwin + 1 : darwin - 9;
    return ['MacOS', MAC_NAMES[major], major].filter(Boolean).join(' ');
  }
  if (platform === 'win32') return `Win ${os.release()}`;
  return `Linux ${os.release()}`;
}

export function environmentText(browserName, browserVersion, channel) {
  const major = String(browserVersion).split('.')[0];
  const name = channel === 'chrome' ? 'Chrome' : browserName === 'chromium' ? 'Chromium' : browserName;
  return `${osName()} ${name} ${major} (Playwright ${channel === 'chrome' ? 'Chrome' : 'Chromium'})`;
}
