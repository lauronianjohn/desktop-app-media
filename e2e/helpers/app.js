import { _electron as electron } from '@playwright/test'
import { join } from 'path'

// ─── Mock test user ────────────────────────────────────────────────────────────
export const TEST_USER = {
  id: 1,
  email: 'test@example.com',
  firstname: 'Test',
  lastname: 'User'
}
export const TEST_TOKEN = 'e2e-test-token-abc123'

/**
 * Launches the built Electron app.
 * Requires `npm run build` to have been run first.
 */
export async function launchApp() {
  const appPath = join(process.cwd(), 'out/main/index.js')
  const app = await electron.launch({
    args: [appPath],
    env: { ...process.env, NODE_ENV: 'test' }
  })
  const page = await app.firstWindow()
  await page.waitForLoadState('domcontentloaded')

  // ── Mock all HTTP API calls from the renderer ──────────────────────────────

  // POST /login → success
  await page.route('**/api/v1/login', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ token: TEST_TOKEN, user: TEST_USER })
    })
  })

  // POST /logout → success
  await page.route('**/api/v1/logout', (route) => {
    route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })

  // All other API routes (sync, media, etc.) → empty success
  await page.route('**/api/v1/**', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: [], meta: { total: 0 } })
    })
  })

  return { app, page }
}

/**
 * Navigates to the login page and fills the form.
 * The /api/v1/login mock must already be set up (done by launchApp).
 */
export async function loginAndGoHome(page) {
  // Go to login page (app starts at Welcome, not Login)
  await page.evaluate(() => { window.location.hash = '#/login' })
  await page.waitForSelector('input[placeholder*="Username"]', { timeout: 20000 })

  await page.fill('input[placeholder*="Username"]', TEST_USER.email)
  await page.fill('input[type="password"]', 'testpassword')
  await page.click('button[type="submit"]')

  // Wait for auth state to be saved, then force-navigate to home.
  // (The app may go to SyncScreen on first login — we bypass that here.)
  await page.waitForTimeout(1000)
  await page.evaluate(() => { window.location.hash = '#/home' })
  await page.waitForURL(/\/#\/home/, { timeout: 15000 })

  return page
}

/**
 * Bypasses the login form by directly mutating the Pinia auth store state
 * in the renderer. Much faster for tests that only need an authenticated page.
 *
 * Call this AFTER launchApp() returns — the Vue app must be mounted first.
 */
export async function fastLogin(page) {
  // Wait for the Vue app to mount (any page)
  await page.waitForSelector('#app', { timeout: 20000 })
  // Give Vue a moment to finish mounting + run auth.init()
  await page.waitForTimeout(500)

  // Directly set the Pinia auth store state via the renderer
  const ok = await page.evaluate(({ token, user }) => {
    const el = document.querySelector('#app')
    const vueApp = el?.__vue_app__
    if (!vueApp) return false
    const pinia = vueApp.config.globalProperties.$pinia
    if (!pinia) return false
    const authStore = pinia._s.get('auth')
    if (!authStore) return false
    // Set both the store state and localStorage (used by axios interceptor)
    authStore.isAuthenticated = true
    authStore.user = user
    authStore.token = token
    localStorage.setItem('auth_token', token)
    return true
  }, { token: TEST_TOKEN, user: TEST_USER })

  if (!ok) {
    // Fallback: use the real login form if Pinia mutation failed
    return loginAndGoHome(page)
  }

  // Navigate to home — router guard will allow it since isAuthenticated is now true
  await page.evaluate(() => { window.location.hash = '#/home' })
  await page.waitForURL(/\/#\/home/, { timeout: 15000 })

  return page
}
