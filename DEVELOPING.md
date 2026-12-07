# Developing

For developers who want to run the system from source, test it, build the installer or continue the work.
Users install it from the [Releases page](https://github.com/syaf1q1/price-change-explainer-extended/releases) instead.

## What you need

- **Node.js 24** (22.13 or later works; the Docker image and the installer use 24). `node -v` to check.
- **Git**.
- **Docker Desktop** for the production deployment (optional for development).
- Windows PowerShell commands are shown; the same `npm` commands work on macOS and Linux.

## Get the code and run it

```powershell
git clone https://github.com/syaf1q1/price-change-explainer-extended.git
cd price-change-explainer-extended
Copy-Item .env.example .env
```

Edit `.env` (never share or commit it):

- `LLM_API_KEY`: your OpenAI key. Without it the system still works and shows the program's own answer.
- `SETUP_TOKEN`: any long random value; you type it on `/setup` to create the first administrator.
- Legacy data: keep `USE_SAMPLE_DATA=true` for the 3-product sample in `sample_data/`, or set
  `USE_SAMPLE_DATA=false` with `LEGACY_EXPORTS_DIR` (folder with `SAP_EXPORT_*.csv`, `SE16_*.txt`) and
  `LEGACY_COMPANY_DIR` (folder with `price_lists` and `Old Product Bom`). Use full paths.
- `DEMO_ACCOUNTS=true` creates the demonstration accounts (sample mode only; password in the README).

Install and start the development server:

```powershell
npm ci
npm run dev
```

Open http://localhost:3000. The first time, you are sent to `/setup`: type the `SETUP_TOKEN` and create the administrator.

Production build, as an operator runs it:

```powershell
npm run build
npm start
```

With Docker (production deployment, PR-1):

```powershell
docker compose up -d --build
```

The data lives in the `app-data` volume; the legacy folders are mounted read-only (set `LEGACY_EXPORTS_HOST_DIR` and
`LEGACY_COMPANY_HOST_DIR` in `.env` to use real folders instead of the sample). Operations: [docs/runbook.md](docs/runbook.md).

To try the desktop layout from source: `npm run build`, then `$env:APP_MODE='desktop'; node .output/server/index.mjs`
keeps its data and `settings.json` in `%APPDATA%\PriceChangeExplainerExtended` and uses the first-run pop-up.

## Tests

```powershell
npx playwright install chromium   # once
npm test
```

`npm test` builds the production server, then runs:

| Suite | Command alone | Covers |
| --- | --- | --- |
| Unit (`tests/unit`) | `npm run test:unit` | import of the legacy files, SAP cost reproduced for all 214 BOM lines, re-costing with approved prices and FX, reason checks, AI output checks, rate limiter |
| API (`tests/api`) | `npm run test:api` | health, setup token, sign-in and lockout, cookies, cross-site refusal, headers, request size, every role's permissions, supplier data separation, validation, the approval flow, the audit chain, the AI fallback, the backup and restore drill |
| End to end (`tests/e2e`) | `npm run test:e2e` | the main journey in a browser (set-up, supplier submits, item manager approves, procurement sees the new cost and the answer), a supplier blocked from other roles' pages, the phone layout |

The tests never call the AI service: a stand-in model is used, so they cost nothing and need no key. This is what CI runs
(`.github/workflows/ci.yml`: lint, type check, build, tests, `npm audit`, Docker build). On a PC without Playwright's
Chromium you can use Edge: `$env:PW_CHANNEL='msedge'; npx playwright test`.

Other checks: `npm run lint`, `npm run typecheck`, `npm audit --omit=dev --audit-level=high`.

Evaluation and measurements (these call the AI and cost a few cents): `npm run eval` (needs the full course data in
`../Capstone1_student`), `npm run capacity` (against a running production build).

Demo video (README): `npm run build`, then `node docs/record-demo.mjs ../demo_scenario2.webm`. It drives the real app on a fresh
data folder with captions on screen, makes one AI call, and writes a small WebM (VP9) that plays in a GitHub README.

## Build the Windows installer

The release workflow does it: push a tag and the installer is attached to the GitHub Release.

```powershell
git tag v1.0.0
git push origin v1.0.0
```

`.github/workflows/release.yml` runs on a Windows runner: `npm ci`, build, unit tests, `node installer/stage.mjs`
(copies `.output`, `sample_data` and `launcher.mjs` into `installer/build`), adds the official Node.js 24 `node.exe`
(checksum verified), checks that no key or `.env` is inside, smoke-tests the staged copy, then builds
`PriceChangeExplainerExtended-Setup-<version>.exe` with Inno Setup ([installer/setup.iss](installer/setup.iss)).

By hand on Windows: `npm run build`, `npm run stage-installer`, put `node.exe` in `installer\build\node\`, then
`iscc /DAppVersion=1.0.0 installer\setup.iss`. Test the result on a clean machine with no Node.js.

## Working rules

- Work on a branch and merge through a pull request; commit small; say in the pull request what changed and how you
  checked it.
- Never commit `.env`, a key, `.data/`, installer builds or the company's files (only `sample_data/`).
- Before pushing, both must print nothing:

  ```powershell
  git ls-files | Select-String -Pattern '(^|/)\.env$'
  ```

  ```powershell
  git grep -n -I -E "sk-[A-Za-z0-9_-]{20,}"
  ```
- If you change an endpoint, a port or a permission, update [ARCHITECTURE.md](ARCHITECTURE.md) in the same pull request.
- If you change the prompt, raise the `# version:` line of the prompt file and re-run `npm run eval`.

## Where things live

| To change | Edit |
| --- | --- |
| The AI prompt (versioned) | `prompts/explain-v1.md` |
| How the AI answer is checked, fallback answer | `server/utils/explain.ts` |
| AI call, timeout, retries, cost cap, run log | `server/utils/llm.ts` |
| SAP's costing rule and the re-costing | `server/utils/costing.ts` |
| Comparison with last year's BOM, reasons per item | `server/utils/compare.ts` |
| Reason quality, themes, injection check | `server/utils/reasons.ts` |
| Reading the SAP exports / price lists / old BOMs | `server/legacy/sap.ts`, `pricelists.ts`, `oldbom.ts` |
| Workflow: flags, approval, SAP export | `server/utils/workflow.ts` |
| Input rules | `server/utils/schemas.ts` |
| Roles and permissions | `requireUser(...)` in each `server/api/**` file, `server/utils/auth.ts` |
| Security headers, rate limits | `server/middleware/00.request.ts`, `server/plugins/csp.ts` |
| Database tables (add a new migration, never edit an old one) | `server/database/migrations.ts` |
| Settings and their defaults | `server/utils/config.ts`, `.env.example` |
| Pages | `app/pages/`, layout `app/layouts/default.vue`, styles `app/assets/main.css` |
| First-run pop-up | `app/pages/setup.vue`, `server/api/setup/` |
| Installer and launcher | `installer/launcher.mjs`, `installer/setup.iss`, `installer/stage.mjs` |
| Sample data (cut by a script, never by hand) | `sample_data/make-sample.mjs` |
| Docker | `Dockerfile`, `docker-compose.yml` |
| Diagram and screenshots | `docs/architecture.html`, `docs/make-images.mjs` |
