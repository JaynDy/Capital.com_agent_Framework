// Read and write CSV files and keep their exact format.
//
// The bug files are Google Sheets exports:
//   - UTF-8, no BOM (a BOM is kept if a file has one),
//   - records end with "\r\n", line breaks inside quoted fields are "\n",
//   - fields are quoted only when needed,
//   - no newline after the last record.
// To change nothing in rows that we do not touch, we keep the original bytes
// of every record and only re-write the records that really change.

import fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

// Find the record delimiter of a file: "\r\n" if the file has it, else "\n".
function detectEol(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

// Read a CSV file. Returns the rows and the original bytes of each record.
export function readCsvFile(filePath) {
  const buffer = fs.readFileSync(filePath);
  const text = buffer.toString('utf8');
  if (text.includes('�')) {
    throw new Error(`File is not valid UTF-8: ${filePath}`);
  }
  const eol = detectEol(text);
  const parsed = parse(buffer, {
    bom: true,
    info: true,
    relax_column_count: true,
    record_delimiter: eol,
  });

  // info.bytes = position (in bytes) where the record ends, delimiter included.
  const records = [];
  let start = 0;
  for (const item of parsed) {
    const end = item.info.bytes;
    records.push({ row: item.record, bytes: buffer.subarray(start, end) });
    start = end;
  }
  const tail = buffer.subarray(start); // normally empty

  return {
    filePath,
    eol,
    hasBom: buffer.subarray(0, 3).equals(BOM),
    endsWithEol: text.endsWith(eol),
    records,
    tail,
    original: buffer,
  };
}

// Turn one row into CSV text in the Google Sheets style.
export function rowToCsv(row, eol) {
  return stringify([row], {
    record_delimiter: eol,
    quoted_match: /[\r\n]/, // Sheets also quotes fields with line breaks
    eof: false,
  });
}

// Build the new file content. `changes` is a Map: record index -> new row.
// Records that are not in `changes` keep their original bytes.
export function buildCsvBuffer(csv, changes) {
  const parts = csv.records.map((record, index) => {
    if (!changes.has(index)) return record.bytes;
    const original = record.bytes.toString('utf8');
    const hadEol = original.endsWith(csv.eol);
    const hadBom = index === 0 && csv.hasBom;
    let text = rowToCsv(changes.get(index), csv.eol);
    if (hadEol) text += csv.eol;
    const bytes = Buffer.from(text, 'utf8');
    return hadBom ? Buffer.concat([BOM, bytes]) : bytes;
  });
  parts.push(csv.tail);
  return Buffer.concat(parts);
}

// Read a simple CSV with a header row (our own results files).
export function readCsvObjects(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.trim()) return [];
  return parse(text, { bom: true, columns: true, relax_column_count: true, skip_empty_lines: true });
}

// Write a list of objects as CSV with the given header.
export function writeCsvObjects(filePath, header, objects) {
  const text = stringify(objects, { header: true, columns: header, quoted_match: /[\r\n]/ });
  fs.writeFileSync(filePath, text, 'utf8');
}

// Append one object as a CSV line (no header).
export function appendCsvObject(filePath, header, object) {
  const text = stringify([object], { header: false, columns: header, quoted_match: /[\r\n]/ });
  fs.appendFileSync(filePath, text, 'utf8');
}

export function headerLine(header) {
  return stringify([header], { quoted_match: /[\r\n]/ });
}
