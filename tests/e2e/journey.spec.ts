// The main journey in a real browser: first-run setup → supplier submits → item manager approves →
// procurement sees the re-costed product and its explanation. Also checks keyboard use and a phone screen.
import { test, expect, type Page } from '@playwright/test'

const DEMO = 'Demo-Sample-2026!'
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

test.beforeAll(async ({ request }) => {
  // wait until the start-up import of the legacy files has finished
  for (let i = 0; i < 100; i++) {
    const h = await (await request.get('/api/health')).json()
    if (h.legacyImport && h.legacyImport.status !== 'running') return
    await new Promise(r => setTimeout(r, 300))
  }
})

async function signIn(page: Page, email: string, password = DEMO) {
  await page.goto('/login')
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}
async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login$/)
}

test('setup, submit, approve, explain', async ({ page }) => {
  // 1. first-run setup (server mode: setup token)
  await page.goto('/')
  await expect(page).toHaveURL(/\/setup$/)
  await page.getByLabel(/^Setup token/).fill('e2e-setup-token-0123456789')
  await page.getByLabel('Name').fill('E2E Owner')
  await page.getByLabel('E-mail').fill('owner@e2e.test')
  await page.getByLabel(/^Password \(/).fill('Silver-Maple-Route-2026')
  await page.getByLabel('Password again').fill('Silver-Maple-Route-2026')
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await expect(page).toHaveURL(/\/admin$/, { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible()
  await expect(page.getByText('Intact')).toBeVisible()
  await signOut(page)

  // 2. supplier submits a new price (keyboard only for the form)
  await signIn(page, 'harmoni@demo.test')
  await expect(page.getByRole('heading', { name: /My prices/ })).toBeVisible()
  await page.getByLabel('Item').selectOption('100009')
  await page.getByLabel('Effective from').fill(today())
  await page.getByRole('textbox', { name: 'New price' }).fill('14.10')
  await page.getByLabel('Reason type').selectOption('metal')
  await page.getByLabel(/^Reason \(/).fill('Stainless steel 304 coil price up 9% since October')
  await page.getByLabel(/^Reason \(/).press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status')).toContainText('sent to the item manager')
  await expect(page.getByRole('table', { name: 'Your submission history' })).toContainText('pending')
  await signOut(page)

  // 3. item manager approves
  await signIn(page, 'itemmanager@demo.test')
  await expect(page.getByRole('heading', { name: 'Price approvals' })).toBeVisible()
  const card = page.getByRole('article').filter({ hasText: '100009' })
  await expect(card).toContainText('+9.9%')
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('status')).toContainText('approved')
  await signOut(page)

  // 4. procurement sees the new cost and the explanation (no AI key here: the program's answer)
  await signIn(page, 'procurement@demo.test')
  await expect(page.getByRole('heading', { name: 'Product costs' })).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: '200001' })
  await expect(row).toContainText('61.9180')
  await row.getByRole('link', { name: '200001' }).click()
  await expect(page.getByText('from submissions')).toBeVisible()
  await page.getByRole('button', { name: 'Explain this change' }).click()
  await expect(page.getByText(/program's own answer/)).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('table', { name: 'Every supplier reason with its source' })).toContainText('Stainless steel 304 coil')
})

test('a supplier cannot open other roles\' pages', async ({ page }) => {
  await signIn(page, 'taipei@demo.test')
  await expect(page).toHaveURL(/\/supplier$/)
  await page.goto('/products')
  await expect(page).toHaveURL(/\/supplier$/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/supplier$/)
})

test('works on a phone-sized screen without sideways scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await signIn(page, 'dongguan@demo.test')
  await expect(page.getByRole('heading', { name: /My prices/ })).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})
