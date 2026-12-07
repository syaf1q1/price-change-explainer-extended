# Backup and restore drill (PR-5)

Date: 2026-12-07. Two drills, both passed.

## 1. Automated drill (runs in `npm test` and in CI)

[tests/api/backup.test.ts](../../tests/api/backup.test.ts) starts the production build with an empty data folder and:

1. creates the administrator, signs in as a supplier and makes **submission A**;
2. runs `node scripts/backup.mjs` (integrity `ok`);
3. makes **submission B** after the backup;
4. stops the system, runs `node scripts/restore.mjs <backup> --yes` over the live database: `matchesBackup: true`,
   same row counts as the backup;
5. starts the system again: the supplier's history **contains A and not B**, and the administrator's page shows the
   audit chain **intact**.

```
✓ tests/api/backup.test.ts > backup and restore > restores the database exactly as it was at the backup 5579ms
Test Files  1 passed (1)
     Tests  1 passed (1)
```

## 2. Operator drill (restore to a copy, as in runbook section 6)

On a copy of the development database, the commands an operator runs:

```powershell
npm run backup
npm run restore -- app-20261207-050509.db --to C:\temp\restored.db
```

Backup output (shortened):

```json
{ "integrity": "ok", "bytes": 372736,
  "counts": { "users": 6, "submissions": 1, "audit_log": 29, "materials": 39, "price_conditions": 370, "import_runs": 24 },
  "lastAudit": { "id": 29, "hash": "58cf0d2597611be1" } }
```

Restore output (shortened):

```json
{ "integrity": "ok",
  "counts": { "users": 6, "submissions": 1, "audit_log": 29, "materials": 39, "price_conditions": 370, "import_runs": 24 },
  "lastAudit": { "id": 29, "hash": "58cf0d2597611be1" },
  "matchesBackup": true }
```

The restored copy has the same rows and the same last audit hash as the backup. Restoring over the live database keeps
the previous database as `backups/pre-restore-<time>.db`.

The Docker image was also checked: the data in the `app-data` volume survived `docker compose down` and `up` (the
container is removed, the volume is kept).
