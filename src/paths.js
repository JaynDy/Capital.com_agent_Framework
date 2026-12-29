// All paths of the framework in one place.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FRAMEWORK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The bug CSV files are in the project root (one level up).
// BUGS_DIR can point to another folder, for example a copy for tests.
export const BUGS_DIR = process.env.BUGS_DIR
  ? path.resolve(process.env.BUGS_DIR)
  : path.resolve(FRAMEWORK_DIR, '..');

export const CONFIG_DIR = path.join(FRAMEWORK_DIR, 'config');
export const TESTS_DIR = path.join(FRAMEWORK_DIR, 'tests');
// RESULTS_DIR can point to another folder (for example for a sanity check).
export const RESULTS_DIR = process.env.RESULTS_DIR
  ? path.resolve(process.env.RESULTS_DIR)
  : path.join(FRAMEWORK_DIR, 'results');
export const SCREENSHOTS_DIR = path.join(RESULTS_DIR, 'screenshots');
export const BACKUP_DIR = path.join(RESULTS_DIR, 'backup');
export const COVERAGE_FILE = path.join(RESULTS_DIR, 'coverage.csv');
export const RESULTS_FILE = path.join(RESULTS_DIR, 'results.csv');
