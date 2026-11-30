# BestBefore Developer Guide

This guide covers everything needed to get, set up, build, test and release BestBefore. Run commands from the repository root. The [README](../README.md) has the same setup in short form; related detail lives in [Authentication (Neon Auth)](auth.md), [Scan flow and expiry suggestions](scanflow-expiry.md), [AI Vision photo items](photo-items.md) and [Installing the PWA](pwa.md).

## Get the source

Install Git, Node.js 22 or newer, and npm. CI uses Node 22.

```sh
git clone https://github.com/MRU-COMP3504-F2026/BestBefore.git
cd BestBefore
git switch dev
npm ci
```

Use `dev` for development, or `main` for the released code. `npm ci` installs exactly what the committed lockfile lists, the same as CI. There is one root npm package for both client and server, and no other repositories or Git submodules.

## Find the files

| Location | Contents |
| :---- | :---- |
| `src/` | React client: `pages/`, `components/`, `layouts/`, `router/`, `lib/` and `styles/` |
| `server/src/` | Express API, authentication, database schema, food lookup and inventory code |
| `api/index.ts` | Express entrypoint for Vercel |
| `src/test/` | Most client tests, setup and shared fixtures; some tests also sit beside their source |
| `server/src/test/` | Server tests, including route and in-memory database tests |
| `testscripts/` | Manual barcode diagnostics (each provider, and the full lookup) and PWA checks |
| `expiry-tests/` | Expiry engine code and separate experiment/check scripts |
| `expiry-tests/foodkeeper.json` | Committed FoodKeeper dataset used by the engine |
| `expiry-tests/fixtures/`, `expiry-tests/results/` | Test inputs and saved experiment results |
| `drizzle/` | SQL migrations and metadata; schema source is `server/src/db/schema.ts` |
| `public/` | Static assets, PWA icons, manifest and service worker |
| `docs/`, `reports/` | Feature documentation and dated progress reports |
| `.github/workflows/` | CI and branch-policy checks |

## Set up and run

Copy `.env.example` to `.env.local`. Each variable in the example has a comment saying where to get its value. Keep secrets out of commits, and remember that every `VITE_*` variable is sent to the browser.

