import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import type { AlignmentOptions, AlignmentSelection } from '@dreamward/shared';

const root = mkdtempSync(join(tmpdir(), 'dreamward-selection-'));
process.env.NODE_ENV = 'test';
process.env.DATA_DIR = join(root, 'data');
process.env.BACKUP_DIR = join(root, 'backups');
process.env.JWT_SECRET = 'selection-test-only-selection-test-only';
process.env.DREAMWARD_EMAIL = 'owner@test.local';
process.env.DREAMWARD_PASSWORD = 'selection-test-only';

const { buildServer } = await import('../server');
const { getControlDb, controlSchema, closeControlDb } = await import('../db/control');
const { schema } = await import('../db/client');
const { provisionUser, closeAllUserDbs, openUserDb } = await import('../db/registry');
const { exportAccount, importAccount } = await import('../services/portability');
let app: Awaited<ReturnType<typeof buildServer>>['app'];
let owner: string, other: string, token: string, keyId: number;
let selection: AlignmentSelection;
const minimal: AlignmentSelection = {
  chapterId: null, sectionIds: [], visionIds: [], goalIds: ['g'], actions: [], board: null,
};
const bearer = (t: string) => ({ authorization: 'Bearer ' + t });
const get = (path: string, t = token) => app.inject({ url: '/api/v1' + path, headers: bearer(t) });
const sessions = new Map<string, string>();
const create = (cookie: string, selection?: unknown, scope = 'alignment', bookSession = sessions.get(cookie)) => app.inject({
  method: 'POST', url: '/api/api-keys', headers: { cookie },
  payload: { name: 'private-key-name', scope, selection, bookSession: selection ? bookSession : undefined },
});
const optionsFor = async (cookie: string) =>
  (await app.inject({ url: '/api/api-keys/alignment-options', headers: { cookie } })).json<AlignmentOptions>();
const revoke = (cookie: string, id: number) =>
  app.inject({ method: 'DELETE', url: '/api/api-keys/' + id, headers: { cookie } });

async function login(email: string) {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.DREAMWARD_PASSWORD! },
  });
  return 'lb_session=' + res.cookies.find((c) => c.name === 'lb_session')!.value;
}

