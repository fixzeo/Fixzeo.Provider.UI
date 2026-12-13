# Fixzeo.Provider.UI

Fixzeo provider app: experts go online, take jobs, send quotes and work in teams. The app is in `ui/` (Expo SDK 58, Expo Router, TypeScript).

## Run it

Needs Node 22.13 or later.

The `@fixzeo/*` packages come from GitHub Packages (organisation `fixzeo`). Before `npm install`,
set the `NPM_TOKEN` environment variable to a GitHub personal access token (classic) with the
`read:packages` scope. `ui/.npmrc` reads it; CI and EAS builds use a secret with the same name.
Never put the token in a file in this repo.

```powershell
cd ui
npm install
npx expo start --web --port 8087
```

Copy `ui/.env.example` to `ui/.env.local` and fill in the Supabase project URL and publishable key
to use a real backend. Without them the app runs on the in-memory dev backend.

Checks: `npm run typecheck` and `npm run lint` (in `ui/`).

## The other Fixzeo repos

| Repo | What it holds |
|---|---|
| `Fixzeo.UI` | customer app (Expo) |
| `Fixzeo.Provider.UI` | provider app (Expo) |
| `Fixzeo.Admin` | staff dashboard (Next.js) |
| `Fixzeo.Web` | public website (Next.js) |
| `Fixzeo.Shared` | shared packages (`@fixzeo/*`, published to GitHub Packages) |
| `Fixzeo.API` | database (Supabase migrations, tests) and the customer app's Edge Functions |
| `Fixzeo.Provider.API` | the provider app's Edge Functions |

Clone them side by side (e.g. `C:\dev\worklyf\<repo>`). `fixzeo-platform` is the old single repo,
kept for its docs and full history.
