// Site logic of capital.com: opening a locale, cookies, menus.
// Specs use only these helpers, so if the site changes we fix one place.
//
// License and language = locale (user decision 2026-12-29). Every run, the main
// run too, opens /<locale> directly with openLocaleHome(). There is no license
// or language selection through the site UI and no country.
//
// Locators were found on the site on 2026-12-29 (Playwright MCP browser, en-ae,
// en-int, en-gb, en-eu, en-au). They use data-* attributes and href paths, so
// they work in every language. Locators that are still null throw
// SiteNotReadyError (no result is written for such a test).

import { loadSettings } from './matrix.js';

export class SiteNotReadyError extends Error {}

// Fill after the site discovery. Prefer roles, stable attributes and href paths.
// Each value is a function (page) => Locator, so it is easy to read and change.
export const LOCATORS = {
  // Cookie banner (dialog "Cookie banner"): the "Reject all" button.
  cookieReject: (page) => page.locator('[data-type="cb_reject_btn"]'),
  // Pop-up "Hey, looks like you're in <country>": the "Stay here" button
  // (stay on the opened locale; "Go to local site" would change it).
  locationStay: (page) => page.locator('[data-type="wrong_location_cancel"]'),
  // Pop-up "Important Notice" (Singapore / MAS disclaimer), seen on zh-hans from
  // GitHub Actions: the "I Confirm" button. Its overlay covers the whole page.
  // Found by text, because the class names (N6xvNW_...) change with each build.
  importantNotice: (page) => page.getByRole('button', { name: 'I Confirm', exact: true }),
  // Header menu section that has a link to hrefPath (path without locale, e.g. "/help").
  menuSection: (page, hrefPath) =>
    page
      .locator('header nav')
      .first()
      .locator(':scope > *')
      .filter({ has: page.locator(`a[href$="${hrefPath}"]`) })
      .first(),
  // Menu link by href path without the locale prefix, inside its section.
  menuLinkByPath: (page, hrefPath) =>
    LOCATORS.menuSection(page, hrefPath).locator(`a[href$="${hrefPath}"]`).first(),
  // Mobile: burger menu button (not discovered yet).
  burgerButton: null,
};

function need(name) {
  const locator = LOCATORS[name];
  if (!locator) {
    throw new SiteNotReadyError(
      `src/site.js: locator "${name}" is not set. Do the site discovery (section 3) first.`,
    );
  }
  return locator;
}

export function baseUrl() {
  return loadSettings().baseUrl ?? 'https://capital.com';
}

// The root page https://capital.com (the site chooses the locale itself).
// Not used in the main flow: use openLocaleHome().
export async function openHome(page) {
  const response = await page.goto(baseUrl(), { waitUntil: 'domcontentloaded' });
  await dismissCookies(page);
  return response;
}

// Steps "Navigate to capital.com", "Select <license> license", "Select <language> language":
// open the home page of the locale, e.g. /en-gb. Used for every combination.
export async function openLocaleHome(page, locale) {
  if (!locale) throw new SiteNotReadyError('No locale for this combination (config/sites.json).');
  await handlePopups(page);
  const response = await page.goto(`${baseUrl()}/${locale}`, { waitUntil: 'domcontentloaded' });
  await dismissCookies(page);
  return response;
}

// The cookie banner and the pop-ups can cover the page at any time.
// Playwright closes them before each action ("Reject all" / "Stay here" / "I Confirm").
// This is not a change of the steps.
const handled = new WeakSet();
const closedNotice = new WeakSet();

async function confirmNotice(page) {
  const button = LOCATORS.importantNotice(page);
  if (!(await button.isVisible().catch(() => false))) return;
  await button.click({ timeout: 5_000 }).catch(() => {});
  closedNotice.add(page);
}

// Notes for Comments about pop-ups that were closed on this page.
export function popupNotes(page) {
  return closedNotice.has(page) ? ['closed the "Important Notice" pop-up (I Confirm) before the steps'] : [];
}

export async function handlePopups(page) {
  if (handled.has(page)) return;
  handled.add(page);
  await page.addLocatorHandler(
    LOCATORS.importantNotice(page),
    () => confirmNotice(page),
    { noWaitAfter: true },
  );
  await page.addLocatorHandler(
    LOCATORS.locationStay(page),
    (button) => button.click({ timeout: 5_000 }).catch(() => {}),
    { noWaitAfter: true },
  );
  // The location pop-up can appear a moment later and its overlay covers the
  // cookie banner: close it first, then "Reject all". Try a few times, never throw.
  await page.addLocatorHandler(
    LOCATORS.cookieReject(page),
    async (button) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (page.isClosed()) return; // the test is over
        await confirmNotice(page); // its overlay covers the cookie banner too
        const stay = LOCATORS.locationStay(page);
        if (await stay.isVisible().catch(() => false)) await stay.click({ timeout: 5_000 }).catch(() => {});
        try {
          await button.click({ timeout: 4_000 });
          return;
        } catch {
          // plain timer: page.waitForTimeout() throws when the page is closed
          await new Promise((resolve) => setTimeout(resolve, 1_000));
        }
      }
    },
    { noWaitAfter: true },
  );
}

// Close the cookie banner (and the pop-ups, which cover it) if shown.
export async function dismissCookies(page) {
  await confirmNotice(page);
  let closed = false;
  for (const name of ['locationStay', 'cookieReject']) {
    const button = LOCATORS[name](page);
    try {
      await button.waitFor({ state: 'visible', timeout: 5_000 });
      await button.click({ timeout: 5_000 });
      closed = true;
    } catch {
      // not shown
    }
  }
  return closed;
}

// Is there a header menu link to hrefPath on this locale? (Some locales have fewer items.)
export async function hasMenuLink(page, hrefPath) {
  return (await page.locator(`header nav a[href$="${hrefPath}"]`).count()) > 0;
}

// Hover the header menu section that has the link hrefPath, e.g. "/help" (About).
export async function hoverMenuSection(page, hrefPath) {
  await need('menuSection')(page, hrefPath).hover();
}

// Click a menu link by its href path without the locale prefix, e.g. "/markets/forex".
// The site changes pages on the client side, so wait for the new URL.
// The section is hovered again first, because the menu closes when the mouse moves.
export async function clickMenuLink(page, hrefPath) {
  await need('menuSection')(page, hrefPath).hover();
  const link = need('menuLinkByPath')(page, hrefPath);
  await link.waitFor({ state: 'visible' });
  await link.click();
  await page.waitForURL((url) => url.pathname.endsWith(hrefPath), { timeout: 30_000 });
  await page.waitForLoadState('domcontentloaded');
}

export async function openBurgerMenu(page) {
  await need('burgerButton')(page).click();
}

// "/en-gb/markets/forex" -> "en-gb"; "" if the URL has no locale prefix.
export function localeFromUrl(url) {
  try {
    const match = new URL(url).pathname.match(/^\/([a-z]{2}-[a-z]{2,4})(?=\/|$)/i);
    return match ? match[1].toLowerCase() : '';
  } catch {
    return '';
  }
}

export function currentLocale(page) {
  return localeFromUrl(page.url());
}

// "/en-gb/markets/forex" -> "/markets/forex"
export function pathWithoutLocale(url) {
  const pathname = new URL(url, baseUrl()).pathname;
  return pathname.replace(/^\/[a-z]{2}-[a-z]{2,4}(?=\/|$)/i, '') || '/';
}