beforeAll(async () => {
  ({ app } = await buildServer());
  const db = getControlDb();
  const first = db.select().from(controlSchema.controlUsers).get()!;
  const second = db.insert(controlSchema.controlUsers)
    .values({ email: 'other@test.local', passwordHash: first.passwordHash, role: 'user', status: 'active' }).returning().get();
  const tenant = provisionUser(second.id).db;
  tenant.insert(schema.goals).values([{ id: 'g', title: 'Second account' }, { id: 'foreign', title: 'Private' }]).run();
  owner = await login(first.email);
  other = await login(second.email);
  const user = openUserDb(first.id).db;
  user.insert(schema.lifeChapters).values({
    id: 'chapter', title: 'Practice', intention: 'Keep a rhythm', focusCategoryIds: ['career'],
    maintenanceCategoryIds: ['private'], notNow: ['private'], noLongerAcceptable: ['private'], startDate: 1000,
  }).run();
  user.insert(schema.goals).values([
    { id: 'g', title: 'Read a book', categoryId: 'career', status: 'partial', description: 'private-description' },
    { id: 'g2', title: 'Stretch' }, { id: 'hidden', title: 'private-goal' },
  ]).run();
  user.insert(schema.actions).values([
    { id: 'a', goalId: 'g', title: 'Read one chapter', description: 'private-action', sourceProposalId: 'private' },
    { id: 'b', goalId: 'g', linkedType: 'goal', linkedId: 'g', title: 'Pick a book', status: 'done', completedAt: Date.now() },
    { id: 'hidden', goalId: 'g', title: 'private-action', status: 'done', completedAt: Date.now() },
    { id: 'deleted', goalId: 'g', title: 'private-deleted', deletedAt: 1 },
    { id: 'other-link', goalId: 'g', linkedType: 'section', linkedId: 's', title: 'private-link' },
  ]).run();
  user.insert(schema.journalEntries).values({ id: 'j', title: 'private-journal', bodyRichtext: 'private-journal' }).run();
  user.insert(schema.agentMemory).values({ id: 'm', content: 'private-memory' }).run();
  user.insert(schema.briefings).values({
    id: 'f', briefingDate: '2026-02-01', model: 'fixture', digestVersion: 1, content: 'private-briefing',
  }).run();
  user.insert(schema.moodboards).values([
    { id: 'board', title: 'Outdoors', visionStatement: 'Walk more', background: { path: 'private' } },
    { id: 'hidden', title: 'private-board' },
  ]).run();
  user.insert(schema.assets).values({
    id: 'private-asset', originalPath: 'private-path', webPath: 'private-web', thumbPath: 'private-thumb',
    mime: 'image/png', width: 1, height: 1, bytes: 1, source: 'upload', alt: 'private-alt',
  }).run();
  user.insert(schema.moodboardItems).values({ id: 'tile', moodboardId: 'board', assetId: 'private-asset', x: 17, zIndex: 3 }).run();
  user.insert(schema.moodboardTextItems).values([
    { id: 'caption', moodboardId: 'board', text: 'Fresh air', zIndex: 2, y: 11 },
    { id: 'other', moodboardId: 'hidden', text: 'private-caption' },
  ]).run();
  const sections = schema.categorySections;
  const sectionFilter = (type: string) => and(eq(sections.categoryId, 'career'), eq(sections.sectionType, type));
  user.update(sections).set({ bodyRichtext: '<p>Build <a href="private">tools</a></p>' }).where(sectionFilter('vision')).run();
  user.update(sections).set({ content: { statement: 'I build', hidden: 'private' } }).where(sectionFilter('identity')).run();
  user.update(schema.lifeVisionPrompts).set({ answerRichtext: '<p>A sunny day</p>' })
    .where(eq(schema.lifeVisionPrompts.id, 'ideal_day')).run();

  const options = await optionsFor(owner);
  sessions.set(owner, options.bookSession);
  sessions.set(other, (await optionsFor(other)).bookSession);
  expect(options.actions.map((a) => a.id).sort()).toEqual(['a', 'b', 'hidden']);
  const preview = await app.inject({ url: '/api/api-keys/alignment-board/board', headers: { cookie: owner } });
  expect(preview.body).not.toContain('private');
  selection = {
    chapterId: options.chapter!.id, sectionIds: options.sections.filter((s) => s.categoryId === 'career').map((s) => s.id),
    visionIds: ['ideal_day'], goalIds: ['g', 'g2'], actions: [{ id: 'a', goalId: 'g' }, { id: 'b', goalId: 'g' }],
    board: { id: 'board', revision: preview.json().revision },
  };
  const result = await create(owner, selection);
  expect(result.statusCode).toBe(200);
  ({ token, key: { id: keyId } } = result.json());
});

afterAll(async () => {
  await app.close();
  closeAllUserDbs();
  closeControlDb();
  rmSync(root, { recursive: true, force: true });
});

