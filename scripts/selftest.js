// Sanity check of the framework. Opens no browser and does not change the bug files.
//
//   node scripts/selftest.js
//
// 1. Reads every bug file and prints a summary.
// 2. Checks that re-building a file without changes gives the same bytes.
// 3. Checks that every record can be written back in the same style.
// 4. Fills the result columns of some rows in memory (in a temp copy),
//    and checks: only those rows change, columns A–M stay the same,
//    a second run adds nothing.
// 5. Checks license normalization.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALL_LICENSES, COLUMNS, expandLanguage, languageFromCountry, mainRunHints, readAllBugs, listBugFiles, normalizeLicenses, readBugFile, bugKey } from '../src/bugs.js';
import { buildCsvBuffer, readCsvFile, rowToCsv } from '../src/csv-file.js';
import { buildMatrix, loadSettings, loadSites, mainLanguages } from '../src/matrix.js';
import * as site from '../src/site.js';
const { localeFromUrl } = site;
import { STATUS } from '../src/results.js';
import { applyResult } from '../src/sheet.js';

let failures = 0;
function ok(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures++;
    console.log(`  FAIL ${name}: ${error.message}`);
  }
}

const nick = loadSettings().nick;
const files = listBugFiles();
console.log(`Bug files: ${files.length}`);

