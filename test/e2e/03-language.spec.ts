import { test, expect } from '@playwright/test'

import { accounts, signIn, t, RAW_KEY_LEAK } from './helpers'

/**
 * Thai-only routing contract: the anonymous root lands on the Thai login
 * screen, legacy `/en` links redirect to the Thai route, and no language
 * selector renders anywhere — the Shell nav carries the complete Thai copy
 * with no raw keys.
 */
test.describe('Thai-only locale lock', () => {
  test.setTimeout(180000)

  test('root and legacy /en land on Thai, no selector, Thai nav complete', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/th\/login$/)
    await expect(page.locator('#ppga-locale-selector')).toHaveCount(0)

    await page.goto('/en/login')
    await expect(page).toHaveURL(/\/th\/login$/)
    await expect(page.locator('#ppga-locale-selector')).toHaveCount(0)

    const learner = accounts.learners.th
    await signIn(page, 'th', learner, '')
    await expect(page.locator('#ppga-locale-selector')).toHaveCount(0)

    await page.goto('/th/course')
    const text = await page.locator('body').textContent()
    expect(RAW_KEY_LEAK.exec(text ?? '')).toBeFalsy()

    const nav = page.getByRole('navigation', { name: t(['shell', 'navLabel'], 'th') })
    for (const key of ['home', 'course', 'badges', 'leaderboard', 'profile'] as string[]) {
      await expect(nav.getByRole('link', { name: t(['nav', key], 'th'), exact: true })).toBeVisible()
    }
    const navText = await page.locator('body').textContent()
    expect(RAW_KEY_LEAK.exec(navText ?? '')).toBeFalsy()
  })
})