describe('owner-selected read access', () => {
  it('requires a nonempty selection of eligible records in the owner account', async () => {
    for (const invalid of [
      undefined, { ...minimal, goalIds: [] }, { ...minimal, goalIds: ['foreign'] },
      { ...minimal, journalIds: ['j'] }, { ...minimal, sectionIds: ['missing'] },
      { ...minimal, actions: [{ id: 'a', goalId: 'g2' }] }, { ...minimal, actions: [{ id: 'deleted', goalId: 'g' }] },
      { ...minimal, actions: [{ id: 'other-link', goalId: 'g' }] },
      { ...minimal, board: { ...selection.board, id: 'hidden' } },
    ]) expect((await create(owner, invalid)).statusCode).toBe(400);
    expect((await create(owner, selection, 'read')).statusCode).toBe(400);
    expect((await create(other, selection)).statusCode).toBe(400);
    expect((await revoke(other, keyId)).statusCode).toBe(404);
  });

  it('reports the dedicated scope without identity and denies all broader capabilities', async () => {
    expect(token.startsWith('dwa_')).toBe(true);
    expect((await get('/whoami')).json()).toEqual({
      user: null, key: { name: null, scope: 'alignment' }, server: { version: expect.any(String), schema: expect.any(Number) },
    });
    for (const path of ['/overview', '/search?q=private', '/briefings/latest', '/journal', '/moodboards',
      '/moodboards/hidden', '/moodboards/board', '/goals/summary', '/goals/progress', '/actions', '/chapters/current',
      '/categories/career', '/life-vision', '/ikigai']) expect((await get(path)).statusCode, path).toBe(403);
    for (const url of ['/api/api-keys/alignment-options', '/api/api-keys/alignment-board/hidden', '/api/proposals', '/media/private-web']) {
      expect((await app.inject({ url, headers: bearer(token) })).statusCode).toBe(401);
    }
    expect((await app.inject({ url: '/api/feeds/calendar.ics?key=' + token })).statusCode).toBe(403);
    for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const path = { HEAD: 'alignment', POST: 'drafts', PUT: 'goals/g', PATCH: 'actions/reorder', DELETE: 'goals/g' }[method];
      expect((await app.inject({ method, url: '/api/v1/' + path, headers: bearer(token) })).statusCode).toBe(403);
    }
    const doc = (await app.inject({ url: '/api/v1/openapi.json' })).json();
    for (const path of ['/alignment', '/alignment/board']) {
      expect(doc.paths[path].get.responses['200']).toBeTruthy();
      for (const scope of ['read', 'write', 'propose']) {
        expect((await get(path, (await create(owner, undefined, scope)).json().token)).statusCode).toBe(403);
      }
    }
  });

  it('isolates same-ID tenants and keys, even after broad lookups and cached briefings', async () => {
    const broad = (await create(owner, undefined, 'read')).json().token;
    for (const path of ['/overview?detail=full', '/search?q=private', '/briefings/latest']) {
      expect((await get(path, broad)).body).toContain('private');
    }
    const narrow = (await create(owner, minimal)).json().token;
    const different = (await create(other, minimal)).json().token;
    const [first, second, third] = await Promise.all([get('/alignment'), get('/alignment', different), get('/alignment', narrow)]);
    expect(first.headers['cache-control']).toBe('private, no-store');
    expect(first.body).not.toMatch(/private|Second account|hidden/);
    expect(first.json()).toMatchObject({
      source: 'selected_records', chapter: { title: 'Practice', startDate: 1000 },
      suggestion: {
        daily: { actionId: 'a', goalId: 'g', chapterId: 'chapter', sectionIds: selection.sectionIds.slice().sort() },
        choices: ['do', 'skip', 'rest'], weekly: { completedActionIds: ['b'], openActionIds: ['a'] },
      },
      sections: expect.arrayContaining([expect.objectContaining({ text: 'Build tools' }), expect.objectContaining({ identity: { statement: 'I build' } })]),
      visions: [{ text: 'A sunny day' }], actions: expect.arrayContaining([expect.objectContaining({ title: 'Pick a book' })]),
    });
    expect(first.json().progress.find((p: { goalId: string }) => p.goalId === 'g')).toMatchObject({
      source: 'selected_actions', totalActions: 2, doneActions: 1, doneThisWeek: 1, pct: 50,
    });
    expect(second.json().goals).toMatchObject([{ id: 'g', title: 'Second account' }]);
    expect(third.json()).toMatchObject({ goals: [{ title: 'Read a book' }], chapter: null, actions: [], sections: [], visions: [],
      progress: [{ totalActions: 0, pct: null }], suggestion: { daily: null, weekly: { completedActionIds: [], openActionIds: [] } } });
    expect((await get('/alignment/board', narrow)).statusCode).toBe(404);
    expect((await get('/alignment?goalId=hidden')).statusCode).toBe(400);
  });

  it('pins the board projection without asset paths, descriptions or a selectable ID', async () => {
    const res = await get('/alignment/board');
    expect(res.body).not.toMatch(/private|assetId|background|crop/);
    expect(res.json()).toMatchObject({ title: 'Outdoors', imageAvailable: false, items: [
      { kind: 'text', text: 'Fresh air', y: 11, zIndex: 2 }, { kind: 'image', x: 17, zIndex: 3 },
    ] });
    expect((await get('/alignment/board?id=hidden')).statusCode).toBe(400);
    const db = openUserDb(1).db;
    db.update(schema.moodboards).set({ updatedAt: Date.now() }).where(eq(schema.moodboards.id, 'board')).run();
    expect((await get('/alignment/board')).statusCode).toBe(200);
    db.delete(schema.moodboardTextItems).where(eq(schema.moodboardTextItems.id, 'caption')).run();
    expect((await get('/alignment/board')).statusCode).toBe(404);
    db.insert(schema.moodboardTextItems).values({ id: 'caption', moodboardId: 'board', text: 'private-new', zIndex: 2, y: 11 }).run();
    expect((await get('/alignment/board')).statusCode).toBe(404);
    expect((await create(owner, selection)).statusCode).toBe(400);
    db.update(schema.moodboardTextItems).set({ text: 'Fresh air' }).where(eq(schema.moodboardTextItems.id, 'caption')).run();
    expect((await get('/alignment/board')).statusCode).toBe(200);
    db.update(schema.moodboardItems).set({ x: 22 }).where(eq(schema.moodboardItems.id, 'tile')).run();
    expect((await get('/alignment/board')).statusCode).toBe(404);
  });

  it('reflects edits but omits relinked and deleted actions, closed chapters and new rows', async () => {
    const db = openUserDb(1).db;
    db.update(schema.goals).set({ title: 'Updated' }).where(eq(schema.goals.id, 'g')).run();
    db.update(schema.actions).set({ goalId: 'g2', linkedType: 'goal', linkedId: 'g2' }).where(eq(schema.actions.id, 'a')).run();
    db.update(schema.actions).set({ deletedAt: Date.now() }).where(eq(schema.actions.id, 'b')).run();
    db.insert(schema.actions).values({ id: 'new', goalId: 'g', title: 'private' }).run();
    db.update(schema.lifeChapters).set({ status: 'closed' }).run();
    const res = await get('/alignment');
    expect(res.json().goals[0].title).toBe('Updated');
    expect(res.json()).toMatchObject({ actions: [], chapter: null, progress: [{ totalActions: 0 }, { totalActions: 0 }] });
  });

  it('revokes only the selected key on the next request and fails closed on corrupt grants', async () => {
    const otherKey = (await create(owner, minimal)).json();
    expect((await revoke(owner, keyId)).statusCode).toBe(200);
    for (const path of ['/whoami', '/alignment', '/alignment/board']) expect((await get(path)).statusCode).toBe(401);
    expect((await get('/alignment', otherKey.token)).statusCode).toBe(200);
    for (const patch of [{ alignmentSelection: 'invalid' }, { alignmentSelection: null }, { scope: 'write' }]) {
      getControlDb().update(controlSchema.apiKeys).set(patch).where(eq(controlSchema.apiKeys.id, otherKey.key.id)).run();
      expect((await get('/whoami', otherKey.token)).statusCode).toBe(401);
    }
  });

  it('expires all selections and open pickers before a replacement book can reuse their IDs', async () => {
    const a = (await create(owner, minimal)).json();
    const b = (await create(owner, { ...minimal, visionIds: ['ideal_day'] })).json();
    const unaffected = (await create(other, minimal)).json();
    const proposals = (await create(owner, undefined, 'propose')).json();
    expect((await create(owner, minimal, 'alignment', sessions.get(other))).statusCode).toBe(400);
    expect(() => importAccount(1, new Uint8Array())).toThrow();
    expect((await get('/alignment', a.token)).json().goals[0].id).toBe('g');
    expect((await get('/alignment', b.token)).json().visions[0].text).toBe('A sunny day');

    openUserDb(2).db.update(schema.lifeVisionPrompts).set({ answerRichtext: 'Different book' })
      .where(eq(schema.lifeVisionPrompts.id, 'ideal_day')).run();
    importAccount(1, exportAccount(2, null).zip);
    for (const issued of [a, b]) {
      for (const path of ['/whoami', '/alignment', '/alignment/board']) expect((await get(path, issued.token)).statusCode).toBe(401);
      const row = getControlDb().select().from(controlSchema.apiKeys).where(eq(controlSchema.apiKeys.id, issued.key.id)).get();
      expect(row).toMatchObject({ revokedAt: expect.any(Number), alignmentSelection: null });
    }
    expect((await get('/alignment', unaffected.token)).statusCode).toBe(200);
    expect((await get('/whoami', proposals.token)).statusCode).toBe(200);
    expect((await create(owner, minimal)).statusCode).toBe(400);
    const fresh = (await optionsFor(owner)).bookSession;
    const replacement = (await create(owner, b.key.selection, 'alignment', fresh)).json();
    expect((await get('/alignment', replacement.token)).json()).toMatchObject({
      goals: [{ title: 'Second account' }], visions: [{ text: 'Different book' }],
    });
  });
});
