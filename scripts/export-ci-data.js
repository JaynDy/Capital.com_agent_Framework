// Copy the bug files to data/ for GitHub Actions, without the result columns.
//
//   node scripts/export-ci-data.js
//
// Columns N–S (nicks, environment, date, comments) are cleared in every bug row,
// so no Telegram nicks go to the repository. Columns A–M stay as they are.
// In CI the framework reads these copies: BUGS_DIR=data.

import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import { listBugFiles } from '../src/bugs.js';
import { FRAMEWORK_DIR } from '../src/paths.js';

const DATA_DIR = path.join(FRAMEWORK_DIR, 'data');
const FIRST_RESULT_COL = 13; // N
const LAST_RESULT_COL = 18; // S
const HEADER_ROWS = 2;

fs.mkdirSync(DATA_DIR, { recursive: true });

for (const { team, filePath } of listBugFiles()) {
  const rows = parse(fs.readFileSync(filePath, 'utf8'), { relax_column_count: true });
  const cleaned = rows.map((row, i) => {
    if (i < HEADER_ROWS) return row;
    return row.map((cell, col) => (col >= FIRST_RESULT_COL && col <= LAST_RESULT_COL ? '' : cell));
  });
  const nicks = cleaned.slice(HEADER_ROWS).flat().join('\n').match(/@\w+/g) ?? [];
  const target = path.join(DATA_DIR, path.basename(filePath));
  fs.writeFileSync(target, stringify(cleaned, { record_delimiter: '\r\n' }).replace(/\r\n$/, ''));
  console.log(`Team ${team}: ${cleaned.length - HEADER_ROWS} rows -> data/${path.basename(target)}`);
  if (nicks.length) console.log(`  Nicks left outside N–S: ${[...new Set(nicks)].join(', ')}`);
}