for (const { team, filePath } of files) {
  const csv = readCsvFile(filePath);
  const bugs = readBugFile(filePath, team);
  const retest = bugs.filter((b) => b.status.toLowerCase() === 'retest');
  const keys = bugs.map((b) => b.key);
  const duplicates = keys.filter((k, i) => keys.indexOf(k) !== i);

  console.log(`\n== Team ${team}: ${path.basename(filePath)}`);
  console.log(`  records: ${csv.records.length}, EOL: ${JSON.stringify(csv.eol)}, BOM: ${csv.hasBom}, final newline: ${csv.endsWithEol}`);
  console.log(`  bugs: ${bugs.length} (Retest ${retest.length}, other ${bugs.length - retest.length}), sections: ${[...new Set(bugs.map((b) => b.section))].join(', ')}`);
  if (duplicates.length) console.log(`  duplicate Team+№+ID: ${duplicates.join(', ')}`);
  const withNotes = bugs.filter((b) => b.licenseNotes.length);
  for (const b of withNotes) console.log(`  license note: № ${b.num} ${b.id}: ${b.licenseNotes.join('; ')}`);

  ok('rebuild without changes = same bytes', () => {
    assert.ok(buildCsvBuffer(csv, new Map()).equals(csv.original));
  });

  ok('every record can be written back in the same style', () => {
    csv.records.forEach((record, i) => {
      const original = record.bytes.toString('utf8');
      const text = rowToCsv(record.row, csv.eol) + (original.endsWith(csv.eol) ? csv.eol : '');
      assert.equal(text, original, `record ${i + 1}`);
    });
  });

  // Fill 3 rows in a temp copy (never the original file).
  ok('fill result columns: only target rows change, A–M kept, no duplicates on second run', () => {
    const targets = retest.slice(0, 3);
    const statuses = [STATUS.NOT_FIXED, STATUS.FIXED, STATUS.BLOCKED];
    const fake = (bug, i) => ({
      Team: team, '№': bug.num, ID: bug.id, Status: statuses[i],
      Observed: 'NOT REPRODUCED on FCA EN (en-gb): test', Coverage: 'Reproduces: FCA (EN).',
      Clarification: 'License: also ASIC', Environment: 'MacOS Ventura 13 Chrome 159 (Playwright Chrome)',
      Date: '2026-12-28',
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'retest-selftest-'));
    const tmpFile = path.join(tmpDir, 'copy.csv');
    fs.copyFileSync(filePath, tmpFile);
    try {
      for (let run = 1; run <= 2; run++) {
        const copy = readCsvFile(tmpFile);
        const changes = new Map();
        targets.forEach((bug, i) => {
          changes.set(bug.recordIndex, applyResult(copy.records[bug.recordIndex].row, fake(bug, i), nick));
        });
        fs.writeFileSync(tmpFile, buildCsvBuffer(copy, changes));
      }
      const after = readCsvFile(tmpFile);
      assert.equal(after.records.length, csv.records.length, 'record count');
      assert.equal(after.endsWithEol, csv.endsWithEol, 'final newline');
      const targetIndexes = new Set(targets.map((b) => b.recordIndex));
      csv.records.forEach((record, i) => {
        if (!targetIndexes.has(i)) {
          assert.ok(after.records[i].bytes.equals(record.bytes), `record ${i + 1} must not change`);
          return;
        }
        const row = after.records[i].row;
        assert.deepEqual(row.slice(0, 13), record.row.slice(0, 13), `A–M of record ${i + 1}`);
        const comment = row[COLUMNS.comments.index];
        const count = comment.split('\n').filter((l) => l.startsWith(`${nick}:`)).length;
        assert.equal(count, 1, `one ${nick} comment line in record ${i + 1}`);
        assert.equal(row[COLUMNS.date.index], '28.12.2026');
      });
      const [a, b, c] = targets.map((t) => after.records[t.recordIndex].row);
      assert.equal(a[COLUMNS.reproduce.index], nick);
      assert.equal(b[COLUMNS.didntReproduce.index], nick);
      assert.equal(b[COLUMNS.envNotReproduced.index], 'MacOS Ventura 13 Chrome 159 (Playwright Chrome)');
      assert.equal(c[COLUMNS.notAvailable.index], nick);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}

console.log('\n== License normalization');
ok('values from the sheets', () => {
  assert.deepEqual(normalizeLicenses('CMA, CYSEC').licenses, ['CySEC', 'CMA']);
  assert.deepEqual(normalizeLicenses('\nASIC,\nSCB,\nCMA,\nCySEC').licenses, ['CySEC', 'SCB', 'ASIC', 'CMA']);
  assert.deepEqual(normalizeLicenses('ALL').licenses, ['FCA', 'CySEC', 'SCB', 'ASIC', 'CMA']);
  const sca = normalizeLicenses('FCA, SCA, SCB, ASIC,\nCySEC');
  assert.deepEqual(sca.licenses, ['FCA', 'CySEC', 'SCB', 'ASIC', 'CMA']);
  assert.deepEqual(sca.notes, ['License SCA is now CMA']);
  assert.equal(bugKey('1', '31.0', ' Loc  664 '), bugKey('1', '31', 'loc 664'));
});

console.log('\n== config/sites.json and matrix');
const sites = loadSites();
ok('every license has languages, EN, unique lowercase locales', () => {
  const seen = new Set();
  for (const license of ALL_LICENSES) {
    const languages = sites.licenses[license]?.languages ?? {};
    assert.ok(Object.keys(languages).length, `${license} has languages`);
    assert.ok(languages.EN, `${license} has EN`);
    for (const [lang, info] of Object.entries(languages)) {
      assert.match(info.locale, /^[a-z]{2}-[a-z]{2,4}$/, `${license} ${lang}`);
      assert.ok(!seen.has(info.locale), `locale ${info.locale} is used twice`);
      seen.add(info.locale);
      assert.deepEqual(Object.keys(info), ['locale'], `${license} ${lang}: only a locale, no country`);
    }
  }
});
ok('locale = <code>-<prefix> (or no prefix)', () => {
  for (const license of ALL_LICENSES) {
    const { prefix, languages } = sites.licenses[license];
    for (const [lang, info] of Object.entries(languages)) {
      if (prefix && !lang.startsWith('ZH-')) assert.equal(info.locale, `${lang.toLowerCase()}-${prefix}`, `${license} ${lang}`);
    }
  }
});
ok('matrix: level 1 = 4 other licenses, level 2 of all licenses = every language', () => {
  const bug = { team: 'x', num: '0', id: 'Web 0', licenses: [...ALL_LICENSES] };
  const main = { license: 'CySEC', language: 'HU' };
  const one = buildMatrix(bug, main, '1', sites);
  assert.deepEqual(one.map((c) => `${c.license} ${c.language}`), ['FCA EN', 'SCB EN', 'ASIC EN', 'CMA EN']);
  const two = buildMatrix(bug, main, '2', sites);
  const total = ALL_LICENSES.reduce((n, l) => n + Object.keys(sites.licenses[l].languages).length, 0);
  // all combinations = main + level 1 + level 2
  assert.equal(1 + one.length + two.length, total);
  assert.ok(two.every((c) => c.available && c.path === `/${c.locale}`));
  console.log(`       total combinations for a bug on all licenses: ${total}`);
});
ok('locale from URL', () => {
  assert.equal(localeFromUrl('https://capital.com/zh-hans/markets'), 'zh-hans');
  assert.equal(localeFromUrl('https://capital.com/en-int'), 'en-int');
  assert.equal(localeFromUrl('https://capital.com/'), '');
});


console.log('\n== Main run by locale only');
ok('CySEC country in the license step -> language, only when clear', () => {
  assert.equal(languageFromCountry('CySEC', '2. Select CySEC license (e.g. Greece)'), 'EL');
  assert.equal(languageFromCountry('CySEC', 'Select CYSEC license (eg. CySEC/Hungary)'), 'HU');
  assert.equal(languageFromCountry('CySEC', 'Select CySEC license (Greece or France)'), ''); // not clear
  assert.equal(languageFromCountry('SCB', 'Select SCB license (eg. Albania)'), ''); // only CySEC
  assert.deepEqual(mainRunHints('2. Select CySEC license (e.g. Romania)').languages, ['RO']);
  // a language in the steps wins over the country
  assert.deepEqual(mainRunHints('2. Select CySEC license (e.g. Greece)\n3. Select any languages (e.g. EN)').languages, ['EN']);
});
ok('site helpers: no license / language / country selection, cookie locator set', () => {
  for (const name of ['selectLicense', 'selectLanguage']) assert.equal(site[name], undefined, name);
  for (const key of Object.keys(site.LOCATORS)) assert.doesNotMatch(key, /country|license|language/i, key);
  assert.equal(typeof site.LOCATORS.cookieReject, 'function');
});

console.log('\n== ZH on SCB = ZH-HANS + ZH-HANT (user decision)');
ok('expandLanguage / mainLanguages', () => {
  for (const zh of ['ZH', 'zh', 'Zh']) assert.deepEqual(expandLanguage('SCB', zh), ['ZH-HANS', 'ZH-HANT']);
  assert.deepEqual(expandLanguage('SCB', 'zh-hans'), ['ZH-HANS']);
  assert.deepEqual(expandLanguage('CySEC', 'ZH'), ['ZH']); // only SCB
  assert.deepEqual(expandLanguage('SCB', 'en'), ['EN']);
  assert.deepEqual(mainLanguages({ license: 'SCB', language: 'zh' }), ['ZH-HANS', 'ZH-HANT']);
  assert.deepEqual(mainLanguages({ license: 'SCB', languages: ['ZH', 'ZH-HANS'] }), ['ZH-HANS', 'ZH-HANT']);
});
ok('hint parser: "Select ZH language" / "select zh language" on SCB', () => {
  assert.deepEqual(mainRunHints('2. Select SCB license\n3. Select ZH language').languages, ['ZH-HANS', 'ZH-HANT']);
  assert.deepEqual(mainRunHints('2. Select SCB license (eg. Albania)\n3. select zh language').languages, ['ZH-HANS', 'ZH-HANT']);
  assert.deepEqual(mainRunHints('2. Select SCB license\n3. Select zh-hant language').languages, ['ZH-HANT']);
});
ok('Chinese variants: Traditional -> ZH-HANT only, Simplified -> ZH-HANS only', () => {
  for (const t of ['ZH-Traditional', 'zh-traditional', 'Traditional Chinese', 'ZH-HANT', 'zh-hant', 'ZH HANT']) {
    assert.deepEqual(expandLanguage('SCB', t), ['ZH-HANT'], t);
  }
  for (const t of ['ZH-Simplified', 'Simplified Chinese', 'ZH-HANS', 'zh-hans']) {
    assert.deepEqual(expandLanguage('SCB', t), ['ZH-HANS'], t);
  }
  const hint = (line) => mainRunHints(`2. Select SCB license\n3. ${line}`).languages;
  assert.deepEqual(hint('Select ZH-Traditional Chinese language'), ['ZH-HANT']);
  assert.deepEqual(hint('Select ZH (Traditional Chinese) or ES language (e.g. ZH (Traditional Chinese))'), ['ZH-HANT']);
  assert.deepEqual(hint('Select Simplified Chinese language'), ['ZH-HANS']);
  assert.deepEqual(hint('Select ZH language'), ['ZH-HANS', 'ZH-HANT']);
});
ok('Loc 598 (team 1 №22) and Loc 411 (team 2 №86) say "Traditional Chinese": ZH-HANT only', () => {
  const all = readAllBugs();
  for (const [team, num, id] of [['1', '22', 'Loc 598'], ['2', '86', 'Loc 411']]) {
    const bug = all.find((b) => b.key === bugKey(team, num, id));
    assert.ok(bug, `${id} found`);
    assert.equal(bug.hints.license, 'SCB', `${id} license`);
    assert.deepEqual(bug.hints.languages, ['ZH-HANT'], `${id} languages`);
  }
});
ok('matrix: two main combinations, not repeated in level 2', () => {
  const bug = { team: 'x', num: '0', id: 'Loc 0', licenses: ['SCB'] };
  const main = { license: 'SCB', language: 'ZH' };
  const mains = buildMatrix(bug, main, 'main', sites);
  assert.deepEqual(mains.map((c) => `${c.language} ${c.locale} ${c.isMain}`), ['ZH-HANS zh-hans true', 'ZH-HANT zh-hant true']);
  assert.deepEqual(buildMatrix(bug, main, '1', sites).map((c) => c.language), ['EN', 'EN', 'EN', 'EN']);
  const two = buildMatrix(bug, main, '2', sites).map((c) => c.language);
  assert.ok(!two.includes('ZH-HANS') && !two.includes('ZH-HANT'));
  assert.equal(two.length, 8); // the other 8 SCB languages
});

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
process.exit(failures ? 1 : 0);
