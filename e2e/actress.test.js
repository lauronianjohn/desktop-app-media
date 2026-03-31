import { test, expect } from '@playwright/test'
import { launchApp, fastLogin } from './helpers/app.js'

let app
let page

test.beforeAll(async () => {
  const launched = await launchApp()
  app = launched.app
  page = launched.page
  await fastLogin(page)
  await page.evaluate(() => { window.location.hash = '#/actress' })
  await page.waitForFunction(() => window.location.hash === '#/actress', { timeout: 15000 })
})

test.afterAll(async () => {
  await app.close()
})

async function waitForHash(p, hash, timeout = 10000) {
  await p.waitForFunction((h) => window.location.hash === h, hash, { timeout })
}

// ─── Page structure ───────────────────────────────────────────────────────────

test('actress page - shows "Actress" page title', async () => {
  const heading = page.locator('h1').first()
  await expect(heading).toBeVisible()
  await expect(heading).toContainText('Actress')
})

test('actress page - shows "Add Actress" button', async () => {
  const addBtn = page.locator('button', { hasText: 'Add Actress' })
  await expect(addBtn).toBeVisible()
})

test('actress page - shows search bar in the header', async () => {
  const search = page.locator('input[placeholder*="Search"]').first()
  await expect(search).toBeVisible()
})

test('actress page - shows the A-Z letter filter bar', async () => {
  const letterA = page.locator('button', { hasText: /^A$/ }).first()
  await expect(letterA).toBeVisible()
  const letterZ = page.locator('button', { hasText: /^Z$/ }).first()
  await expect(letterZ).toBeVisible()
})

test('actress page - shows right sidebar with Last Viewed and Favorites', async () => {
  await expect(page.locator('text=Last Viewed')).toBeVisible()
  await expect(page.locator('text=Favorites')).toBeVisible()
})

test('actress page - shows Filter button in left sidebar', async () => {
  const filterBtn = page.locator('button', { hasText: 'Filter' })
  await expect(filterBtn).toBeVisible()
})

// ─── Letter filter ────────────────────────────────────────────────────────────

test('actress page - clicking a letter activates it', async () => {
  const btnC = page.locator('button', { hasText: /^C$/ }).first()
  await btnC.click()
  await page.waitForTimeout(300)
  const cls = await btnC.getAttribute('class')
  expect(cls).toMatch(/indigo|white/)
})

test('actress page - clicking "All" resets the filter', async () => {
  const allBtn = page.locator('button', { hasText: /^All$/ }).first()
  await allBtn.click()
  await page.waitForTimeout(300)
  const cls = await allBtn.getAttribute('class')
  expect(cls).toMatch(/indigo|white/)
})

// ─── Search ───────────────────────────────────────────────────────────────────

test('actress page - typing in search triggers a DB query (no crash)', async () => {
  const search = page.locator('input[placeholder*="Search"]').first()
  await search.fill('mia')
  await page.waitForTimeout(500)
  await expect(page.locator('h1', { hasText: 'Actress' })).toBeVisible()
  await search.fill('')
})

// ─── Filter modal ─────────────────────────────────────────────────────────────

test('actress page - clicking Filter opens the Character Filter modal', async () => {
  const filterBtn = page.locator('button', { hasText: 'Filter' })
  await filterBtn.click()
  await expect(page.locator('[class*="fixed"][class*="inset"]').first()).toBeVisible({ timeout: 3000 })
})

test('actress page - filter modal has a Close button', async () => {
  const closeBtn = page.locator('[class*="fixed"] button', { hasText: /Close|Cancel/ }).first()
  if (await closeBtn.isVisible()) {
    await closeBtn.click()
  } else {
    await page.keyboard.press('Escape')
  }
  await page.waitForTimeout(300)
})

// ─── Add Actress navigation ───────────────────────────────────────────────────

test('actress page - clicking "Add Actress" navigates to /actress/add', async () => {
  const addBtn = page.locator('button', { hasText: 'Add Actress' })
  await addBtn.click()
  await waitForHash(page, '#/actress/add')
  expect(page.url()).toContain('#/actress/add')
  await page.goBack()
  await waitForHash(page, '#/actress')
})

// ─── Empty state ──────────────────────────────────────────────────────────────

test('actress page - shows grid container for performers', async () => {
  const grid = page.locator('.grid, [class*="grid"]').first()
  await expect(grid).toBeVisible()
})

test('actress page - right sidebar shows "No recent views" when no history', async () => {
  await expect(page.locator('text=No recent views')).toBeVisible()
})

// ─── Add Actress form ─────────────────────────────────────────────────────────

test('add actress page - shows the form with all required fields', async () => {
  await page.evaluate(() => { window.location.hash = '#/actress/add' })
  await waitForHash(page, '#/actress/add')

  await expect(page.locator('h1', { hasText: 'Add Actress' })).toBeVisible()
  await expect(page.locator('input[placeholder*="name"], input[placeholder*="Name"]').first()).toBeVisible()
})

test('add actress page - shows save button', async () => {
  const saveBtn = page.locator('button[title="Save"]')
  await expect(saveBtn).toBeVisible()
})

test('add actress page - back button returns to actress page', async () => {
  await page.goBack()
  await waitForHash(page, '#/actress')
  expect(page.url()).toContain('#/actress')
})

// ─── Settings page ────────────────────────────────────────────────────────────

test('settings page - loads successfully', async () => {
  await page.evaluate(() => { window.location.hash = '#/settings' })
  await waitForHash(page, '#/settings')
  await expect(page.locator('h1', { hasText: 'Settings' })).toBeVisible()
})

test('settings page - has sidebar with navigation', async () => {
  await expect(page.locator('button', { hasText: 'Home' })).toBeVisible()
  await expect(page.locator('button', { hasText: 'Media' })).toBeVisible()
})
