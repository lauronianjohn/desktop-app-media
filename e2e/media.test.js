import { test, expect } from '@playwright/test'
import { launchApp, fastLogin } from './helpers/app.js'

let app
let page

test.beforeAll(async () => {
  const launched = await launchApp()
  app = launched.app
  page = launched.page
  await fastLogin(page)
  await page.evaluate(() => { window.location.hash = '#/media' })
  await page.waitForFunction(() => window.location.hash === '#/media', { timeout: 15000 })
})

test.afterAll(async () => {
  await app.close()
})

async function waitForHash(p, hash, timeout = 10000) {
  await p.waitForFunction((h) => window.location.hash === h, hash, { timeout })
}

// ─── Page structure ───────────────────────────────────────────────────────────

test('media page - shows "Media" page title', async () => {
  await expect(page.locator('h1').first()).toContainText('Media')
})

test('media page - shows "Add Media" button', async () => {
  await expect(page.locator('button', { hasText: 'Add Media' })).toBeVisible()
})

test('media page - shows search bar in the header', async () => {
  await expect(page.locator('input[placeholder*="Search"]').first()).toBeVisible()
})

test('media page - shows the A-Z letter filter bar', async () => {
  await expect(page.locator('button', { hasText: 'A' }).first()).toBeVisible()
  await expect(page.locator('button', { hasText: 'Z' }).first()).toBeVisible()
})

test('media page - shows "All" letter button', async () => {
  await expect(page.locator('button', { hasText: 'All' }).first()).toBeVisible()
})

test('media page - has right sidebar', async () => {
  const asides = page.locator('aside')
  expect(await asides.count()).toBeGreaterThanOrEqual(2)
})

test('media page - shows Filter button in sidebar', async () => {
  await expect(page.locator('button', { hasText: 'Filter' })).toBeVisible()
})

// ─── Add Media button ─────────────────────────────────────────────────────────

test('media page - clicking "Add Media" navigates to /media/add', async () => {
  await page.click('button:has-text("Add Media")')
  await waitForHash(page, '#/media/add')
  expect(page.url()).toContain('#/media/add')
  await page.goBack()
  await waitForHash(page, '#/media')
})

// ─── Letter filter ────────────────────────────────────────────────────────────

test('media page - clicking a letter button activates it', async () => {
  const btnB = page.locator('button', { hasText: /^B$/ }).first()
  await btnB.click()
  await page.waitForTimeout(300)
  const cls = await btnB.getAttribute('class')
  expect(cls).toMatch(/indigo|white/)
})

test('media page - clicking "All" resets the letter filter', async () => {
  const allBtn = page.locator('button', { hasText: /^All$/ }).first()
  await allBtn.click()
  await page.waitForTimeout(300)
  const cls = await allBtn.getAttribute('class')
  expect(cls).toMatch(/indigo|white/)
})

// ─── Search ───────────────────────────────────────────────────────────────────

test('media page - typing in search does not crash the page', async () => {
  const search = page.locator('input[placeholder*="Search"]').first()
  await search.fill('test movie')
  await page.waitForTimeout(600)
  await expect(page.locator('h1', { hasText: 'Media' })).toBeVisible()
  await search.fill('')
})

// ─── Filter modal ─────────────────────────────────────────────────────────────

test('media page - clicking Filter opens the Filter modal', async () => {
  await page.click('button:has-text("Filter")')
  await expect(page.locator('[class*="fixed"][class*="inset"]').first()).toBeVisible({ timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
})

// ─── Add Media form ───────────────────────────────────────────────────────────

test('add media page - shows all form sections', async () => {
  await page.evaluate(() => { window.location.hash = '#/media/add' })
  await waitForHash(page, '#/media/add')

  await expect(page.locator('h1', { hasText: 'Add Media' })).toBeVisible()
  await expect(page.locator('h2', { hasText: 'Video Details' })).toBeVisible()
  await expect(page.locator('h2', { hasText: 'File Source' })).toBeVisible()
  await expect(page.locator('h2', { hasText: 'Scene Details' })).toBeVisible()
  await expect(page.locator('h2', { hasText: 'Studio Information' })).toBeVisible()
})

test('add media page - shows Full Video / Scene type toggle', async () => {
  await expect(page.locator('button', { hasText: 'Full Video' })).toBeVisible()
  await expect(page.locator('button', { hasText: 'Scene' })).toBeVisible()
})

test('add media page - selecting Scene shows parent and scene number fields', async () => {
  await page.click('button:has-text("Scene")')
  await expect(page.locator('label', { hasText: 'Parent Full Video' })).toBeVisible({ timeout: 3000 })
  await expect(page.locator('label', { hasText: 'Scene Number' })).toBeVisible()
  await page.click('button:has-text("Full Video")')
})

test('add media page - selecting Full Video hides parent video fields', async () => {
  await expect(page.locator('label', { hasText: 'Parent Full Video' })).not.toBeVisible()
})

test('add media page - shows Select Actresses panel', async () => {
  await expect(page.locator('h2', { hasText: 'Select Actresses' })).toBeVisible()
  await expect(page.locator('input[placeholder*="Search actresses"]')).toBeVisible()
})

test('add media page - actress search box works without crashing', async () => {
  await page.fill('input[placeholder*="Search actresses"]', 'alice')
  await page.waitForTimeout(400)
  await expect(page.locator('input[placeholder*="Search actresses"]')).toBeVisible()
  await page.fill('input[placeholder*="Search actresses"]', '')
})

test('add media page - Save Media button is visible', async () => {
  await expect(page.locator('button', { hasText: 'Save Media' })).toBeVisible()
})

test('add media page - shows error when saving without title', async () => {
  await page.locator('input[placeholder*="Video title"]').fill('')
  await page.click('button:has-text("Save Media")')
  await expect(page.locator('text=/Title is required/i')).toBeVisible({ timeout: 5000 })
})

test('add media page - Cancel returns to Media page', async () => {
  await page.locator('button[title="Cancel"]').click()
  await waitForHash(page, '#/media')
  expect(page.url()).toContain('#/media')
})
