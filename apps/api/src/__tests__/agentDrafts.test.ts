import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { agentDraftReceiptSchema, type ApiKeyScope, type ProposalRow } from '@dreamward/shared';

process.env.NODE_ENV = 'test';
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'dreamward-drafts-'));
process.env.JWT_SECRET = 'drafts-test-only-drafts-test-only';
process.env.DREAMWARD_EMAIL = 'owner@test.local';
process.env.DREAMWARD_PASSWORD = 'synthetic-owner-password';

const { buildServer } = await import('../server');
const { getControlDb, controlSchema, closeControlDb } = await import('../db/control');
const { schema } = await import('../db/client');
const { provisionUser, closeAllUserDbs, openUserDb } = await import('../db/registry');
const { TOKEN_PREFIX } = await import('../lib/apiKeys');

let app: Awaited<ReturnType<typeof buildServer>>['app'];
let owner: string;
let other: string;
let token: string;
let keyId: number;
const bearer = (t: string) => ({ authorization: 'Bearer ' + t });
const submit = (t: string, payload: object) =>
  app.inject({ method: 'POST', url: '/api/v1/drafts', headers: bearer(t), payload });
const list = async (cookie: string) =>
  (await app.inject({ method: 'GET', url: '/api/proposals?source=external&status=pending', headers: { cookie } })).json<{ items: ProposalRow[] }>().items;
const decide = (cookie: string, id: string, decision: 'approve' | 'reject') =>
  app.inject({ method: 'POST', url: '/api/proposals/' + id + '/' + decision, headers: { cookie },
    payload: decision === 'approve' ? { reviewedDraft: id, offsetMinutes: 13 * 60 } : undefined });
const fixture = {
  kind: 'insight', title: 'Synthetic insight', text: 'Private fixture <b>note</b>',
  sourceLabel: 'Synthetic workshop', sourceRef: 'fixture-0001', sourceDate: '2024-02-29',
};

async function newKey(scope: ApiKeyScope) {
  const res = await app.inject({
    method: 'POST', url: '/api/api-keys', headers: { cookie: owner }, payload: { scope, name: 'Agent A' },
  });
  expect(res.statusCode).toBe(200);
  return res.json<{ token: string; key: { id: number } }>();
}

async function login(email: string) {
  const res = await app.inject({
    method: 'POST', url: '/api/auth/login', payload: { email, password: process.env.DREAMWARD_PASSWORD! },
  });
  return 'lb_session=' + res.cookies.find((c) => c.name === 'lb_session')!.value;
}

beforeAll(async () => {
  ({ app } = await buildServer());
  owner = await login('owner@test.local');
  const db = getControlDb();
  const { passwordHash } = db.select().from(controlSchema.controlUsers).get()!;
  const second = db.insert(controlSchema.controlUsers)
    .values({ email: 'other@test.local', passwordHash, role: 'user', status: 'active' }).returning().get();
  provisionUser(second.id);
  other = await login('other@test.local');
  ({ token, key: { id: keyId } } = await newKey('propose'));
});

afterAll(async () => {
  await app.close();
  closeAllUserDbs();
  closeControlDb();
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});

