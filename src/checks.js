// Shared checks. Each check comes from the "Expected Result" of a bug.

import { expect } from '@playwright/test';
import { localeFromUrl } from './site.js';

// The opened page has the expected locale prefix, e.g. "en-gb".
export function expectLocale(page, locale) {
  expect(localeFromUrl(page.url()), `locale of ${page.url()}`).toBe(locale);
}

// HTTP status of a link, without clicking it. Follows redirects.
// Returns { finalUrl, status } where status is a number or a text like "DNS error".
export async function linkStatus(page, url) {
  try {
    const response = await page.request.get(url, { maxRedirects: 10, timeout: 30_000 });
    return { finalUrl: response.url(), status: response.status() };
  } catch (error) {
    const message = String(error?.message ?? error);
    const status = /ENOTFOUND|EAI_AGAIN|getaddrinfo/i.test(message) ? 'DNS error' : `Error: ${message.split('\n')[0]}`;
    return { finalUrl: url, status };
  }
}

// 404, 410, 5xx, DNS error and other network errors are "broken".
export function isBrokenStatus(status) {
  return typeof status !== 'number' || status === 404 || status === 410 || status >= 500;
}

export async function expectLinkWorks(page, url) {
  const result = await linkStatus(page, url);
  expect(isBrokenStatus(result.status), `link ${url} -> ${result.finalUrl} (${result.status})`).toBe(false);
  return result;
}

// HTTP status of the main document after a navigation.
export function responseStatus(response) {
  return response ? response.status() : '';
}

export async function expectVisible(locator, name) {
  await expect(locator, `${name} is visible`).toBeVisible();
}

export async function expectLinkPresent(locator, name) {
  await expect(locator, `${name} is present`).toHaveCount(1);
  await expect(locator.first(), `${name} has href`).toHaveAttribute('href', /.+/);
}

// Click a link that opens a new tab. Returns the new page.
export async function clickAndGetNewTab(page, locator) {
  const [newPage] = await Promise.all([page.context().waitForEvent('page'), locator.click()]);
  await newPage.waitForLoadState('domcontentloaded');
  return newPage;
}
