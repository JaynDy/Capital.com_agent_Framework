/*
 * Team: 1
 * №: 1
 * ID: Web 380
 * Licenses in the report: CySEC, CMA   (raw: "CMA, CYSEC")
 *
 * Title:
 *   Unable to access the site in the block “How can we help?” when clicking on the link  “More” (in the blocks “My account”, “Deposits and withdrawals”, “Platforms and charts”, “Trading”, “Updates”) on CMA, CYSEC lisences.
 *
 * Steps (original):
 *   1. Navigate to Capital.com
 *   2. Select CMA or CYSEC license (UAE)
 *   3. Select EN language
 *   3. Hover over menu section [About]
 *   4. Click the menu item [Help centre] of the menu title [Help]
 *   5. Click the link [Learn more] in block "My account"
 *   6. Scroll down to the "Social media" block
 *   7. Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]
 *   8. Click the link [Learn more] in block "Deposits and withdrawals"
 *   9. Scroll down to the "Social media" block
 *   10. Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]
 *   11. Click the link [Learn more] in block "Platforms and charts"
 *   12. Scroll down to the "Social media" block
 *   13. Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]
 *   14. Click the link [Learn more] in block "Trading"
 *   15. Scroll down to the "Social media" block
 *   16. Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]
 *   17. Click the link [Learn more] in block "Updates"
 *   18. Scroll down to the "Social media" block
 *   19. Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]
 *
 * Expected Result:
 *   The pages:
 *   https://www.facebook.com/capitalcom/
 *   https://x.com/capitalcom
 *   https://www.youtube.com/channel/UCn65Ma-zHYgnr56LPAwWDTw
 *   https://www.linkedin.com/company/capital.com
 *   https://www.instagram.com/accounts/login/?next=%2Faccounts%2Flogout%2F
 *   are opened
 *
 * Actual Result (how the bug looked):
 *   The pages:
 *   https://www.facebook.com/capitalcom/
 *   https://x.com/capitalcom
 *   https://www.youtube.com/channel/UCn65Ma-zHYgnr56LPAwWDTw
 *   https://www.linkedin.com/company/capital.com
 *   https://www.instagram.com/accounts/login/?next=%2Faccounts%2Flogout%2F
 *   aren't opened
 */

import { expect } from '@playwright/test';
import { defineRetest } from '../../src/retest.js';
import { expectLocale, responseStatus } from '../../src/checks.js';
import { openLocaleHome, hasMenuLink, hoverMenuSection, clickMenuLink, handlePopups } from '../../src/site.js';

// Expected host for each social button (Expected Result: facebook.com/capitalcom,
// x.com/capitalcom, youtube.com/channel/..., linkedin.com/company/capital.com,
// instagram.com/accounts/login/...).
const SOCIAL = [
  { name: 'Facebook', match: /facebook/i, hosts: ['facebook.com'] },
  { name: 'Twitter', match: /twitter|x\.com/i, hosts: ['x.com', 'twitter.com'] },
  { name: 'YouTube', match: /youtube/i, hosts: ['youtube.com'] },
  { name: 'LinkedIn', match: /linkedin/i, hosts: ['linkedin.com'] },
  { name: 'Instagram', match: /instagram/i, hosts: ['instagram.com'] },
];