describe('external drafts', () => {
  it('keeps new credentials outside the legacy prefix and exposes no account identity', async () => {
    expect(token.startsWith('dwp_')).toBe(true);
    expect(token.startsWith(TOKEN_PREFIX)).toBe(false);
    const status = await app.inject({ url: '/api/v1/whoami', headers: bearer(token) });
    expect(status.json()).toEqual({ user: null, key: { name: 'Agent A', scope: 'propose' },
      server: { version: expect.any(String), schema: expect.any(Number) } });
    const openapi = (await app.inject({ url: '/api/v1/openapi.json' })).json();
    expect(openapi.paths['/drafts'].post.responses).toHaveProperty('409');
  });

  it('rejects out-of-scope operations and unauthenticated, read or general write submissions', async () => {
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const url = method === 'GET' ? '/api/v1/overview' : ['POST', 'HEAD'].includes(method)
        ? '/api/v1/actions' : method === 'PUT' ? '/api/v1/goals/fake' : '/api/v1/actions/fake';
      expect((await app.inject({ method, url, headers: bearer(token) })).statusCode).toBe(403);
    }
    for (const url of ['/api/v1/journal', '/api/v1/search?q=fixture', '/api/v1/chapters/current']) {
      expect((await app.inject({ url, headers: bearer(token) })).statusCode).toBe(403);
    }
    expect((await app.inject({ url: '/api/feeds/calendar.ics?key=' + token })).statusCode).toBe(403);
    for (const url of ['/api/proposals', '/api/api-keys', '/api/admin/users']) {
      expect((await app.inject({ url, headers: bearer(token) })).statusCode).toBe(401);
    }
    expect((await submit('', fixture)).statusCode).toBe(401);
    for (const scope of ['read', 'write'] as const) {
      expect((await submit((await newKey(scope)).token, fixture)).statusCode).toBe(403);
    }
  });

  it('rejects extra fields, invalid dates and unsupported destinations without saving input', async () => {
    for (const patch of [
      { kind: 'delete_action' }, { sourceDate: '2026-02-29' }, { status: 'approved' },
      { agent: 'Owner' }, { sourceRef: 'bad ref' }, { text: ' ' }, { title: 'x'.repeat(161) },
      { text: 'x'.repeat(4001) }, { goalId: 'existing' }, { sourceLabel: ' ' },
    ]) {
      const res = await submit(token, { ...fixture, ...patch });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_draft' });
    }
    const invalid = await app.inject({ method: 'POST', url: '/api/v1/drafts',
      headers: { ...bearer(token), 'content-type': 'application/json' }, payload: 'Private fixture invalid JSON' });
    expect(invalid.json()).toEqual({ error: 'invalid_draft' });
    expect(await list(owner)).toEqual([]);
  });

  it('keeps a pending draft private until its owner approves exactly once', async () => {
    const receipt = agentDraftReceiptSchema.parse((await submit(token, fixture)).json());
    const { id } = receipt;
    expect((await submit(token, fixture)).json()).toEqual(receipt);
    expect((await submit(token, { ...fixture, text: 'Different' })).statusCode).toBe(409);
    expect(await list(owner)).toMatchObject([{ id, status: 'pending', conversationId: null,
      source: { agent: 'Agent A', sourceLabel: fixture.sourceLabel, sourceRef: fixture.sourceRef, sourceDate: fixture.sourceDate },
      payload: { title: fixture.title, bodyMarkdown: fixture.text } }]);
    expect(await list(other)).toEqual([]);
    // The 0.9.1 approval handler executes only 'pending' rows. Stale owner
    // clients must also be unable to approve without the new review UI.
    const ownerId = getControlDb().select().from(controlSchema.apiKeys).where(eq(controlSchema.apiKeys.id, keyId)).get()!.userId;
    const row = openUserDb(ownerId).db.select().from(schema.proposals).where(eq(schema.proposals.id, id)).get()!;
    expect(row.status).toBe('draft_pending');
    const clarity = await app.inject({ url: '/api/proposals?status=pending', headers: { cookie: owner } });
    expect(clarity.json()).toEqual({ items: [], pendingCount: 0 });
    for (const payload of [undefined, { reviewedDraft: id, offsetMinutes: 9999 }, { reviewedDraft: 'other', offsetMinutes: 0 }]) {
      const stale = await app.inject({ method: 'POST', url: '/api/proposals/' + id + '/approve', headers: { cookie: owner }, payload });
      expect(stale.statusCode).toBe(400);
    }
    for (const decision of ['approve', 'reject'] as const) {
      const res = await app.inject({ method: 'POST', url: '/api/proposals/' + id + '/' + decision, headers: bearer(token) });
      expect(res.statusCode).toBe(401);
      expect((await decide(other, id, decision)).statusCode).toBe(404);
    }
    const journal = async () => (await app.inject({ url: '/api/journal', headers: { cookie: owner } })).json();
    expect(await journal()).toEqual([]);
    const approved = (await decide(owner, id, 'approve')).json<ProposalRow>();
    expect(approved.status).toBe('approved');
    expect((await decide(owner, id, 'reject')).statusCode).toBe(409);
    expect((await decide(owner, id, 'approve')).statusCode).toBe(409);
    expect((await submit(token, fixture)).json()).toEqual(receipt);
    const entries = await journal();
    expect(entries).toMatchObject([{ id: approved.resultRef, title: fixture.title,
      entryDate: Date.parse('2024-02-29T12:00:00+13:00'), bodyRichtext: expect.stringContaining('&lt;b&gt;note&lt;/b&gt;') }]);
    expect(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Pacific/Auckland' }).format(entries[0].entryDate)).toBe(fixture.sourceDate);
    expect(entries[0].sourceDate).toBe(fixture.sourceDate);
    for (const path of ['/api/journal/' + approved.resultRef, '/api/journal?q=Synthetic']) {
      const response = await app.inject({ url: path, headers: { cookie: owner } });
      const body = response.json();
      expect(Array.isArray(body) ? body[0] : body).toMatchObject({ id: approved.resultRef, sourceDate: fixture.sourceDate });
      expect(response.body).not.toContain(fixture.sourceLabel);
    }
    // A later intentional date edit takes precedence over the original source.
    const edit = await app.inject({ method: 'PUT', url: '/api/journal/' + approved.resultRef,
      headers: { cookie: owner }, payload: { entryDate: Date.parse('2024-03-10T12:00:00Z') } });
    expect(edit.statusCode).toBe(200);
    expect((await journal())[0].sourceDate).toBeNull();
  });

  it('preserves rejections and retry receipts across restart, tracks an approved action', async () => {
    const item = { ...fixture, sourceRef: 'fixture-0002', kind: 'action' };
    const receipt = agentDraftReceiptSchema.parse((await submit(token, item)).json());
    expect((await decide(owner, receipt.id, 'reject')).json().status).toBe('rejected');
    await app.close();
    closeAllUserDbs();
    closeControlDb();
    ({ app } = await buildServer());
    expect((await submit(token, item)).json()).toEqual(receipt);
    expect((await decide(owner, receipt.id, 'approve')).statusCode).toBe(409);
    const second = agentDraftReceiptSchema.parse((await submit(token, { ...item, sourceRef: 'fixture-0003' })).json());
    const actions = async () => (await app.inject({ url: '/api/actions', headers: { cookie: owner } })).json();
    expect(await actions()).toEqual([]);
    const approved = (await decide(owner, second.id, 'approve')).json<ProposalRow>();
    expect(approved.status).toBe('approved');
    expect(await actions()).toMatchObject([{ id: approved.resultRef, sourceProposalId: second.id,
      title: item.title, description: item.text }]);
    const audit = (await app.inject({ url: '/api/agent-activity', headers: { cookie: owner } })).json();
    expect(audit).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'draft.create', status: 200 })]));
    for (const row of audit) expect(row).toMatchObject({ summary: null, priorState: null });
    for (const secret of [token, fixture.text, fixture.title, fixture.sourceLabel, fixture.sourceRef]) expect(JSON.stringify(audit).includes(secret)).toBe(false);
  });

  it.each(['action', 'insight'])('applies owner edits once and keeps the original %s receipt', async (kind) => {
    const item = { ...fixture, kind, sourceRef: 'edited-' + kind };
    const receipt = agentDraftReceiptSchema.parse((await submit(token, item)).json());
    const { id } = receipt;
    const url = '/api/proposals/' + id + '/approve';
    const edit = { title: 'Revised title', text: 'Owner wording' };
    const review = (headers: Record<string, string>, changes: object) =>
      app.inject({ method: 'POST', url, headers, payload: { reviewedDraft: id, offsetMinutes: 0, edit: changes } });
    expect((await review(bearer(token), edit)).statusCode).toBe(401);
    expect((await review({ cookie: other }, edit)).statusCode).toBe(404);
    for (const invalid of [{ title: ' ' }, { text: 'x'.repeat(4001) }, { goalId: 'another' }, { sourceDate: '2020-01-01' }]) {
      expect((await review({ cookie: owner }, { ...edit, ...invalid })).statusCode).toBe(400);
    }
    expect((await list(owner)).find((d) => d.id === id)?.summary).toBe(item.title);
    const approved = (await review({ cookie: owner }, edit)).json<ProposalRow>();
    expect(approved).toMatchObject({ status: 'approved', source: { agent: 'Agent A', sourceRef: item.sourceRef } });
    expect((await review({ cookie: owner }, edit)).statusCode).toBe(409);
    expect((await submit(token, item)).json()).toEqual(receipt);
    expect((await submit(token, { ...item, ...edit })).statusCode).toBe(409);
    const rows = (await app.inject({ url: kind === 'action' ? '/api/actions' : '/api/journal', headers: { cookie: owner } })).json();
    expect(rows.filter((row: { title: string }) => row.title === edit.title)).toMatchObject([{
      id: approved.resultRef,
      ...(kind === 'action'
        ? { description: edit.text, sourceProposalId: id, goalId: null }
        : { bodyRichtext: expect.stringContaining(edit.text), sourceDate: item.sourceDate }),
    }]);
  });

  it('limits pending drafts by key and preserves retries and owner decisions', async () => {
    const key = await newKey('propose');
    for (let n = 0; n < 100; n++) {
      expect((await submit(key.token, { ...fixture, sourceRef: 'limited-' + n })).statusCode).toBe(200);
    }
    expect((await submit(key.token, fixture)).statusCode).toBe(429);
    const retry = await submit(key.token, { ...fixture, sourceRef: 'limited-0' });
    expect(retry.statusCode).toBe(200);
    expect((await submit(token, { ...fixture, sourceRef: 'limited-0' })).statusCode).toBe(200);
    expect((await decide(owner, retry.json().id, 'reject')).statusCode).toBe(200);
    expect((await submit(key.token, fixture)).statusCode).toBe(200);
  });

  it('rejects mismatched key classes, unknown scopes and revoked keys independently', async () => {
    const second = await newKey('propose');
    for (const scope of ['read', 'write', 'unknown']) {
      getControlDb().update(controlSchema.apiKeys).set({ scope }).where(eq(controlSchema.apiKeys.id, second.key.id)).run();
      expect((await submit(second.token, fixture)).statusCode).toBe(401);
    }
    getControlDb().update(controlSchema.apiKeys).set({ scope: 'propose' }).where(eq(controlSchema.apiKeys.id, second.key.id)).run();
    expect((await app.inject({ method: 'DELETE', url: '/api/api-keys/' + keyId, headers: { cookie: owner } })).statusCode).toBe(200);
    expect((await submit(token, fixture)).statusCode).toBe(401);
    expect((await submit(second.token, fixture)).statusCode).toBe(200);
  });
});
