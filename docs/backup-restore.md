# Backups, upgrades & restore

Your data lives in **one SQLite file per account** plus that account's images,
and a small **control database** (accounts, invites, API keys, audit). The
server protects all of it in three layers:

| Layer | When | Where |
|---|---|---|
| **Pre-upgrade snapshot** | automatically, before *any* database schema change | `BACKUP_DIR/pre-upgrade/<time>-to-v<version>/` |
| **Daily backup** | every day after `BACKUP_HOUR` (and on demand) | `BACKUP_DIR/snapshots/<time>/` |
| **Per-account export** | whenever a user clicks *Settings → Download my data* | the user's own computer (`.zip`) |

`BACKUP_DIR` defaults to `${DATA_DIR}/backups`. **Put it on a separate volume
or disk** (the self-host compose file does this for you) so a lost data volume
doesn't take the backups with it — and copy it off the machine (see below).

## What the server guarantees on upgrade

When a new version starts:

1. The control DB and **every** account's DB are checked (`PRAGMA quick_check`).
   A damaged file is never migrated.
2. If a database needs schema changes, a consistent copy is written to
   `pre-upgrade/` **first** (`VACUUM INTO`, safe while running), with a
   `manifest.json` noting the from-version.
3. Migrations run inside a transaction — they either fully apply or not at all.
4. Each database is stamped with the version that last wrote it (`app_meta`).
5. If the data was written by a **newer** version than the one starting (you
   rolled back the image), the server **refuses to start** and tells you which
   version to install or which pre-upgrade backup to restore. This prevents an
   old binary from silently misreading new data. (Override:
   `ALLOW_DOWNGRADE=true` — only if you know the change was compatible.)
6. One broken account never blocks the others: it is marked unavailable (its
   users get a clear "workspace unavailable" message) while everyone else works.

`GET /api/health` reports `version`, `schema` levels and `unavailableAccounts`.

## Daily backups

A backup folder contains:

```
snapshots/2026-09-29T03-00-00/
  manifest.json              version, reason, integrity result per database
  control.db
  users/<id>/lifebook.db
  users/<id>/assets/…        images (hard-linked when possible — cheap)
```

Every copied database is re-opened and integrity-checked; the admin page
(**Admin → Backups**) shows the last result and has a **Back up now** button.
Retention: `BACKUP_RETENTION_DAYS` (default 14), but the newest 3 snapshots are
always kept. Pre-upgrade copies are kept 90 days (newest 5 always).

Settings (environment):

| Variable | Default | Meaning |
|---|---|---|
| `BACKUP_DIR` | `${DATA_DIR}/backups` | where backups go — use its own volume |
| `BACKUP_ENABLED` | `true` | daily backups on/off |
| `BACKUP_HOUR` | `3` | local hour after which the daily backup runs |
| `BACKUP_RETENTION_DAYS` | `14` | how long daily snapshots are kept |

### Off-site copies

Backups on the same machine protect against mistakes, not against losing the
machine. Sync `BACKUP_DIR` elsewhere, e.g. with rclone from the host's cron:

```bash
# /etc/cron.d/dreamward-offsite — 04:30 daily, after the 03:00 backup
30 4 * * * root rclone sync /var/lib/docker/volumes/dreamward_backups/_data remote:dreamward-backups
```

or with restic (encrypted, deduplicated):

```bash
restic -r s3:s3.amazonaws.com/my-bucket/dreamward backup /path/to/backups
```

Also keep a copy of your `.env` somewhere safe (a password manager): without
`KEY_ENCRYPTION_SECRET`, stored AI provider keys can't be decrypted (the data
itself is unaffected — users would just re-enter their keys).

## The admin CLI

Shipped in the server image:

```bash
docker compose exec api node dist/scripts/admin.js <command>
```

| Command | What it does |
|---|---|
| `status` | version, schema levels, accounts, unavailable accounts, last backup |
| `backup` | full verified backup now |
| `backups` | list snapshots and pre-upgrade copies |
| `verify` | integrity-check every database (read-only) |
| `migrate` | upgrade every database now (snapshot first) |
| `restore <folder> [--user N] --yes` | restore a backup folder — **stop the server first** |
| `export-user <id> <file.zip>` | write an account's export archive |
| `import-user <id> <file.zip> --yes` | replace an account's book with an export |

## Restoring

**Change for self-hosters.** With the updated `dreamward-ctl`, both
`restore` and `rollback` with a data snapshot leave **api and web stopped**.
The wrapper uses the current recovery image before switching back to an
older release. A failed update that automatically restores a snapshot exits
with **status 2**, meaning the previous release is pinned and an operator
must verify the restored data and restart it. A failed stop cancels
recovery. If the recovery image or restore fails, keep access closed and
resolve the error before retrying. Rollback without a snapshot still
restarts the previous version and checks its health automatically.

**Before recovery**, stage the matching images locally, isolate the recovery
host and block both inbound and outbound traffic, including DNS, local
providers, proxies and tunnels. Pause external jobs, agents, sync and
backup uploads. Stop api and web and disable any supervisor that can
restart them. Use separate data and backup volumes for drills. Keep the
original backup untouched.

Older wrappers can restart immediately, including during automatic rollback
from an update launched with an older wrapper. Check the installed wrapper
before upgrading. If it can restart after restoring data, use the offline
commands below with the updated recovery tool. Never let an older wrapper
start a restored copy for verification.

### Offline verification

**Keep api and web stopped until the operator approves normal startup.**
Even with ingress closed, a normal API process checks every five minutes
for scheduled backups and AI routines. A restored routine can send book
content to a configured provider and apply changes automatically.
`BACKUP_ENABLED=false` alone leaves routines enabled. Network isolation
alone still allows local writes. Use both process and network isolation.

