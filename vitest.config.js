import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/main/**/*.test.js'],
    coverage: {
      include: ['src/main/database/repositories/**/*.js']
    }
  }
})
