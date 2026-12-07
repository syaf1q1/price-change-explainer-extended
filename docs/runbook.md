# Runbook (PR-16)

For the person who runs the system as a server. The installed Windows copy needs none of this: see the README.
All commands are run in the project folder. Examples use Docker Compose; the "without Docker" form follows each one.

## 1. Install

Needs: a Linux or Windows server with Docker (or Node.js 24 for the form without Docker), 1 CPU, 1 GB RAM, 2 GB disk,
an HTTPS reverse proxy (nginx, Caddy or IIS), and read access to the two folders the SAP exports and the item
manager's Excel files are put in.

```powershell
git clone https://github.com/syaf1q1/price-change-explainer-extended.git
cd price-change-explainer-extended
Copy-Item .env.example .env
```

Without Docker: `npm ci` then `npm run build`.

## 2. Configure

Every setting is an environment variable; with Docker Compose they come from `.env`. The ones to set:

| Setting | Value |
| --- | --- |
| `SETUP_TOKEN` | a long random value (for example `[guid]::NewGuid()` twice); needed once to create the first administrator |
| `LLM_API_KEY` | the company's OpenAI key |
| `USE_SAMPLE_DATA` | `false` in production |
| `LEGACY_EXPORTS_HOST_DIR`, `LEGACY_COMPANY_HOST_DIR` | host folders with the SAP exports and the company's Excel files (mounted read-only). Without Docker: `LEGACY_EXPORTS_DIR`, `LEGACY_COMPANY_DIR` |
| `DEMO_ACCOUNTS` | `false` (never `true` in production) |
| `COOKIE_SECURE` | `true` once HTTPS is in front |
| `TRUST_PROXY` | `true` only if the proxy sets `X-Forwarded-For` / `X-Forwarded-Host` |
| `LLM_DAILY_COST_CAP_USD`, `LLM_USER_CALLS_PER_HOUR` | spending limits (defaults US$2 a day, 20 per user per hour) |
| `PRICE_CHANGE_FLAG_PCT` | flag limit for large changes (default 30) |

Optional: `LLM_MODEL` (default gpt-5.6-luna), `LLM_TIMEOUT_SECONDS` (25), `SESSION_HOURS` (8), `LOGIN_MAX_FAILURES` (5),
`LOGIN_LOCK_MINUTES` (15), `API_RATE_PER_MINUTE` (1200), `BACKUP_KEEP` (14), `LOG_LEVEL` (info).

**HTTPS.** Put the app behind the reverse proxy and allow only the proxy to reach port 3000. Example for Caddy:

```
prices.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

Then set `COOKIE_SECURE=true` (secure cookie and HSTS) and restart.

## 3. Start and stop

```powershell
docker compose up -d --build
docker compose ps
docker compose stop
```

Without Docker: `npm start` (stop with Ctrl+C or the service manager; run it under a service manager such as systemd
or NSSM so it restarts).

On start the system opens the database, applies migrations and imports the legacy files if the database has none yet.
On stop it finishes requests and closes the database (exit code 0).

Check it: `curl http://localhost:3000/api/health` returns `{"status":"ok", "database":{"ok":true,...}, "legacyImport":{...}, "ai":{...}}`.
HTTP 503 means the database is not reachable (section 9).

**First administrator:** open `https://<host>/setup`, type the `SETUP_TOKEN`, then the administrator's name, e-mail
and password. After set-up the page cannot be used again; you can remove `SETUP_TOKEN` from `.env`.

**One instance only.** Rate limits and the AI answer cache are kept in memory and the database is a SQLite file, so run one
container. Several instances would need a shared store (Redis) and PostgreSQL first.

## 4. Users

Administration page (administrator only):

- **Create:** name, e-mail, role (supplier, item manager, procurement, administrator) and a first password. A supplier
  also needs its SAP vendor number (from `SE16_LFA1`); that number decides which items and prices it sees. The user
  must change the password at first sign-in. Give the first password by phone or in person, not in the same e-mail as
  the address.
- **Disable:** signs the user out at once and blocks sign-in; history is kept. The last active administrator cannot be
  disabled.
- **Unlock:** after 5 failed sign-ins an account is locked for 15 minutes; Unlock ends it early.
- **Reset password:** sets a new first password; the user must change it.

Every change is in the audit trail.

## 5. Legacy data refresh

