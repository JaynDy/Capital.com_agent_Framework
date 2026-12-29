/*
 * Team: {{TEAM}}
 * №: {{NUM}}
 * ID: {{ID}}
 * Licenses in the report: {{LICENSES}}   (raw: {{RAW_LICENSES}})
 *
 * Title:
{{TITLE}}
 *
 * Steps (original):
{{STEPS}}
 *
 * Expected Result:
{{EXPECTED}}
 *
 * Actual Result (how the bug looked):
{{ACTUAL}}
 */

import { expect } from '@playwright/test';
import { defineRetest } from '../../src/retest.js';
import { expectLocale, responseStatus } from '../../src/checks.js';
import { openLocaleHome } from '../../src/site.js';

defineRetest(
  {
    team: '{{TEAM}}',
    num: '{{NUM}}',
    id: {{ID_JSON}},
    // Main run = the example from the steps. Check it against the report.
    // Several main languages: { license, languages: [...] }; each is its own combination.
    main: {{MAIN}},
    // Differences between the report and the site, e.g. 'Step 8: the block name is "..."'.
    clarifications: [],
    // Remove this line when the steps below are written.
    draft: 'spec is not written yet',
    // If the steps cannot be done without guessing, use instead:
    // unclear: 'Step 5: the block "..." is not described, Expected Result gives no check',
  },
  async ({ page, combo, step, check, notAvailable, record }) => {
    // Rules:
    // - license + language = combo.locale: open it with openLocaleHome(page, combo.locale)
    //   (no license / language / country selection in the site UI);
    // - follow the report steps in order, one step() per report step;
    // - the last step is check(): its assertion comes from Expected Result;
    // - call notAvailable('reason') if the page / block / link does not exist here;
    // - record({ finalUrl, httpStatus, note, page }) to save facts for coverage.csv.

{{STEP_STUBS}}

    // await check(N, 'Expected: ...', async () => {
    //   await expect(...).toBeVisible();
    // });
  },
);
