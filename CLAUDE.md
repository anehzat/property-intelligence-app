# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

N3X7.bot is an AI property intelligence UI prototype for Sydney investors and developers. It shows listings, an interactive planning map (LMR, TOD, development and constraint layers) and an AI analyst chat. Listings come from two sources the user switches between: **Demo** (`lib/mock-data.ts`) and **Live · Cotality** (the `api/` backend on AWS). The "AI" replies are still mocked in `lib/mock-data.ts`, and the NSW LMR/TOD map layers are live.

The repo is linked to a v0.app project. v0 pushes commits straight to this repo, and every merge to `main` auto-deploys on Vercel. Expect v0-generated commits, and keep changes in a shape v0 can keep editing (plain files, no unusual build tooling).

## Commands

The package manager is pnpm (`pnpm-lock.yaml`).

```bash
pnpm install
pnpm dev      # http://localhost:3000
pnpm build
pnpm start
pnpm lint     # runs `eslint .`, but eslint is not a dependency and there is no config, so this fails as-is
pnpm test     # node --test over lib/**/*.test.ts (Node 24 native TS)
./deploy-prod.sh  # test, build and upload out/ to AWS Amplify production (needs the `n3x7` AWS profile)

cd api && pnpm test                     # API unit tests
./api/deploy-prod.sh                    # build and deploy the n3x7-api stack (Cognito, HTTP API, Lambda)
./api/smoke.sh                          # end-to-end check of the deployed API
./api/create-user.sh <email> "<name>"   # invite a staff user (Cognito emails a temporary password)
```

Tests use Node's built-in runner on the pure `lib/` modules. Run one file with `node --test lib/search.test.ts`. Modules imported by tests must only use `import type` for local types, and runtime imports need a `.ts` extension. `next.config.mjs` sets `typescript.ignoreBuildErrors: true`, so `pnpm build` does **not** catch type errors. Type-check explicitly with `pnpm exec tsc --noEmit`.

## Architecture