const hostOk = (url, hosts) => {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return hosts.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

// Step "Alternate click the buttons [Facebook] ... [Instagram]" on one help page.
// Returns [{ name, href, opened, ok }]. Each new tab is closed right after its URL is known.
async function clickSocialButtons(helpPage) {
  const results = [];
  for (const social of SOCIAL) {
    const link = helpPage
      .locator('footer a, [role="contentinfo"] a')
      .filter({ hasText: social.match })
      .first();
    if (!(await link.count())) {
      results.push({ name: social.name, href: '', opened: 'button not found', ok: false });
      continue;
    }
    const href = (await link.getAttribute('href')) ?? '';
    const popupPromise = helpPage.context().waitForEvent('page', { timeout: 10_000 }).catch(() => null);
    const before = helpPage.url();
    await link.click();
    const popup = await popupPromise;
    let opened;
    if (popup) {
      await popup.waitForURL((u) => u.href !== 'about:blank', { waitUntil: 'commit', timeout: 30_000 }).catch(() => {});
      opened = popup.url();
      await popup.close().catch(() => {});
    } else {
      await helpPage.waitForTimeout(2_000);
      opened = helpPage.url();
      if (opened !== before) await helpPage.goBack().catch(() => {});
    }
    results.push({ name: social.name, href, opened, ok: hostOk(opened, social.hosts) });
    await helpPage.waitForTimeout(500); // normal user pace
  }
  return results;
}

defineRetest(
  {
    team: '1',
    num: '1',
    id: 'Web 380',
    // Main run = "Select CMA or CYSEC license (UAE)" + "Select EN language".
    main: { license: 'CMA', language: 'EN' },
    clarifications: [
      'Steps: number 3 is used twice',
      'Title says link "More", steps say "Learn more"',
    ],
  },
  async ({ page, combo, step, check, notAvailable, record }) => {
    const blocks = []; // { index, title, url, socials }
    let helpCentre;

    await step(1, 'Navigate to Capital.com', async () => {
      const response = await openLocaleHome(page, combo.locale);
      record({ httpStatus: responseStatus(response) });
    });

    await step(2, `Select ${combo.license} license`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(3, `Select ${combo.language} language`, async () => {
      expectLocale(page, combo.locale);
    });

    await step(3, 'Hover over menu section [About]', async () => {
      if (!(await hasMenuLink(page, '/help'))) notAvailable('the menu has no [Help centre] item on this locale');
      await hoverMenuSection(page, '/help');
    });

    await step(4, 'Click the menu item [Help centre] of the menu title [Help]', async () => {
      await clickMenuLink(page, '/help');
      helpCentre = page.url();
    });

    // The 5 blocks of "How can we help?" link to the help site categories, in this order:
    // My account, Deposits and withdrawals, Platforms and charts, Trading, Updates.
    const learnMore = page.locator('a[href*="/hc/"][href*="/categories/"]');
    const names = ['My account', 'Deposits and withdrawals', 'Platforms and charts', 'Trading', 'Updates'];

    for (let i = 0; i < 5; i++) {
      const base = 5 + i * 3;
      let helpPage;

      await step(base, `Click the link [Learn more] in block "${names[i]}"`, async () => {
        const count = await learnMore.count();
        if (count < 5) notAvailable(`Help centre has ${count} help site "Learn more" links, not 5`);
        const link = learnMore.nth(i);
        const title = (await link.locator('xpath=..').locator('h3').first().textContent().catch(() => '')) ?? '';
        const popupPromise = page.context().waitForEvent('page', { timeout: 15_000 });
        await link.click();
        helpPage = await popupPromise;
        await handlePopups(helpPage);
        await helpPage.waitForLoadState('domcontentloaded');
        blocks.push({ index: i, title: title.trim(), url: helpPage.url(), socials: [] });
      });

      await step(base + 1, 'Scroll down to the "Social media" block', async () => {
        const social = helpPage.locator('footer a, [role="contentinfo"] a').filter({ hasText: /facebook|twitter|youtube|linkedin|instagram/i });
        await social.first().scrollIntoViewIfNeeded({ timeout: 15_000 });
      });

      await step(base + 2, 'Alternate click the buttons [Facebook], [Twitter], [YouTube], [Linkedin], [Instagram]', async () => {
        blocks[i].socials = await clickSocialButtons(helpPage);
      });

      // Keep the last help page open for the screenshot.
      if (i < 4) await helpPage.close();
      else record({ page: helpPage });
    }

    await check(19, 'Expected: Facebook, X, YouTube, LinkedIn and Instagram pages are opened', async () => {
      const bad = [];
      for (const block of blocks) {
        const wrong = block.socials.filter((s) => !s.ok);
        if (wrong.length) {
          const host = new URL(block.url).hostname;
          bad.push(
            `${block.title || names[block.index]} (${host}): ${wrong
              .map((s) => `${s.name} href="${s.href}" opened ${s.opened}`)
              .join(', ')}`,
          );
        }
      }
      const total = blocks.reduce((n, b) => n + b.socials.length, 0);
      const wrongCount = blocks.reduce((n, b) => n + b.socials.filter((s) => !s.ok).length, 0);
      const hosts = [...new Set(blocks.map((b) => new URL(b.url).hostname))].join(', ');
      const wrongAll = blocks.flatMap((b) => b.socials.filter((s) => !s.ok));
      const why = wrongAll.every((s) => !s.href)
        ? 'the buttons have an empty href, a new tab opens the same help page'
        : 'see the opened URLs';
      record({
        finalUrl: blocks.at(-1)?.url ?? helpCentre,
        note: wrongCount
          ? `${wrongCount} of ${total} social buttons on ${hosts} do not open the social page (${why})`
          : `all ${total} social buttons on ${hosts} open the social pages`,
      });
      expect(bad, bad.join(' | ')).toEqual([]);
    });
  },
);
