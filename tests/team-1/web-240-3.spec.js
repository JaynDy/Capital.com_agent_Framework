/*
 * Team: 1
 * №: 3
 * ID: Web 240
 * Licenses in the report: CySEC, SCB, ASIC, CMA   (raw: "CMA\nCYSEC\nSCB\nASIC")
 *
 * Title:
 *   Link [Yahoo Finance UK] leads to a page with message "That page can't be found" when EN language and CMA, ASIC, SCB or CYSEC license are selected
 *
 * Steps (original):
 *   1. Navigate to capital.com
 *   2 Select CMA, ASIC, SCB or CYSEC licence (eg. CMA)
 *   3. Select EN language
 *   4. Hover over menu section [Markets]
 *   5. Click on the menu item [Market analysis]
 *   6. Click the Search button
 *   7. Enter name of the article "Rolls-Royce share price forecast: third- party price target" (11.03.2025. page 26) and click
 *   8. Scroll down to the block "Rolls-Royce share price prediction"
 *   9. Click on the link [Yahoo Finance UK]
 *   10. (if available) Click the "Accept all" or "Reject all" buttons on the "Yahoo" pop-up
 *
 * Expected Result:
 *   The page with the article is opened
 *
 * Actual Result (how the bug looked):
 *   The page is opened with error 404 and message "That page can't be found" or blank page is opened
 */

import { expect } from '@playwright/test';
import { defineRetest } from '../../src/retest.js';
import { expectLocale, responseStatus } from '../../src/checks.js';
import { openLocaleHome, hasMenuLink, hoverMenuSection, clickMenuLink } from '../../src/site.js';

defineRetest(
  {
    team: '1',
    num: '3',
    id: 'Web 240',
    // Main run = "Select CMA, ASIC, SCB or CYSEC licence (eg. CMA)" + "Select EN language".
    main: { license: 'CMA', language: 'EN' },
    clarifications: [],
  },
  async ({ page, combo, step, check, notAvailable, record }) => {
    await step(1, 'Navigate to capital.com', async () => {
      const response = await openLocaleHome(page, combo.locale);
      record({ httpStatus: responseStatus(response) });
    });

    await step(2, `Select ${combo.license} licence`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(3, `Select ${combo.language} language`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(4, 'Hover over menu section [Markets]', async () => {
      if (!(await hasMenuLink(page, '/analysis'))) notAvailable('the menu has no [Market analysis] item on this locale');
      await hoverMenuSection(page, '/analysis');
    });

    await step(5, 'Click on the menu item [Market analysis]', async () => {
      await clickMenuLink(page, '/analysis');
      await page.waitForTimeout(2_000); // the page builds its blocks on the client side
    });

    await step(6, 'Click the Search button', async () => {
      // Any search control on the page: input, button or element with "search" in
      // its type, data-type, class, id or aria-label (language independent).
      const search = page.locator(
        'input[type="search"], [data-type*="search" i], [class*="search" i], [id*="search" i], [aria-label*="search" i]',
      );
      const visible = await search.evaluateAll((els) => els.filter((e) => e.offsetWidth || e.offsetHeight).length);
      record({ finalUrl: page.url() });
      if (!visible) {
        const pages = await page.locator('a[href*="page="]').count();
        notAvailable(
          `Step 6: there is no Search button on the Market analysis page${pages ? '' : ', and no paginator'}, so the article cannot be found by the steps`,
        );
      }
      // A search control exists: steps 7-10 were not discovered yet.
      throw new Error('Step 6: a search control exists, steps 7-10 need site discovery');
    });

    await check(10, 'Expected: the page with the article is opened', async () => {
      expect(false, 'not reached').toBe(true);
    });
  },
);
