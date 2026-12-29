// Build the license x language combinations for a bug.
//
// Levels (section 5 of the rules):
//   main - only the example from the steps (to check that the steps work)
//   1    - all 5 licenses with the main language (EN if a license has no such language)
//   2    - every language of: licenses where level 1 reproduced + licenses from the report

import fs from 'node:fs';
import path from 'node:path';
import { ALL_LICENSES, bugKey, expandLanguage } from './bugs.js';
import { CONFIG_DIR } from './paths.js';
import { RESULT, readCoverage } from './results.js';

export class ConfigError extends Error {}

export function loadSites() {
  return JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'sites.json'), 'utf8'));
}

export function loadSettings() {
  return JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, 'settings.json'), 'utf8'));
}

// { EN: { locale }, ... } for a license. Throws if not discovered yet.
export function languagesOf(license, sites = loadSites()) {
  const entry = sites.licenses?.[license];
  const languages = entry?.languages ?? {};
  if (!Object.keys(languages).length) {
    throw new ConfigError(
      `config/sites.json has no languages for ${license}. Do the site discovery first (section 3).`,
    );
  }
  return languages;
}

function combo(license, language, level, sites, isMain = false) {
  const languages = languagesOf(license, sites);
  const info = languages[language];
  return {
    license,
    language,
    locale: info?.locale ?? '',
    path: info?.locale ? `/${info.locale}` : '', // URL path of the locale home page
    available: Boolean(info), // false -> the language does not exist on this license (N/A)
    level: String(level),
    isMain,
  };
}

// Language for level 1: the first main language the license has, else EN.
function levelOneLanguage(license, mainLanguages, sites) {
  const languages = languagesOf(license, sites);
  return mainLanguages.find((l) => languages[l]) ?? 'EN';
}

// Main languages of a spec. main.languages (list) or main.language (one).
// "ZH" on SCB becomes ZH-HANS and ZH-HANT (user decision).
export function mainLanguages(main) {
  const list = main.languages ?? [main.language];
  return [...new Set(list.flatMap((l) => expandLanguage(main.license, l)))];
}

// Licenses where the main run or level 1 reproduced, taken from coverage.csv.
export function reproducedLicenses(bug) {
  const key = bugKey(bug.team, bug.num, bug.id);
  const rows = readCoverage().filter(
    (r) => bugKey(r.Team, r['№'], r.ID) === key && (r.Level === '1' || r.Level === 'main'),
  );
  // the last row of a combination wins
  const last = new Map(rows.map((r) => [`${r.License}|${r.Language}`, r]));
  return [...new Set([...last.values()].filter((r) => r.Result === RESULT.REPRODUCED).map((r) => r.License))];
}

// bug: { team, num, id, licenses (from the report) }
// main: { license, language } or { license, languages: [...] }
// Every main language is its own main combination.
export function buildMatrix(bug, main, level, sites = loadSites()) {
  const mainLangs = mainLanguages(main);
  if (!mainLangs.length) throw new Error(`${bug.id}: main run has no language`);
  if (level === 'main') return mainLangs.map((l) => combo(main.license, l, 'main', sites, true));

  if (level === '1') {
    return ALL_LICENSES.filter((l) => l !== main.license).map((license) =>
      combo(license, levelOneLanguage(license, mainLangs, sites), 1, sites),
    );
  }

  if (level === '2') {
    const licenses = ALL_LICENSES.filter(
      (l) => reproducedLicenses(bug).includes(l) || (bug.licenses ?? []).includes(l) || l === main.license,
    );
    const levelOneDone = new Set([
      ...mainLangs.map((l) => `${main.license}|${l}`),
      ...ALL_LICENSES.filter((l) => l !== main.license).map((l) => `${l}|${levelOneLanguage(l, mainLangs, sites)}`),
    ]);
    const combos = [];
    for (const license of licenses) {
      for (const language of Object.keys(languagesOf(license, sites))) {
        // the main combination and level 1 combinations are already done
        if (levelOneDone.has(`${license}|${language}`)) continue;
        combos.push(combo(license, language, 2, sites));
      }
    }
    return combos;
  }

  throw new Error(`Unknown level "${level}". Use main, 1 or 2.`);
}

// Only one locale (RETEST_LOCALE, e.g. "zh-hans"), whatever the level.
// The combination is main if it is one of the spec's main languages.
export function localeMatrix(main, locale, sites = loadSites()) {
  const mainLangs = mainLanguages(main);
  for (const [license, entry] of Object.entries(sites.licenses ?? {})) {
    for (const [language, info] of Object.entries(entry.languages ?? {})) {
      if (info.locale !== locale) continue;
      const isMain = license === main.license && mainLangs.includes(language);
      return [combo(license, language, isMain ? 'main' : 'locale', sites, isMain)];
    }
  }
  throw new ConfigError(`Locale "${locale}" is not in config/sites.json.`);
}