For the shipped Compose stack, save this temporary override as
`recovery-offline.yml` beside `docker-compose.yml`. Use a Compose version
that supports `!reset`. If you use other Compose files, preserve them in
their usual order with this override last. Check the project, volumes,
mounts and pinned images locally. Never log a resolved config with secrets.

```yaml
services:
  api:
    network_mode: none
    networks: !reset {}
    extra_hosts: !reset []
    restart: "no"
    healthcheck:
      disable: true
    environment:
      BACKUP_ENABLED: "false"
    command: ["node", "dist/scripts/admin.js", "verify"]
```

Use these commands on the isolated host. Stop immediately on any error,
including a failed service stop, rejected override or missing image.
Confirm both services are stopped before invoking the one-shot CLI.

```bash
offline_api() {
  docker compose -f docker-compose.yml -f recovery-offline.yml \
    run --rm --no-deps --pull never -T api "$@"
}
docker compose stop api web
# If a restore is needed, use one of the restore examples below first.
offline_api node dist/scripts/admin.js verify
```

The one-shot CLI checks existing databases without starting the server or
migrating them. Match the reported control and user databases against the
backup manifest. An empty or partial installation can pass integrity checks.
Check assets, account counts and the pinned schema version separately.
Use this same procedure after `dreamward-ctl restore`, a snapshot rollback
or an automatic rollback returning 2, including when pinned back to 0.9.1.

For a functional check, use **a separate disposable copy** of the restored
volumes with the matching binary. Switch the isolated project to those
copies and repeat the CLI checks first. Boot can seed or migrate the copy.
On this release and 0.9.1, the following command constructs the app in process
without opening a listener or starting the scheduler. Use only the CLI
checks if the older build lacks this behavior.

```bash
offline_api node --input-type=module <<'NODE'
import { existsSync } from 'node:fs';
import { buildServer } from './dist/server.js';
if (!existsSync(process.env.DATA_DIR + '/control.db')) throw new Error('Missing restored control database');
const { app } = await buildServer();
try {
  const response = await app.inject({ method: 'GET', url: '/api/health' });
  const health = response.json();
  if (response.statusCode !== 200 || !health.ok || health.unavailableAccounts !== 0) {
    throw new Error('Recovery health check failed');
  }
  console.log(health.version, health.schema);
} finally {
  await app.close();
}
NODE
```

Use the same in-process approach for authorized sign-in and revoked-key
checks. Keep credentials and responses private. Do not open the web app,
run a routine, test a provider, request a briefing or invoke an automation
during verification. Review restored schedules, automatic approvals,
provider destinations and pending work before permitting any execution.

### Permission review

The restore command in this version expires selected access when a book
is replaced.

- With `--user N`, or a folder containing only book files, the command
  revokes selected access for each affected account before replacing its
  book. Other accounts and key scopes keep their existing permissions.
- When restoring `control.db`, the command revokes **all** selected access
  in a staging copy before installation. It leaves the source backup intact
  and does not migrate older snapshots. Owners must select records again
  and issue new keys.
- **Other permissions return to their state at the time of the backup.**
  A later revocation of a read, write, calendar or draft key can be lost.
  Before reopening access, compare and reapply every subsequent change to
  keys, accounts and invitations. If the revocation history is incomplete
  or the number of affected keys is unknown, revoke and reissue all
  potentially affected keys. Verify disabled accounts, expired or withdrawn
  invites and rejected credentials before reconnecting. Older restore
  commands and manual file copies require this review for every scope.

Switch back to the actual restore target and apply the reviewed changes offline.
Changes made on a disposable copy do not transfer. Recheck the target
and keep it stopped if any permission, routine or provider is unverified.

### A whole installation (e.g. roll back an upgrade)

Keep services stopped. Use the [offline setup](#offline-verification) above.

```bash
# Set FOLDER to the selected pre-upgrade directory name listed by backups.
offline_api node dist/scripts/admin.js backups
offline_api node dist/scripts/admin.js restore "/backups/pre-upgrade/${FOLDER:?choose a backup folder}" --yes
# Pin the matching previous image after restore and before offline verification.
```

`restore` first copies whatever it overwrites to `BACKUP_DIR/pre-restore/`, so
a restore itself can be undone.

### One account only

Keep services stopped. Use the [offline setup](#offline-verification) above.

```bash
# Set FOLDER to the selected snapshot directory name. This example restores account 3.
offline_api node dist/scripts/admin.js restore "/backups/snapshots/${FOLDER:?choose a snapshot folder}" --user 3 --yes
```

### Manual restart after approval

Only after the operator approves the verified permissions, provider
destinations, scheduled jobs and automatic changes, start the normal
stack with `docker compose up -d` using the regular Compose files. Due
work may run on the first tick. Restore only approved outbound routes
and check service health before reopening ingress or resuming external jobs.

### A user restoring their own book

In the app: **Settings → Your data → Import a book** with a previously
downloaded export. The current book is moved to `BACKUP_DIR/pre-import/` (never
deleted). An export from an older version is upgraded on import; an export
from a *newer* version is refused until the server is upgraded. Both the
app and `import-user` revoke that account's selected keys after validation
and backup, before swapping files. If the swap fails, issue fresh keys.
Review other active keys before import because they keep their permissions.

## Disaster recovery (new machine)

1. Install as usual (see the self-hosting guide).
2. Restore your saved `.env` (same `JWT_SECRET` / `KEY_ENCRYPTION_SECRET`).
3. Copy your off-site `BACKUP_DIR` to the new backup volume.
4. With services stopped, follow [offline verification](#offline-verification)
   and restore the latest complete snapshot. Finish the [permission review](#permission-review)
   before requesting approval to restart.
