import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['server/src/**/*.test.ts'],
    // The database tests start an in-memory Postgres (PGlite) and run every migration in beforeAll,
    // which can take longer than the default 10 s on a slow or busy machine.
    hookTimeout: 60_000,
    // Placeholders so modules can load; tests never reach the network.
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost/test',
      NEON_AUTH_URL: 'https://auth.test.invalid/neondb/auth',
    },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['server/src/**'],
      exclude: ['server/src/test/**'],
      reportsDirectory: 'coverage/server',
    },
  },
})