When new SAP exports or price lists are dropped into the folders: Administration, Legacy data, **Import again**. The job only reads the
files. Problems (unknown items or suppliers, unreadable rows, Excel/SAP price conflicts) are listed on **Data issues**;
they are flagged, never dropped. After the item manager has entered approved prices in SAP from the approval queue's **Export new approved prices for SAP**, re-import the new SAP export so SAP's cost includes them.

## 6. Backup and restore

**Backup:** Administration, **Back up now**, or:

```powershell
docker compose exec app node scripts/backup.mjs
```

Without Docker: `npm run backup`. It writes a consistent copy (`VACUUM INTO`) to `backups/` in the data folder, checks
it and keeps the newest 14. Copy `backups/` off the server daily (for example with the host's backup software from the
`app-data` volume).

**Restore** (stop the app first):

```powershell
docker compose stop
docker compose run --rm app node scripts/restore.mjs app-<time>.db --yes
docker compose start
```

Without Docker: stop, `npm run restore -- app-<time>.db --yes`, start. The current database is kept as
`backups/pre-restore-<time>.db`, so a restore can be undone. To check a backup without touching the live data:
`node scripts/restore.mjs app-<time>.db --to C:\temp\drill.db`.

After a restore, Administration shows the audit trail as **Intact**. The drill is tested automatically (`tests/api/backup.test.ts`,
[evidence](evidence/backup-restore-drill.md)).

## 7. Rotating secrets

| Secret | How to rotate |
| --- | --- |
| OpenAI key | Create a new key at platform.openai.com/api-keys, put it in `LLM_API_KEY`, `docker compose up -d` (restart), check one explanation, then revoke the old key. Installed copy: Administration, Settings, paste, Test key, Save |
| `SETUP_TOKEN` | Only used before set-up. Remove it or change it; it has no effect afterwards |
| User passwords | Users change their own (Password page); administrators reset them (section 4) |
| Sessions | Disabling a user ends that user's sessions. To sign everyone out: back up, stop, `docker compose run --rm app node -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/app.db').exec('DELETE FROM sessions')"`, start |

If a key may have leaked, revoke it first, then rotate.

## 8. Reading the logs

```powershell
docker compose logs -f app
```

Without Docker: the console of `npm start`. One JSON object per line:

```json
{"ts":"2026-12-07T04:51:02.114Z","level":"info","msg":"request","requestId":"6f1c...","method":"POST","path":"/api/manager/submissions/12/decision","status":200,"ms":14.2,"userId":3,"role":"item_manager"}
```

- Find one request: every response carries an `X-Request-Id` header (browser developer tools, Network); search the log for it (`docker compose logs app | Select-String <id>`).
- `level` `warn` and `error` go to stderr. Set `LOG_LEVEL=debug` for more detail.
- Logs never contain passwords, keys, session tokens, cookies, e-mail addresses or supplier free text (redacted in `server/utils/log.ts`).
- AI calls: `logs/run_log.jsonl` in the data folder (input, output, tokens, time, cost) and Administration (calls and
  spend today).
- Who did what: the **Audit trail** page (filter by action or user).

## 9. When something is down

**The AI service is down, slow, out of credit, or the key is rejected.** Nothing to do urgently: procurement still gets
the full comparison and the reasons, with the program's own answer and a note saying why the AI was not used. Then:
check status.openai.com; check the account's credit; check the key (section 7). If the daily cap is reached, the AI is
used again the next day (Malaysia time) or after you raise `LLM_DAILY_COST_CAP_USD` and restart.

**The database is not reachable** (`/api/health` returns 503, pages show an error):
1. `docker compose ps` and `docker compose logs app`: look for `database` errors.
2. Disk full? Free space; the database needs room for its WAL file.
3. File damaged? Stop, restore the newest backup (section 6), start, check `/api/health` and the audit chain.
4. Submissions made after that backup are lost: ask the suppliers concerned to submit again (their notifications and
   the audit trail of the restored copy show what is missing).

**The legacy import fails** (Administration shows the import as failed): the old data stays in use. Read the message
and **Data issues**; usually a file was replaced while being copied, has a new layout, or the folder path changed.

**Sign-in fails for everyone:** check the clock of the server (sessions use it), `COOKIE_SECURE=true` without HTTPS
(the browser will not send the cookie), and the proxy forwarding the `Host` header.