| Variable | Required? | Used for |
| :---- | :---- | :---- |
| `DATABASE_URL` | Yes | Neon Postgres for the API and the `db:*` scripts. `.env.example` prefills a throwaway test database. |
| `NEON_AUTH_URL`, `VITE_NEON_AUTH_URL` | Yes, for real login | Neon Auth for the server and the client. Use the same Neon branch as `DATABASE_URL`. See [Authentication](auth.md). |
| `PORT` | No | API port, default 3000. Vite proxies `/api` to `localhost:3000`, so change both together. |
| `VITE_DISABLE_AUTH` | No | `true` skips login with a shared dev user. Ignored in Vercel production and in the server tests. See [Disabling auth](auth.md#disabling-auth-for-local-dev-and-previews). |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | No | AI Vision and the Gemini expiry fallback. Uses paid Gemini quota. |
| `GO_UPC_API_KEY` | No | A third barcode source. Open Food Facts and UPCitemdb work without keys. |
| `EXPIRY_AI_FALLBACK_ENABLED` | No | `false` turns off the Gemini expiry fallback. Other `EXPIRY_AI_*` switches are described in [Scan flow and expiry suggestions](scanflow-expiry.md). |

With the prefilled `DATABASE_URL` the database is already set up. For your own database, run `npm run db:migrate` to apply the Drizzle migrations to whichever database `DATABASE_URL` points at, so check it first. `npm run db:seed` is optional and replaces the dev user's inventory with sample items. Neither is needed for the automated tests.

```sh
npm run dev
```

This starts Vite and the Express API together. To run them separately, use `npm run dev:client` and `npm run dev:server` in separate terminals. The API defaults to port 3000, and Vite proxies `/api` to `localhost:3000`. If changing `PORT`, update the proxy target accordingly.

### Known issue: log-in on iPhone and iPad

Log-in fails on iPhone and iPad ([#222](https://github.com/MRU-COMP3504-F2026/BestBefore/issues/222)), in every browser (iOS browsers all use WebKit) and in the home-screen PWA. Android (browser and PWA) and desktop browsers work. The browser calls Neon Auth on its own domain (`VITE_NEON_AUTH_URL`), and Neon Auth keeps the session in an httpOnly cookie on that domain. iOS treats that cross-domain cookie as third-party and does not keep it, so `sign-in/email` returns 200 but the next `get-session` returns `null` and `RequireAuth` sends the user back to `/login`. This is Neon Auth's open bug [neondatabase/neon#12934](https://github.com/neondatabase/neon/issues/12934), the main blocker.

There is no fix inside the client. Tested against Neon Auth: `get-session` ignores the session token, the cookie value and the JWT when they are sent as `Authorization: Bearer`, so storing the token in `localStorage` (the approach in Neon's open PR [neondatabase/neon-js#225](https://github.com/neondatabase/neon-js/pull/225)) does not work.

**Possible fix: a same-origin auth proxy.** Serve Neon Auth through our own API, for example an `/api/auth/*` route in Express, and point the client at it instead of the Neon URL. The session cookie is then set on the app's own domain, which iOS keeps. `@neondatabase/auth/server` already provides `handleAuthProxyRequest`, which forwards the request and rewrites the cookies (drops `Partitioned`, sets `SameSite=Lax`). [sali5610/li#295](https://github.com/sali5610/li/issues/295) takes this approach with a first-party auth proxy; it is a possible fix only, not reviewed or merged, and nothing from it is in BestBefore. Before building it, account for:

- **Rate limits.** Neon Auth rate-limits by client IP and ignored `X-Forwarded-For`, `X-Real-IP`, `Forwarded` and similar headers in testing, so every proxied request would count against the server's IP (sign-in allows about 9 attempts per 10 seconds per IP). Proxying only iOS clients keeps Android and desktop on the direct path.
- **Sign-up limits.** The `user.before_create` webhook limits sign-ups per IP and would see the server's IP for proxied sign-ups. The webhook is off for now; if it is turned back on, the limit has to move into the proxy, which sees the real client IP.
- **Testing.** Android and desktop browsers keep the cross-domain cookie, so the bug only shows on a real iPhone or iPad (browser or home-screen app), for example on a Vercel preview.

## Build both components

```sh
npm run build
```

This runs both component builds in order:

| Command | Build |
| :---- | :---- |
| `npm run build:client` | TypeScript checks and Vite production build into `dist/` |
| `npm run build:server` | TypeScript compilation using `server/tsconfig.json`, into `server/dist/` |

The server compiler preserves paths relative to the repository root, so the server entry is emitted under `server/dist/server/src/`. `npm run preview` previews the built client; it does not start the API or reproduce Vercel's API routing.

## Run tests

Install dev dependencies with `npm ci`. The suites use committed fixtures and FoodKeeper data, mocked network and AI calls and, in some server tests, an in-memory Postgres (PGlite) with the real migrations. They need no live database, no secrets and no network. The server test config supplies placeholder database and auth values and switches the dev auth bypass off, so your `.env.local` does not change the results. Database test setup may take up to 60 seconds on a slow machine.

```sh
npm test
```

This runs the client and server suites once. Other commands:

| Command | Purpose |
| :---- | :---- |
| `npm run test:client` | Client suite once |
| `npm run test:server` | Server suite once |
| `npm run test:coverage` | Both suites with V8 text/HTML coverage in `coverage/client/` and `coverage/server/` |

The component test scripts without `--run` support Vitest's interactive/watch use.

### Additional checks

`npm run test:pwa` is a separate Node test suite for the PWA. Run it after `npm run build` so its built-asset check runs; that check skips when `dist/index.html` is absent. It is not part of `npm test` or CI.

For the separate mocked Gemini expiry fallback check:

```sh
npx tsx expiry-tests/test-ai-fallback.ts
```

This custom harness uses fixtures and a fake Gemini client, with a nonzero exit on failure. It is not part of `npm test`. Other expiry strategy scripts can write files under `expiry-tests/results/`; review those changes before committing.

Manual diagnostics call the real barcode providers. `npx tsx testscripts/normalizer.ts <barcode>` prints the full lookup the server runs (raw answers, normalized records and the final record), and `npx tsx testscripts/all-sources.ts` prompts for a barcode and prints each provider's raw answer. Go-UPC needs its key. Live Gemini experiments need a key and use paid quota. None of these are part of the automated suites.

## Add a new test

| Area | File naming and harness |
| :---- | :---- |
| Client | `src/**/*.test.ts` or `.test.tsx`; usually `src/test/FeatureName.test.tsx`. Vitest with jsdom, Testing Library and jest-dom setup in `src/test/setup.ts`. Colocated tests also work. |
| Server | `server/src/**/*.test.ts`; usually `server/src/test/featureName.test.ts`. Vitest in Node, with Supertest for Express routes. |
| PWA | `testscripts/pwa.test.mjs`, using Node's `node:test` and assertions. |

Follow the naming style of nearby files and use `describe`, `it` and `expect` to describe behavior. `src/test/Button.test.tsx` shows rendering and role/name queries. `src/test/inventoryFixtures.tsx` provides shared items and `renderWithQuery` for components needing React Query.

For server routes, follow `server/src/test/inventory.test.ts`: import the Express app, send requests through Supertest and stub database calls. For actual SQL behavior, `server/src/test/items.test.ts` demonstrates isolated PGlite and migrations. Mock network/auth/AI calls, use synthetic fixtures, and restore spies, timers and environment overrides after tests. Cover the changed behavior and relevant error cases without using real accounts or production data.

Run a focused test by passing its path:

```sh
npm run test:client -- --run src/test/Button.test.tsx
npm run test:server -- --run server/src/test/inventory.test.ts
```

Then run the full suites and checks below. Files named `test-*.ts` under `expiry-tests/` are separate scripts, not automatically discovered by Vitest; add regular expiry regressions under `server/src/test/` when they should run in CI.

## Release build and existing branch flow

The existing CI workflow installs with `npm ci`, then runs these commands in the same order shown in the README:

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

This checks both components and creates the production build outputs described above. CI runs on pushes and PRs involving `dev` and `main`. Build and test history for every run is on the repository's [Actions tab](https://github.com/MRU-COMP3504-F2026/BestBefore/actions), and each PR shows its checks at the bottom of the conversation.

The branch-policy workflow accepts `feat/`, `fix/`, `docs/`, `chore/`, `refactor/` or `test/` branches into `dev`, and only `dev` into `main`. It runs when a PR is opened or gets new commits, so if you change a PR's base branch, push a commit to re-run it.

For PWA releases, also run `npm run test:pwa` after building. Existing PWA release checks cover Android Chrome/iOS Safari installation over HTTPS, icons and headers, sign-in and user switching, inventory editing, camera scanning, offline behavior and updates without forced reload. Follow that checklist for the manual device checks. When changing worker behavior, update the version constant in `public/sw.js`, as that file and the PWA guide specify.

Vercel configuration is in `vercel.json`, with the API exported by `api/index.ts` and the FoodKeeper JSON included in the function. Vercel deploys a preview for every PR and deploys `main` to production.

### Cutting a release

1. Merge the release work into `dev`, then open a PR from `dev` into `main` and merge it once CI passes.
2. Set the version in `package.json` and `package-lock.json` with `npm version <version> --no-git-tag-version` (the current release is `1.0.0`), and update the Release Information section of the README to match.
3. Tag the merged `main` commit with an annotated tag and push it: `git tag -a v<version> -m "BestBefore v<version>"`, then `git push origin v<version>`.