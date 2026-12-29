// Runs once before the tests: create result folders and the coverage header.
import { ensureResultDirs } from './results.js';

export default async function globalSetup() {
  ensureResultDirs();
}
