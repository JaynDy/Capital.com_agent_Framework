// Copy results/results.csv into the result columns N–S of the bug files.
//
//   node scripts/apply-to-sheet.js --dry-run   # print what would change, write nothing
//   node scripts/apply-to-sheet.js             # make a backup, then write
//
// A row is found by Team (file) + № + ID (spaces and case are ignored, 31.0 = 31).
// Only changed records are re-written; all other bytes of the file stay the same.

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from '../src/cli.js';
import { COLUMNS, listBugFiles, readBugFile } from '../src/bugs.js';
import { buildCsvBuffer, readCsvFile } from '../src/csv-file.js';
import { loadSettings } from '../src/matrix.js';
import { BACKUP_DIR } from '../src/paths.js';
import { readResults, resultKey } from '../src/results.js';
import { applyResult, rowsEqual } from '../src/sheet.js';

const options = parseArgs(process.argv.slice(2), { flags: ['dryRun'] });
const nick = loadSettings().nick || '@JaynDark';
const results = readResults();
const RESULT_COLUMN_NAMES = ['reproduce', 'notAvailable', 'didntReproduce', 'envNotReproduced', 'date', 'comments'];

if (!results.length) {
  console.log('results/results.csv is empty or missing. Run node scripts/report.js first.');
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');

for (const { team, filePath } of listBugFiles()) {
  const fileName = path.basename(filePath);
  const csv = readCsvFile(filePath);
  const bugs = readBugFile(filePath, team);
  const teamResults = results.filter((r) => String(r.Team).trim() === team);

  const changes = new Map();
  const counts = {};
  const notFound = [];
  const errors = [];

  for (const result of teamResults) {
    const key = resultKey(result);
    const matches = bugs.filter((b) => b.key === key);
    const label = `Team ${team} № ${result['№']} ${result.ID}`;
    if (!matches.length) {
      notFound.push(label);
      continue;
    }
    if (matches.length > 1) {
      errors.push(`${label}: found ${matches.length} rows, skipped`);
      continue;
    }
    const { recordIndex } = matches[0];
    const oldRow = csv.records[recordIndex].row;
    let newRow;
    try {
      newRow = applyResult(oldRow, result, nick);
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
      continue;
    }
    counts[result.Status] = (counts[result.Status] ?? 0) + 1;
    if (rowsEqual(oldRow, newRow)) continue;
    changes.set(recordIndex, newRow);

    if (options.dryRun) {
      console.log(`\n[${fileName}] ${label} -> ${result.Status}`);
      for (const name of RESULT_COLUMN_NAMES) {
        const i = COLUMNS[name].index;
        if ((oldRow[i] ?? '') !== newRow[i]) {
          console.log(`  ${name}: ${JSON.stringify(oldRow[i] ?? '')} -> ${JSON.stringify(newRow[i])}`);
        }
      }
    }
  }

  if (changes.size && !options.dryRun) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(filePath, path.join(BACKUP_DIR, `${fileName}.${stamp}.csv`));
    fs.writeFileSync(filePath, buildCsvBuffer(csv, changes));
  }

  console.log(`\n== ${fileName} (Team ${team})${options.dryRun ? ' [dry run]' : ''}`);
  console.log(`  rows changed: ${changes.size}`);
  for (const [status, n] of Object.entries(counts)) console.log(`  ${status}: ${n}`);
  if (notFound.length) console.log(`  not found: ${notFound.join(', ')}`);
  for (const e of errors) console.log(`  ERROR ${e}`);
}

const teams = new Set(listBugFiles().map((f) => f.team));
const orphan = results.filter((r) => !teams.has(String(r.Team).trim()));
if (orphan.length) {
  console.log(`\nNo bug file for: ${orphan.map((r) => `Team ${r.Team} № ${r['№']} ${r.ID}`).join(', ')}`);
}
