import { test, expect } from '@playwright/test'
import { launchApp, fastLogin } from './helpers/app.js'

let app
let page

test.beforeAll(async () => {
  const launched = await launchApp()
  app = launched.app
  page = launched.page
  await fastLogin(page)
})

test.afterAll(async () => {
  await app.close()
})

// Helper: wait until the URL hash matches expected route
async function waitForHash(p, hash, timeout = 10000) {
  await p.waitForFunction(
    (h) => window.location.hash === h,
    hash,
    { timeout }
  )
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

test('sidebar - is visible after login', async () => {
  await expect(page.locator('aside').first()).toBeVisible()
})

test('sidebar - has a collapse/expand toggle button', async () => {
  const toggle = page.locator('button[title*="Collapse"], button[title*="Expand"]')
  await expect(toggle).toBeVisible()
})

test('sidebar - collapses and expands when toggle is clicked', async () => {
  const collapseBtn = page.locator('button[title="Collapse menu"]')
  if (await collapseBtn.isVisible()) {
    await collapseBtn.click()
    await expect(page.locator('button[title="Expand menu"]')).toBeVisible({ timeout: 3000 })
    await page.locator('button[title="Expand menu"]').click()
    await expect(page.locator('button[title="Collapse menu"]')).toBeVisible({ timeout: 3000 })
  }
})

test('sidebar - shows Home nav item', async () => {
  await expect(page.locator('button', { hasText: 'Home' })).toBeVisible()
})

test('sidebar - shows Media nav item', async () => {
  await expect(page.locator('button', { hasText: 'Media' })).toBeVisible()
})

test('sidebar - shows Actress nav item', async () => {
  await expect(page.locator('button', { hasText: 'Actress' })).toBeVisible()
})

test('sidebar - shows Settings nav item', async () => {
  await expect(page.locator('button', { hasText: 'Settings' })).toBeVisible()
})

test('sidebar - shows Logout button', async () => {
  await expect(page.locator('button', { hasText: 'Logout' })).toBeVisible()
})

// ─── Navigation between pages ─────────────────────────────────────────────────

test('navigate - Media nav item goes to Media page', async () => {
  await page.click('button:has-text("Media")')
  await waitForHash(page, '#/media')
  expect(page.url()).toContain('#/media')
})

test('navigate - Home nav item returns to Home page', async () => {
  await page.click('button:has-text("Home")')
  await waitForHash(page, '#/home')
  expect(page.url()).toContain('#/home')
})

test('navigate - Actress nav item goes to Actress page', async () => {
  await page.click('button:has-text("Actress")')
  await waitForHash(page, '#/actress')
  expect(page.url()).toContain('#/actress')
})

test('navigate - Settings nav item goes to Settings page', async () => {
  await page.click('button:has-text("Settings")')
  await waitForHash(page, '#/settings')
  expect(page.url()).toContain('#/settings')
})

test('navigate - active nav item has highlighted style', async () => {
  await page.click('button:has-text("Media")')
  await waitForHash(page, '#/media')

  const mediaBtn = page.locator('button', { hasText: 'Media' }).first()
  const cls = await mediaBtn.getAttribute('class')
  expect(cls).toMatch(/bg-indigo-[58]/)
})

// ─── Logout ───────────────────────────────────────────────────────────────────

test('logout - clicking Logout returns to Login page', async () => {
  await page.evaluate(() => { window.location.hash = '#/home' })
  await waitForHash(page, '#/home')

  await page.click('button[title="Logout"]')
  await waitForHash(page, '#/login', 15000)
  expect(page.url()).toContain('#/login')
})

test('logout - after logout, protected route redirects to Login', async () => {
  await page.evaluate(() => { window.location.hash = '#/media' })
  await waitForHash(page, '#/login', 10000)
  expect(page.url()).toContain('#/login')
})
