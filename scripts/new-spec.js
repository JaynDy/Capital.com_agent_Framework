// Create a draft spec for a bug from the bug files.
//
//   node scripts/new-spec.js --team 1 --num 28 --id "Web 637"
//   node scripts/new-spec.js --team 1                  # drafts for all Retest bugs of team 1 without a spec
//
// The draft has the header comment (Team, №, ID, Title, Steps, Expected Result)
// and one test.step stub per report step. It is marked `draft`, so it does not
// run until a person writes the real steps and removes the `draft` line.
// Existing spec files are never overwritten.

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from '../src/cli.js';
import { getRetestBugs, specPath } from '../src/bugs.js';
import { FRAMEWORK_DIR } from '../src/paths.js';

const options = parseArgs(process.argv.slice(2), { lists: ['team', 'id', 'num'] });
const bugs = getRetestBugs({ teams: options.team, ids: options.id, nums: options.num });
const template = fs.readFileSync(path.join(FRAMEWORK_DIR, 'templates', 'bug.spec.js.tpl'), 'utf8');

// Text for a /* */ comment: no "*/" inside, every line starts with " * ".
function commentBlock(text) {
  return String(text)
    .replace(/\*\//g, '* /')
    .split('\n')
    .map((line) => ` *   ${line}`.trimEnd())
    .join('\n');
}

// Report steps -> [{ number, text }]. Lines like "3. Select EN language".
function splitSteps(steps) {
  return String(steps)
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s*[.)]\s*(.+)$/))
    .filter(Boolean)
    .map((m) => ({ number: m[1], text: m[2].trim() }));
}

// License and language = locale (user decision): the steps "Navigate to capital.com",
// "Select ... license" and "Select ... language" open /<locale>. Other steps are TODO.
function stepBody(text) {
  if (/navigate to (the )?capital\.com/i.test(text)) {
    return `      const response = await openLocaleHome(page, combo.locale);\n      record({ httpStatus: responseStatus(response) });`;
  }
  if (/^select\b.*\blicen[cs]es?\b/i.test(text) || /^select\b.*\blanguages?\b/i.test(text)) {
    return '      // Done in step "Navigate": the locale URL sets the license and the language.\n      expectLocale(page, combo.locale);';
  }
  return '      // TODO';
}

function stepStubs(steps) {
  return splitSteps(steps)
    .map(({ number, text }) => {
      const safe = JSON.stringify(text.replace(/\s+/g, ' '));
      return `    await step(${number}, ${safe}, async () => {\n${stepBody(text)}\n    });`;
    })
    .join('\n\n');
}

// "{ license: 'SCB', language: 'EN' }" or, for several main languages
// (SCB "ZH" = ZH-HANS and ZH-HANT), "{ license: 'SCB', languages: ['ZH-HANS', 'ZH-HANT'] }".
function mainLine(bug) {
  const license = bug.hints.license || 'TODO';
  const languages = bug.hints.languages.length ? bug.hints.languages : ['EN'];
  if (languages.length === 1) return `{ license: '${license}', language: '${languages[0]}' }`;
  return `{ license: '${license}', languages: [${languages.map((l) => `'${l}'`).join(', ')}] }`;
}

let created = 0;
for (const bug of bugs) {
  const file = specPath(bug);
  if (fs.existsSync(file)) {
    console.log(`exists: ${path.relative(FRAMEWORK_DIR, file)}`);
    continue;
  }
  const text = template
    .replaceAll('{{TEAM}}', bug.team)
    .replaceAll('{{NUM}}', bug.num)
    .replaceAll('{{ID}}', bug.id)
    .replaceAll('{{ID_JSON}}', JSON.stringify(bug.id))
    .replaceAll('{{TITLE}}', commentBlock(bug.title))
    .replaceAll('{{STEPS}}', commentBlock(bug.steps))
    .replaceAll('{{EXPECTED}}', commentBlock(bug.expected))
    .replaceAll('{{ACTUAL}}', commentBlock(bug.actual))
    .replaceAll('{{LICENSES}}', bug.licenses.join(', ') + (bug.licenseNotes.length ? ` (${bug.licenseNotes.join('; ')})` : ''))
    .replaceAll('{{RAW_LICENSES}}', JSON.stringify(bug.licenseRaw))
    .replaceAll('{{MAIN}}', mainLine(bug))
    .replaceAll('{{STEP_STUBS}}', stepStubs(bug.steps));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  created++;
  console.log(`created: ${path.relative(FRAMEWORK_DIR, file)}`);
}
console.log(`\n${created} draft spec(s) created.`);
