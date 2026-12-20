import { test, expect } from '@playwright/test'

import {
  accounts,
  dbQuery,
  fillInstrument,
  pretestAnswerKey,
  signIn,
  submitForm,
  submitPreTest,
} from './helpers'

/**
 * Phase 0 LEARN-01 (Pre-Test submit + gate-cookie lifecycle) browser
 * regressions, against the REAL app + REAL database. Uses Learner Two
 * (untouched by 01-journey) and resets that learner's gate state via the
 * documented DB seam before each test so the spec is self-contained.
 */
const LEARNER_TWO = '64110002'
const LEARNER_TWO_UUID = '64110002-0002-0002-0002-000200020002'

/** Reset Learner Two's gate fixture to the seeded fresh-learner baseline. */
function resetLearnerGate() {
  dbQuery(`
    delete from public.ppg_pretest_responses where learner_id = '${LEARNER_TWO_UUID}';
    update public.ppg_profiles
       set consent = false,
           prettest_unlocked_override = false,
           must_change_password = false,
           session_revoked_at = null
     where id = '${LEARNER_TWO_UUID}';
  `)
}

async function adminSetConsent(
  admin: import('@playwright/test').Page,
  consent: 'true' | 'false',
) {
  await admin.goto('/admin/users')
  await admin.locator('#admin_consent_target_id').fill(LEARNER_TWO_UUID)
  await admin.locator('#admin_consent_flag').selectOption(consent)
  await submitForm(admin, '[data-ppg-admin-form=consent]', '/api/admin/consent', true)
}

async function adminSetOverride(admin: import('@playwright/test').Page) {
  await admin.goto('/admin/users')
  await admin.locator('#admin_override_target_id').fill(LEARNER_TWO_UUID)
  await submitForm(admin, '[data-ppg-admin-form=override]', '/api/admin/override', true)
}

test.describe('Phase 0 LEARN-01 Pre-Test gate lifecycle', () => {
  test.setTimeout(240000)

  test('fresh learner submits once, lands on /course, and stale gate cookies never re-gate', async ({ page }) => {
    resetLearnerGate()
    await signIn(page, 'th', LEARNER_TWO, '')
    await expect(page).toHaveURL(/\/$/)

    // Fresh learner without consent cannot reach the Pre-Test.
    await page.goto('/pre-test')
    await expect(page).toHaveURL(/\/$/)

    // Admin records consent; the learner's NEXT request sees it without a
    // re-login (middleware reads the DB gate state, not the login cookie).
    const adminCtx = await page.context().browser()!.newContext()
    const admin = await adminCtx.newPage()
    await signIn(admin, 'th', accounts.admin, '')
    await adminSetConsent(admin, 'true')

    await page.goto('/pre-test')
    await expect(page.locator('input[name="item_1"]').first()).toBeVisible()
    await expect(page.locator('input[name="item_50"]').first()).toBeVisible()

    // Valid submit answers with a 303 to /course; no re-login.
    await fillInstrument(page, 'prettest', 50, pretestAnswerKey(), 'instrument-radio')
    expect(await submitPreTest(page)).toBe(303)
    await expect(page).toHaveURL(/\/course$/)
    await expect(page.locator('[data-ppg-stage-module]')).toHaveCount(9)

    // Simulate the old 24h gate cookie expiring while the 7-day session lives:
    // clear every gate cookie and hit /course again. The DB says submitted, so
    // the course must still open (no /pre-test re-gate).
    for (const name of ['ppga_pretest_submitted', 'ppga_consent', 'ppga_pretest_unlocked'])
      await page.context().clearCookies({ name })
    await page.goto('/course')
    await expect(page).toHaveURL(/\/course$/)
    await expect(page.locator('[data-ppg-stage-module]')).toHaveCount(9)

    // An admin consent revocation also lands on the very next request.
    await adminSetConsent(admin, 'false')
    await page.goto('/pre-test')
    await expect(page).toHaveURL(/\/$/)
    await adminCtx.close()
  })

  test('admin override opens the course on the next request without re-login or submit', async ({ page }) => {
    resetLearnerGate()
    await signIn(page, 'th', LEARNER_TWO, '')
    await expect(page).toHaveURL(/\/$/)

    const adminCtx = await page.context().browser()!.newContext()
    const admin = await adminCtx.newPage()
    await signIn(admin, 'th', accounts.admin, '')
    await adminSetConsent(admin, 'true')

    // Consented but un-submitted and un-overridden: /course still redirects
    // to the Pre-Test on the learner's next request (no re-login).
    await page.goto('/course')
    await expect(page).toHaveURL(/\/pre-test$/)

    // Admin override takes effect on the next request, even though the
    // learner's login cookies never carried an override flag.
    await adminSetOverride(admin)
    await page.goto('/course')
    await expect(page).toHaveURL(/\/course$/)
    await expect(page.locator('[data-ppg-stage-module]')).toHaveCount(9)
    await adminCtx.close()
  })
})
