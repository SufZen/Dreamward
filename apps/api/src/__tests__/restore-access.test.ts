import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { CONTROL_MIGRATIONS } from '../db/control';

let root: string, snapshot: string, live: string;
const control = (dir: string) => join(dir, 'control.db');
const book = (dir: string, user: number) => join(dir, 'users', String(user), 'lifebook.db');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dw-offline-restore-'));
  snapshot = join(root, 'snapshot');
  live = join(root, 'live');
  mkdirSync(snapshot);
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function prepareSnapshot(version = CONTROL_MIGRATIONS.length) {
  const db = new Database(control(snapshot));
  try {
    for (const migration of CONTROL_MIGRATIONS.slice(0, version)) db.exec(migration);
    db.pragma(`user_version = ${version}`);
    for (const user of [1, 2]) {
      mkdirSync(join(snapshot, 'users', String(user)), { recursive: true });
      const sqlite = new Database(book(snapshot, user));
      sqlite.exec('CREATE TABLE marker (name TEXT)');
      sqlite.close();
      for (const scope of ['read', 'write', 'propose', ...(version > 1 ? ['alignment'] : [])]) {
        db.prepare('INSERT INTO api_keys (user_id, scope, name, token_hash, token_prefix) VALUES (?, ?, ?, ?, ?)')
          .run(user, scope, 'test', scope + user, 'test');
      }
    }
    if (version > 1) db.exec("UPDATE api_keys SET alignment_selection = '{}' WHERE scope = 'alignment'");
  } finally {
    db.close();
  }
}

function restore(...args: string[]) {
  execFileSync(process.execPath, ['--import', 'tsx', 'src/scripts/admin.ts', 'restore', snapshot, ...args, '--yes'], {
    env: { ...process.env, NODE_ENV: 'test', DATA_DIR: live, BACKUP_DIR: join(root, 'safety'), JWT_SECRET: 'test-only-offline-restore' },
    stdio: 'pipe',
  });
}

it.each([true, false])('invalidates selections on offline restore (one user only = %s)', (oneUser) => {
  prepareSnapshot();
  cpSync(snapshot, live, { recursive: true });
  const original = readFileSync(control(snapshot));
  if (!oneUser) {
    // A key revoked after the snapshot must not regain access.
    const before = new Database(control(live));
    before.exec("UPDATE api_keys SET revoked_at = 1, alignment_selection = NULL WHERE scope = 'alignment' AND user_id = 2");
    before.close();
  }
  rmSync(book(live, 1));
  restore(...(oneUser ? ['--user', '1'] : []));
  expect(readFileSync(book(live, 1))).toEqual(readFileSync(book(snapshot, 1)));
  expect(readFileSync(control(snapshot))).toEqual(original);
  const db = new Database(control(live), { readonly: true });
  try {
    const rows = db.prepare("SELECT user_id, revoked_at, alignment_selection FROM api_keys WHERE scope = 'alignment' ORDER BY user_id").all();
    expect(rows).toEqual([
      { user_id: 1, revoked_at: expect.any(Number), alignment_selection: null },
      { user_id: 2, revoked_at: oneUser ? null : expect.any(Number), alignment_selection: oneUser ? '{}' : null },
    ]);
    expect(db.prepare("SELECT count(*) FROM api_keys WHERE scope != 'alignment' AND revoked_at IS NULL").pluck().get()).toBe(6);
  } finally {
    db.close();
  }
}, 30_000);

it('restores a pre-selection control snapshot without migrating it', () => {
  prepareSnapshot(1);
  restore();
  expect(readFileSync(control(live))).toEqual(readFileSync(control(snapshot)));
}, 30_000);
