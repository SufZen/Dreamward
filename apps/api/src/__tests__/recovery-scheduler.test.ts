import { afterAll, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = mkdtempSync(join(tmpdir(), 'dreamward-recovery-'));
Object.assign(process.env, {
  NODE_ENV: 'production', DATA_DIR: join(root, 'data'), BACKUP_DIR: join(root, 'backups'),
  BACKUP_ENABLED: 'true', BACKUP_HOUR: '0', PUBLIC_ORIGIN: 'https://fixture.invalid', COOKIE_SECURE: 'true',
  JWT_SECRET: 'offline-fixture-only-offline-fixture-only', KEY_ENCRYPTION_SECRET: 'offline-fixture-only',
  DREAMWARD_EMAIL: 'owner@test.local', DREAMWARD_PASSWORD: 'test-only-recovery', MAX_USERS: '1',
});

const { buildServer } = await import('../server');
const { closeControlDb } = await import('../db/control');
const { openUserDb, closeAllUserDbs } = await import('../db/registry');
const { schema } = await import('../db/client');
const { startScheduler, stopScheduler } = await import('../services/scheduler');
const { isBackupDue, lastBackup } = await import('../services/backup');

afterAll(() => {
  stopScheduler();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  closeAllUserDbs();
  closeControlDb();
  rmSync(root, { recursive: true, force: true });
});

it('keeps the offline check idle even with a due backup and an auto-applying routine', async () => {
  const proposal = { type: 'create_action', summary: 'Test', payload: { title: 'Synthetic step' } };
  const provider = vi.fn(async (_url: string, init: RequestInit) => {
    if (!JSON.parse(String(init.body)).stream) return Response.json({ choices: [{ message: { content: 'Briefing' } }] });
    const content = '```json\n' + JSON.stringify({ proposals: [proposal] }) + '\n```';
    const chunk = { choices: [{ delta: { content }, finish_reason: 'stop' }] };
    return new Response('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  });
  vi.stubGlobal('fetch', provider);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

  const seed = await buildServer();
  const source = openUserDb(1).db;
  source.insert(schema.llmProviders).values({
    id: 'mock', name: 'Mock', model: 'fixture', baseUrl: 'http://127.0.0.1:1/v1', toolsMode: 'off', isActive: 1,
  }).run();
  source.insert(schema.agentRoutines).values({
    id: 'daily_plan', kind: 'daily_plan', enabled: 1, autoApprove: 1, scheduleHour: 0,
  }).run();
  await seed.app.close();
  closeAllUserDbs();
  closeControlDb();

  // The recovery guide uses buildServer and inject, never startServer.
  const { app } = await buildServer();
  const db = openUserDb(1).db;
  expect((await app.inject({ url: '/api/health' })).json()).toMatchObject({ ok: true, unavailableAccounts: 0 });
  expect(app.server.listening).toBe(false);
  expect(isBackupDue()).toBe(true);
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(provider).not.toHaveBeenCalled();
  expect(lastBackup()).toBeNull();
  expect(db.select().from(schema.agentRoutines).get()?.lastRunAt).toBeNull();
  expect(db.select().from(schema.actions).all()).toHaveLength(0);
  await app.close();

  // Positive control for the normal startup step after operator approval.
  startScheduler();
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  expect(lastBackup()).toMatchObject({ reason: 'scheduled', ok: true });
  expect(provider).toHaveBeenCalledTimes(2);
  expect(db.select().from(schema.agentRoutines).get()?.lastStatus).toBe('ok: 1 proposals, 1 applied');
  expect(db.select().from(schema.actions).all()).toMatchObject([{ title: 'Synthetic step' }]);
});
