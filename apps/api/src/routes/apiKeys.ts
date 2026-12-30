/* ============================================================================
 * apps/api — routes/apiKeys.ts
 * Key management (cookie-auth, normal /api scope): create / list / revoke
 * personal API keys, plus the agent-activity feed the Settings page shows.
 * The raw token appears in exactly one response — the POST that creates it.
 * ========================================================================= */
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import { alignmentSelectionSchema, apiKeyScopeSchema } from '@dreamward/shared';
import { getDb, getUid, schema } from '../db/client';
import { getControlDb, controlSchema, audit } from '../db/control';
import { generateApiKey, hashApiKey, displayPrefix, parseSelection } from '../lib/apiKeys';
import { alignmentOptions, previewBoard, validSelection } from '../services/alignment';

const createKeySchema = z.object({
  name: z.string().min(1).max(80),
  scope: apiKeyScopeSchema.default('read'),
  bookSession: z.string().uuid().optional(),
  selection: alignmentSelectionSchema.optional(),
}).strict().refine((key) => (key.scope === 'alignment') === !!key.selection);

function toPublic(row: typeof controlSchema.apiKeys.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    scope: row.scope,
    selection: parseSelection(row.alignmentSelection),
    tokenPrefix: row.tokenPrefix,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
  };
}

export default async function apiKeyRoutes(app: FastifyInstance) {
  app.get('/api-keys/alignment-options', async (_req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return alignmentOptions();
  });

  app.get<{ Params: { id: string } }>('/api-keys/alignment-board/:id', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    return previewBoard(req.params.id) ?? reply.code(404).send({ error: 'not_found' });
  });

  app.get('/api-keys', async (_req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const db = getControlDb();
    const rows = db
      .select()
      .from(controlSchema.apiKeys)
      .where(eq(controlSchema.apiKeys.userId, getUid()))
      .orderBy(desc(controlSchema.apiKeys.createdAt))
      .all();
    return rows.map(toPublic);
  });

  app.post('/api-keys', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const parsed = createKeySchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'bad_request' });
    const { selection } = parsed.data;
    if (selection && !validSelection(selection, parsed.data.bookSession)) {
      return reply.code(400).send({ error: 'invalid_selection' });
    }
    const uid = getUid();
    const token = generateApiKey(parsed.data.scope);
    const db = getControlDb();
    const row = db
      .insert(controlSchema.apiKeys)
      .values({
        userId: uid,
        name: parsed.data.name,
        scope: parsed.data.scope,
        alignmentSelection: selection ? JSON.stringify(selection) : null,
        tokenHash: hashApiKey(token),
        tokenPrefix: displayPrefix(token),
      })
      .returning()
      .get();
    audit('apikey.created', { userId: uid, detail: { keyId: row.id, name: row.name, scope: row.scope }, ip: req.ip });
    // The raw token exists in this response only.
    return { token, key: toPublic(row) };
  });

  app.delete('/api-keys/:id', async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const uid = getUid();
    const db = getControlDb();
    const res = db
      .update(controlSchema.apiKeys)
      .set({ revokedAt: Date.now(), alignmentSelection: null })
      .where(and(eq(controlSchema.apiKeys.id, id), eq(controlSchema.apiKeys.userId, uid)))
      .run();
    if (res.changes === 0) return reply.code(404).send({ error: 'not_found' });
    audit('apikey.revoked', { userId: uid, detail: { keyId: id }, ip: req.ip });
    return { ok: true };
  });

  /** Recent agent activity (per-user audit of /api/v1 mutations). */
  app.get('/agent-activity', async (req) => {
    const { limit, before } = req.query as { limit?: string; before?: string };
    const db = getDb();
    const max = Math.min(Number(limit) || 50, 200);
    const beforeTs = Number(before) || null;
    const rows = db
      .select()
      .from(schema.apiActivity)
      .where(beforeTs ? lt(schema.apiActivity.ts, beforeTs) : undefined)
      .orderBy(desc(schema.apiActivity.ts))
      .limit(max)
      .all();
    return rows;
  });
}
