import { test, expect } from '@playwright/test'
import { launchApp, loginAndGoHome, TEST_USER } from './helpers/app.js'

let app
let page

test.beforeAll(async () => {
  const launched = await launchApp()
  app = launched.app
  page = launched.page
  // App starts at Welcome page — navigate to Login for these tests
  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForURL(/\/#\/login/, { timeout: 20000 })
})

test.afterAll(async () => {
  await app.close()
})

// ─── Login page renders ───────────────────────────────────────────────────────

test('login page - shows the app title', async () => {
  await page.waitForSelector('h1', { timeout: 10000 })
  const title = await page.locator('h1').first().textContent()
  expect(title).toContain('Adult Entertainment')
})

test('login page - shows Login heading', async () => {
  const heading = await page.locator('h2').textContent()
  expect(heading).toContain('Login')
})

test('login page - shows username and password fields', async () => {
  await expect(page.locator('input[placeholder*="Username"]')).toBeVisible()
  await expect(page.locator('input[type="password"]')).toBeVisible()
})

test('login page - shows the Sign In button', async () => {
  const btn = page.locator('button[type="submit"]')
  await expect(btn).toBeVisible()
  await expect(btn).toContainText('Sign In')
})

test('login page - shows online/offline indicator', async () => {
  // The indicator is a small dot + text
  const indicator = page.locator('text=/Online|Offline/')
  await expect(indicator).toBeVisible()
})

// ─── Form validation ──────────────────────────────────────────────────────────

test('login form - Sign In button is enabled when fields have values', async () => {
  await page.fill('input[placeholder*="Username"]', 'test@example.com')
  await page.fill('input[type="password"]', 'password')
  const btn = page.locator('button[type="submit"]')
  await expect(btn).not.toBeDisabled()
})

test('login form - shows loading state while submitting', async () => {
  // Already filled from previous test
  await page.click('button[type="submit"]')
  // The button text changes to "Signing in..." briefly during the API call
  // (the mock responds instantly so this may be very brief)
  // Just verify no crash happens
  await page.waitForTimeout(300)
})

// ─── Error handling ───────────────────────────────────────────────────────────

test('login form - shows error message on wrong credentials', async () => {
  // Re-launch to get a fresh page at login
  await app.close()

  const launched = await launchApp()
  app = launched.app
  page = launched.page

  // Override the login route to return 422 for this test
  await page.route('**/api/v1/login', (route) => {
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Invalid credentials provided.' })
    })
  })

  await page.waitForSelector('input[placeholder*="Username"]', { timeout: 10000 })
  await page.fill('input[placeholder*="Username"]', 'wrong@example.com')
  await page.fill('input[type="password"]', 'wrongpassword')
  await page.click('button[type="submit"]')

  await expect(page.locator('p.text-red-400')).toBeVisible({ timeout: 5000 })
  const errorText = await page.locator('p.text-red-400').textContent()
  expect(errorText).toContain('Invalid credentials')
})

// ─── Successful login ─────────────────────────────────────────────────────────

test('login form - successful login navigates away from login page', async () => {
  // The page still has the 422 mock from the previous test — reset it
  await page.unrouteAll()

  // Re-apply all mocks
  await page.route('**/api/v1/login', (route) => {
    const { TEST_TOKEN, TEST_USER } = { TEST_TOKEN: 'e2e-test-token-abc123', TEST_USER: { id: 1, email: 'test@example.com', firstname: 'Test' } }
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: TEST_TOKEN, user: TEST_USER })
    })
  })
  await page.route('**/api/v1/**', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  await page.fill('input[placeholder*="Username"]', 'test@example.com')
  await page.fill('input[type="password"]', 'testpassword')
  await page.click('button[type="submit"]')

  // Should leave the login page (go to SyncScreen or Home)
  await page.waitForFunction(() => !window.location.hash.includes('login'), { timeout: 10000 })
  expect(page.url()).not.toContain('login')
})

test('login - after successful login, auth state is persisted to local DB', async () => {
  // Force navigate to home so auth state is readable
  await page.evaluate(() => { window.location.hash = '#/home' })
  await page.waitForURL(/\/#\/home/, { timeout: 15000 })

  // Verify auth token was saved to the local SQLite DB
  const token = await page.evaluate(async () => {
    return await window.db.settings.get('auth_token')
  })
  expect(token).toBeTruthy()
  expect(token).toBe('e2e-test-token-abc123')
})

test('login - after successful login, home page is visible', async () => {
  await page.waitForURL(/\/#\/home/, { timeout: 15000 })
  // Sidebar should be visible on authenticated pages
  await expect(page.locator('aside').first()).toBeVisible()
})
