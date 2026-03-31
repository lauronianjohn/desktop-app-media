import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  // 60s per test — Electron startup can be slow on first launch
  timeout: 60000,
  // Each test file gets its own Electron instance so allow more time
  globalTimeout: 5 * 60 * 1000,
  retries: 1,
  // Run test files sequentially (each needs its own Electron process)
  workers: 1,
  reporter: [['list'], ['html', { outputFolder: 'e2e/report', open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
})