- **Next.js 16 App Router + React 19, TypeScript, Tailwind v4.** The `@/*` path alias maps to the repo root.
- **Single global client store.** `lib/store.tsx` holds one React Context (`N3X7Provider` / `useN3X7()`) with all app state: saved IDs, the selected property and drawer state, map layer toggles, the search query, chat messages and the AI context. `app/layout.tsx` wraps everything in `N3X7Provider` and `AppShell`, so any component can call `useN3X7()`. The session, saved IDs and contract requests persist in localStorage. Everything else resets on reload.
- **Layout.** `components/app-shell.tsx` renders the `Sidebar`, `TopHeader` and the page content, plus one global `PropertyDrawer` that opens through `openProperty(id)` from anywhere. The pages are `app/page.tsx` (Discover: map + discovery list), `map`, `analyst`, `saved`, `alerts` and `settings`. They are thin, mostly composing components from `components/`.
- **Mock data layer.** `lib/mock-data.ts` exports `properties` (Glebe, Marrickville and Dulwich Hill listings), `suburbs`, `todAreas`, `planningZones` (the modelled development/constraint polygons), `layerMeta`, `alerts`, `suggestedPrompts`, `DEMO_USER`, `MAP_CENTER` (Glebe) and `aiReply(question)`, a keyword-matching stub that `askAi` calls after a simulated delay. Domain types are in `lib/types.ts`. Formatting helpers and the opportunity/type style maps are in `lib/format.ts`.
- **Map (Leaflet).** `components/property-map.tsx` uses `react-leaflet` and must load client-side only: `components/map-panel.tsx` imports it through `next/dynamic` with `ssr: false`. Keep that pattern for any new Leaflet code. Markers are custom `L.divIcon` SVGs colored by score. Layer colors are hard-coded hex values in `property-map.tsx`. The Leaflet CSS import and its dark-theme overrides are in `app/globals.css`.
- **UI primitives.** `components/ui/*` are shadcn components using the `base-nova` style, which is built on `@base-ui/react`, not Radix (see `components.json`). Add new ones with `pnpm dlx shadcn@latest add <name>`. Icons come from `lucide-react`. Use `cn()` from `lib/utils.ts` to merge classes.
- **Theming.** The app is dark-only (`viewport.colorScheme: 'dark'`). Design tokens are CSS variables in `app/globals.css`, mapped into Tailwind through `@theme inline`. There is no `tailwind.config` file.
- **Static export.** `next.config.mjs` sets `output: 'export'` (with `trailingSlash: true`), so `pnpm build` writes plain files to `out/`. AWS Amplify serves that folder using `amplify.yml`. That means no API routes, middleware, server actions or `next/image` optimization (`images.unoptimized: true`). Anything that needs a server, such as a Cotality proxy, has to live outside this app. Property images are static files in `public/`.
- **Sign-in.** `AppShell` gates every page behind `/login`, which signs in to Cognito with SRP through `lib/auth.ts`. Users are admin-created with `api/create-user.sh` and set their own password at first sign-in. `.env` holds the public API URL and Cognito IDs (not secrets).
- **Demo flow.** The filters in `lib/search.ts` live in the store and drive both the list and the map markers. Contract requests are mocked in the store. Saved IDs, contract requests and the user persist through `lib/persist.ts`.
- **API (`api/`).** A separate pnpm package: a TypeScript Lambda behind an API Gateway HTTP API with a Cognito JWT authorizer, deployed as the `n3x7-api` CloudFormation stack (`api/template.yaml`). It serves `GET /listings`, `GET /listings/{id}/campaign` and the RP Data account-linking routes `GET /rpdata/status`, `POST /rpdata/connect` and `DELETE /rpdata/connection`, plus `GET /rpdata/silent-login` (a signed RP Data deep link; 503 until the secret holds `silentApiKey` and `silentSecret`) and `GET /legal/disclaimers` (Cotality's wording from Content Services, falling back to the copy in `api/src/legal.ts`). Cotality credentials live only in Secrets Manager (`n3x7/cotality`); its `dataAuth` field is `client` (default, shared client credentials) or `user` (each staff user's linked RP Data account, and listings return 409 until linked). Staff whose verified Cognito email is in the secret's `skipEmails` list get `canSkip: true` from `/rpdata/status`, see "Skip for now" on the connect page, and send `?auth=client` to use the client credentials instead of a link. Links are stored in the DynamoDB tables `n3x7-rpdata-links` and `n3x7-rpdata-accounts`, with refresh tokens encrypted by the KMS key `alias/n3x7-rpdata`. Set the secret with `api/put-cotality-secret.sh`. The data API `baseUrl` is Cotality Production, `https://api.cotality.com.au`, with auth at `https://auth.corelogic.asia` and RP Professional at `https://rpp.rpdata.com/rpp` (UAT: `api-uat.cotality.com.au`, `auth-uat.corelogic.asia`, `rpp-uat.corelogic.com.au/rpp`). Production access is granted on client `HCFA6…`, used for both the data client credentials and the RP Data link; the old UAT data client (`OTyc…`, no production API products) is kept in the secret as `uatClientId`/`uatClientSecret`. There's no reserved concurrency because the account limit is 10; API Gateway throttling (10 rps) is the cap. The response shape is duplicated in `api/src/types.ts` and `lib/types.ts`, so keep them in sync. On the front end, `lib/live.ts` is the client, and the store's `dataSource` switches the Discover list and map between Demo and Live. Every view of Cotality data shows `CotalityLogo` in its header and the `CotalityDisclaimers` scroll box (`components/cotality-legal.tsx`), as Cotality's display requirements demand; the logo is `public/cotality-logo.svg` (Cotality RGB Cream, for the dark theme).
- **Live planning layers.** `components/planning-overlay.tsx` draws NSW LMR (layer 4) and TOD (layers 2 and 3) from the ArcGIS `export` endpoint built in `lib/arcgis.ts`, as two image overlays. That service has `query` disabled, so the `tod`/`lmr` flags on listings are hand-set in `lib/mock-data.ts`. Tests check them against `todAreas`. The NSW firewall returns 403 to a `HeadlessChrome` user agent, so headless browser checks need a normal Chrome user agent.
- **Site checks.** The "What you can build" section (`components/buildable-patterns.tsx`) shows a verdict, then Step 1 (LEP zoning, height, FSR and minimum lot size, plus Pattern Book fits) and Step 2 (land restrictions: heritage, flood, bushfire, biodiversity, acid sulfate soil, landslip, OLS; easement is always "check title"). `lib/site-checks.ts` finds the lot polygon in the NSW Cadastre (falling back to the point), shrinks it so neighbouring polygons don't match, and queries the NSW ePlanning ArcGIS layers from the browser (both services allow `query` and CORS). Cotality has none of these overlays. "None mapped" only means no LEP or SEPP maps it in that layer: Blacktown's LEP maps no flood land, but some Quakers Hill lots get flood from the Central River City precincts SEPP.
- **Basemap.** Esri Dark Gray Canvas (keyless, native zoom up to 16). CARTO basemaps now require an API key.
