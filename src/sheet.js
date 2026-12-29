// Fill the result columns N–S of a bug row from one results.csv row.
//
// | Status            | N reproduce | O Not available | P didn't reproduce | Q environment | S Comments                          |
// | NOT FIXED         | nick        |                 |                    |               | Coverage; Clarification             |
// | FIXED             |             |                 | nick               | Environment   | Observed; Coverage; Clarification   |
// | BLOCKED / UNCLEAR |             | nick            |                    |               | Observed; Clarification             |
// R Date = retest date as DD.MM.YYYY for every status.
// Columns A–M are never changed.

import { COLUMNS } from './bugs.js';
import { STATUS } from './results.js';

// "2026-12-28" -> "28.12.2026"
export function sheetDate(isoDate) {
  const m = String(isoDate ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) throw new Error(`Bad date "${isoDate}", expected YYYY-MM-DD`);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

// Join parts with "; ". A final "." of a part is removed before "; ".
function join(parts) {
  const clean = parts.map((p) => String(p ?? '').trim()).filter(Boolean);
  return clean.map((p, i) => (i < clean.length - 1 ? p.replace(/\.$/, '') : p)).join('; ');
}

// Text of the new comment (without the nick). Throws if a required part is empty.
export function commentText(result) {
  switch (result.Status) {
    case STATUS.NOT_FIXED:
      if (!result.Coverage) throw new Error('NOT FIXED needs Coverage (where it reproduces)');
      return join([result.Coverage, result.Clarification]);
    case STATUS.FIXED:
      if (!result.Observed || !result.Coverage) throw new Error('FIXED needs Observed and Coverage');
      if (!result.Environment) throw new Error('FIXED needs Environment');
      return join([result.Observed, result.Coverage, result.Clarification]);
    case STATUS.BLOCKED:
    case STATUS.UNCLEAR:
      if (!result.Observed) throw new Error(`${result.Status} needs Observed (the reason)`);
      return join([result.Observed, result.Clarification]);
    default:
      throw new Error(`Unknown status "${result.Status}"`);
  }
}

// Add "@nick: text" as a new line. Old text is kept. No duplicates.
export function appendComment(oldText, line) {
  const old = String(oldText ?? '');
  const lines = old.split(/\r?\n/).map((l) => l.trim());
  if (lines.includes(line.trim())) return old;
  if (!old) return line;
  return old.endsWith('\n') ? old + line : `${old}\n${line}`;
}

// Returns a new row (array) with columns N–S filled. The input row is not changed.
export function applyResult(row, result, nick) {
  const next = [...row];
  while (next.length <= COLUMNS.comments.index) next.push('');

  const isFixed = result.Status === STATUS.FIXED;
  const isNotFixed = result.Status === STATUS.NOT_FIXED;
  const isNotAvailable = result.Status === STATUS.BLOCKED || result.Status === STATUS.UNCLEAR;
  if (!isFixed && !isNotFixed && !isNotAvailable) throw new Error(`Unknown status "${result.Status}"`);

  const line = `${nick}: ${commentText(result)}`;
  next[COLUMNS.reproduce.index] = isNotFixed ? nick : '';
  next[COLUMNS.notAvailable.index] = isNotAvailable ? nick : '';
  next[COLUMNS.didntReproduce.index] = isFixed ? nick : '';
  next[COLUMNS.envNotReproduced.index] = isFixed ? result.Environment : '';
  next[COLUMNS.date.index] = sheetDate(result.Date);
  next[COLUMNS.comments.index] = appendComment(row[COLUMNS.comments.index], line);
  return next;
}

export function rowsEqual(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
