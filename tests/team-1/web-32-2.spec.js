/*
 * Team: 1
 * №: 2
 * ID: Web 32
 * Licenses in the report: CySEC, SCB   (raw: "SCB, CySEC ")
 *
 * Title:
 *   The link [(FY) 2020] leads to page with text "Page www.iairgroup.com was not found" in block "IAG - GBP Company profile" when selected CMA, SCB or CySEC licenses
 *
 * Steps (original):
 *   1. Navigate to capital.com
 *   2. Select CMA, SCB, CySEC licenses (e.g.SCB)
 *   3. Select language EN
 *   4. Hover over to menu section [Markets]
 *   5. Click to menu item [Shares]
 *   6. Scroll page down to the "Shares and ETF markets" block
 *   7. Entry to field "Search":  "IAG"
 *   8. Select search result:  "International Consolidated Airlines Group SA - GBP - IAG CFD"
 *   9. Scroll page down to the paragraph "However, the COVID-19....."
 *   10. Click to link [(FY) 2020]
 *
 * Expected Result:
 *   The link [(FY) 2020] leads to page with .pdf document
 *   OR
 *   After clicking on the link [(FY) 2020], a PDF file was downloaded.
 *
 * Actual Result (how the bug looked):
 *   The link [(FY) 2020] leads to page with text "Page www.iairgroup.com was not found"
 *   OR
 *   After clicking on the link [(FY) 2020] a PDF file was downloaded, but it is empty
 *   OR
 *   The modal window with message "The file “interim-management-report-for-full-year-to-december-31-2020.pdf” could not be opened because it is empty."  is opened
 */

import { expect } from '@playwright/test';
import { defineRetest } from '../../src/retest.js';
import { expectLocale, responseStatus } from '../../src/checks.js';
import { openLocaleHome, hasMenuLink, hoverMenuSection, clickMenuLink } from '../../src/site.js';

// The [(FY) 2020] link (found on the site 2026-12-29): href of the IAG report PDF.
const PDF_PART = 'interim-management-report-for-full-year-to-december-31-2020';

defineRetest(
  {
    team: '1',
    num: '2',
    id: 'Web 32',
    // Main run = "Select CMA, SCB, CySEC licenses (e.g.SCB)" + "Select language EN".
    main: { license: 'SCB', language: 'EN' },
    clarifications: [
      'Step 8: the search result is "IAG - International Consolidated Airlines Group SA - GBP" (share), not "International Consolidated Airlines Group SA - GBP - IAG CFD"',
      'Title says CMA, SCB, CySEC, the License column says SCB, CySEC',
    ],
  },
  async ({ page, combo, step, check, notAvailable, record }) => {
    let pdf = null; // { url, status, contentType, length, download }

    await step(1, 'Navigate to capital.com', async () => {
      const response = await openLocaleHome(page, combo.locale);
      record({ httpStatus: responseStatus(response) });
    });

    await step(2, `Select ${combo.license} license`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(3, `Select language ${combo.language}`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(4, 'Hover over to menu section [Markets]', async () => {
      if (!(await hasMenuLink(page, '/markets/shares'))) notAvailable('the menu has no [Shares] item on this locale');
      await hoverMenuSection(page, '/markets/shares');
    });

    await step(5, 'Click to menu item [Shares]', async () => {
      await clickMenuLink(page, '/markets/shares');
    });

    const search = page.locator('#marketlist_search');

    await step(6, 'Scroll page down to the "Shares and ETF markets" block', async () => {
      if (!(await search.count())) notAvailable('no search field in the "Shares and ETF markets" block');
      await search.scrollIntoViewIfNeeded();
    });

    await step(7, 'Entry to field "Search": "IAG"', async () => {
      await search.click();
      await search.pressSequentially('IAG', { delay: 120 });
    });

    await step(8, 'Select search result: "International Consolidated Airlines Group SA - GBP - IAG CFD"', async () => {
      const option = page
        .locator('[role="button"]')
        .filter({ has: page.locator('strong', { hasText: /^IAG$/ }) })
        .filter({ hasText: 'International Consolidated Airlines Group SA - GBP' })
        .first();
      try {
        await option.waitFor({ state: 'visible', timeout: 15_000 });
      } catch {
        notAvailable('IAG (International Consolidated Airlines Group SA - GBP) is not in the search results');
      }
      await option.click();
      await page.waitForURL((u) => !u.pathname.endsWith('/markets/shares'), { timeout: 30_000 });
      await page.waitForLoadState('domcontentloaded');
    });

    const link = page.locator(`a[href*="${PDF_PART}"]`).first();

    await step(9, 'Scroll page down to the paragraph "However, the COVID-19....."', async () => {
      try {
        await link.waitFor({ state: 'attached', timeout: 15_000 });
      } catch {
        notAvailable('the paragraph with the [(FY) 2020] link is not on the IAG page');
      }
      await link.scrollIntoViewIfNeeded();
    });

    await step(10, 'Click to link [(FY) 2020]', async () => {
      const href = await link.getAttribute('href');
      const context = page.context();
      const seen = [];
      // Only the document itself (not analytics requests that have the link in their query).
      const onResponse = (r) => {
        const url = new URL(r.url());
        if (url.hostname.endsWith('iairgroup.com') && url.pathname.includes(PDF_PART)) seen.push(r);
      };
      context.on('response', onResponse);
      const popupPromise = context.waitForEvent('page', { timeout: 15_000 }).catch(() => null);
      await link.click();
      const popup = await popupPromise;
      let download = '';
      if (popup) {
        // A PDF can come as a download: note it, but do not save or open it.
        popup.on('download', async (d) => {
          download = d.suggestedFilename();
          await d.cancel().catch(() => {});
        });
        await popup.waitForLoadState('domcontentloaded', { timeout: 45_000 }).catch(() => {});
        await popup.waitForTimeout(3_000);
      }
      context.off('response', onResponse);
      const response = seen.at(-1);
      const headers = response ? await response.allHeaders() : {};
      pdf = {
        href,
        url: response?.url() ?? popup?.url() ?? href,
        status: response?.status() ?? '',
        contentType: headers['content-type'] ?? '',
        length: headers['content-length'] ?? '',
        download,
        newTab: Boolean(popup),
      };
      if (popup) record({ page: popup });
      record({
        finalUrl: pdf.url,
        httpStatus: pdf.status,
        note: `(FY) 2020 link ${pdf.newTab ? 'opens a new tab' : 'opens in the same tab'}: HTTP ${pdf.status || 'none'}${
          pdf.contentType ? `, ${pdf.contentType}` : ''
        }${pdf.length ? `, ${pdf.length} bytes` : ''}${download ? `, download "${download}"` : ''}`,
      });
    });

    await check(10, 'Expected: the link leads to a page with a .pdf document (or a PDF file is downloaded)', async () => {
      expect(pdf.status, `HTTP status of ${pdf.url}`).toBe(200);
      expect(pdf.contentType, 'content type').toMatch(/pdf/i);
      expect(pdf.length, 'the PDF is not empty').not.toBe('0');
    });
  },
);
