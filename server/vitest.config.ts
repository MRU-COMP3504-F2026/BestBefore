import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['server/src/**/*.test.ts'],
    // The database tests start an in-memory Postgres (PGlite) and run every migration in beforeAll,
    // which can take longer than the default 10 s on a slow or busy machine.
    hookTimeout: 60_000,
    // Placeholders so modules can load; tests never reach the network. dotenv never overrides a
    // variable already set, so the empty VITE_DISABLE_AUTH also keeps a developer's dev auth bypass
    // in .env.local out of the auth tests. Tests that need the bypass turn it on themselves.
    env: {
      DATABASE_URL: 'postgresql://test:test@localhost/test',
      NEON_AUTH_URL: 'https://auth.test.invalid/neondb/auth',
      VITE_DISABLE_AUTH: '',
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
