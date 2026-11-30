# BestBefore

**A food expiry tracker that helps you use groceries before they go bad.**

[Live App](https://best-before-ten.vercel.app/) · [User Guide](docs/user-guide.md) · [Developer Guide](docs/developer-guide.md) · [GitHub Project](https://github.com/orgs/MRU-COMP3504-F2026/projects/1/views/1) · [Shared Google Folder](https://drive.google.com/drive/folders/1YLpEIZINHW01mx4GEqY0jmETjuSrf7c4?usp=sharing) · [Discord](https://discord.gg/Um6jbRySf)

BestBefore is a progressive web app (PWA) that runs in your browser or from your phone's home screen. Scan a product's barcode, type the barcode in, or snap a photo with AI Vision, and BestBefore fills in the item and suggests a best-before date from the USDA FoodKeeper guide. Your inventory is colour coded so you can see at a glance what is fresh, what is expiring soon and what has expired.

Built for COMP 3504 at Mount Royal University (Fall 2026) by:

| Team Member | GitHub |
| :---- | :---- |
| Brian Nguyen | [@telga](https://github.com/telga) |
| Daniel Eliezer | [@DanielE421](https://github.com/DanielE421) |
| Lihini Herath | [@lhera155](https://github.com/lhera155) |
| Fara Omidiji | [@Fara26](https://github.com/Fara26) |
| Armandeep Grewal | [@agrew242](https://github.com/agrew242) |

> [!WARNING]
> **Logging in does not work on iPhone or iPad (iOS / iPadOS), in any browser or as the home-screen app (PWA).** A correct email and password are accepted, but you stay on the log-in screen. **Works:** Android browser, the Android home-screen app (PWA) and desktop browsers. Use one of those until this is fixed. Tracked in [#222](https://github.com/MRU-COMP3504-F2026/BestBefore/issues/222); see [Known Limitations](#known-limitations).

**Contents:** [Release Information](#release-information) · [Getting Started](#getting-started-clone-build-test-run) · [Features](#features) · [Known Limitations](#known-limitations)

# Release Information

**Current Release:** `v1.0.0`  
**Release Type:** Final  
**Live Application:** https://best-before-ten.vercel.app/

This release contains the final version of BestBefore, including its core grocery inventory management features, barcode scanning, AI Vision, best-before date suggestions, and user authentication.

The release also includes the project's user and developer documentation, covering application usage, local setup, testing, building, and known limitations.

## Release Documentation

- [User Guide](docs/user-guide.md) - Installation, application usage, and bug reporting.
- [Developer Guide](docs/developer-guide.md) - Development setup, application architecture, building, testing, and release instructions.

## Git Tag

This release is identified by the annotated Git tag `v1.0.0`.

To check out the tagged release after cloning the repository:

```bash
git fetch --tags
git checkout v1.0.0
```

The tag identifies the specific repository commit containing the application source code and release documentation.

# Getting Started (Clone, Build, Test, Run)

This is the short version. The [Developer Guide](docs/developer-guide.md) has the same steps with more detail, plus the repository map, test conventions and release steps.

## Prerequisites

Git, Node.js 22 or newer (CI uses 22), and npm.

## Clone and install

```sh
git clone https://github.com/MRU-COMP3504-F2026/BestBefore.git
cd BestBefore
git switch dev
npm ci
```

`npm ci` installs exactly what the committed lockfile lists, the same as CI.

## Environment

Copy `.env.example` to `.env.local` and fill in your secrets. Each variable in `.env.example` has a comment saying where to get its value. `DATABASE_URL` comes prefilled with a throwaway test database, so you can start without your own.

**Note:** Some features will not work without the right variables or secrets.

| Variable | Needed for |
|---|---|
| `DATABASE_URL` | Neon Postgres: the server, `db:*` scripts |
| `NEON_AUTH_URL`, `VITE_NEON_AUTH_URL` | Login (server / client) |
| `PORT` | API port (defaults to 3000; Vite proxies `/api` to `localhost:3000`) |
| `VITE_DISABLE_AUTH` | Optional dev-only login bypass (`true`); ignored in Vercel production and in the server tests |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional: AI Vision and the Gemini expiry fallback |
| `GO_UPC_API_KEY` | Optional: extra barcode source (Open Food Facts and UPCitemdb work without it) |
| `EXPIRY_AI_FALLBACK_ENABLED` | Optional: set `false` to turn off the Gemini expiry fallback |

## Database (first time, or after a schema change)

Not needed with the prefilled throwaway `DATABASE_URL`.

| Command | What it does |
| :---- | :---- |
| `npm run db:migrate` | Applies the Drizzle migrations to the database `DATABASE_URL` points at |
| `npm run db:seed` | Optional: replaces the dev user's items with sample inventory |

## Run (dev)

```sh
npm run dev
```

Starts the Vite client and the Express API together. To run them separately, use `npm run dev:client` and `npm run dev:server`.

## Test

```sh
npm test
```

Runs the client and server suites once. Tests need no secrets, database or network: the server test config supplies placeholder values and switches the dev auth bypass off.

## Full CI check and build

Same order as `.github/workflows/ci.yml`. Results for every run are on the [Actions tab](https://github.com/MRU-COMP3504-F2026/BestBefore/actions).

```sh
npm run lint
npm run typecheck
npm run test:coverage
npm run build
```

`npm run build` builds the client into `dist/` and compiles the server with `server/tsconfig.json`.

# Features

- **Accounts:** Register, log in and log out through Neon Auth. Every inventory route needs a signed-in user, and each user sees only their own items (auth environment flag true uses a test dev user without needed log in).

- **Barcode Scanning:** Scan a product with the device camera, or type the barcode in. BestBefore checks its shared product catalog first, then Open Food Facts, and only asks UPCitemdb and, if a key is set, Go-UPC to fill details Open Food Facts is missing. It prefills the add item form, and Not This Product clears a wrong match.

- **AI Vision:** Take a photo of an item that has no barcode. Gemini prefills the name, plus brand, category and quantity when it is confident, and the photo is kept on user's item.

- **Best-before Suggestions:** The app suggests a date from the USDA FoodKeeper shelf-life data. Gemini can optionally help pick the FoodKeeper match. A suggested date is only used when you press "Use <date>"; otherwise user sets the date themselves.

- **Manual Add and Edit:** Add items manually via an add item form, and edit name, brand, category, quantity and dates from the item detail page.

- **Expiry Views:** Home previews the items expiring soonest and My Items lists everything, soonest first, with filters for expired and expiring soon items and five sort options. Expired items show in red with "Expired on <date>".

- **Deleting Items:** Delete an item from its details page, remove an expired item straight from its card, or remove several at once on the Remove Items screen.

- **Profile:** See your account, change your display name, change your password (or reset it by email if you've forgotten it), and report a bug.

### Known Limitations

- **Can't log in on iPhone or iPad** ([#222](https://github.com/MRU-COMP3504-F2026/BestBefore/issues/222)), in any browser (Safari, Chrome) or as the home-screen app (PWA). iOS does not keep Neon Auth's session cookie, because Neon Auth runs on a different domain from the app. The log-in request succeeds, but the session is lost straight away, so the app returns to the log-in screen. Android (browser and PWA) and desktop browsers work. Use one of those until this is fixed.
  - **Main blocker:** [neondatabase/neon#12934](https://github.com/neondatabase/neon/issues/12934), the same bug in Neon Auth, still open upstream. Neon Auth only reads its session cookie, so it cannot be worked around from the browser side.
  - **Possible fix, not merged or reviewed:** [sali5610/li#295](https://github.com/sali5610/li/issues/295) runs authentication through a first-party (same-domain) proxy so iOS keeps the cookie. It has not been reviewed or merged, and nothing from it is in BestBefore yet.

- AI features need `GEMINI_API_KEY`. They are rate limited per user and use paid Gemini quota.

- Suggested dates are estimates. Always check the date printed on the package.
