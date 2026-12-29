import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import type { ProposalRow, ProposalType } from '@dreamward/shared';
import { getDb, schema } from '../db/client';
import { nowMs } from '../lib/id';
import { executeProposal } from '../services/proposalExecutor';
import { draftSource } from '../services/agentDrafts';

function toRow(r: typeof schema.proposals.$inferSelect): ProposalRow {
  return {
    id: r.id,
    source: draftSource(r),
    conversationId: r.conversationId,
    type: r.type as ProposalType,
    payload: r.payload,
    summary: r.summary,
    status: r.status as ProposalRow['status'],
    error: r.error,
    resultRef: r.resultRef,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  };
}

export default async function proposalRoutes(app: FastifyInstance) {
  app.get('/proposals', async (req) => {
    const { status } = req.query as { status?: string };
    const db = getDb();
    let rows = db.select().from(schema.proposals).orderBy(desc(schema.proposals.createdAt)).all();
    const pendingCount = rows.filter((r) => r.status === 'pending').length;
    if (status) rows = rows.filter((r) => r.status === status);
    return { items: rows.map(toRow), pendingCount };
  });

  app.post('/proposals/:id/approve', async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    // The mutation and the decision must commit together. The nested savepoint
    // lets us record a failed proposal without retaining partial mutations.
    const result = db.transaction((tx) => {
      const row = tx.select().from(schema.proposals).where(eq(schema.proposals.id, id)).get();
      if (!row) return null;
      if (row.status !== 'pending') return { resolved: row.status };
      const source = draftSource(row);
      let decision;
      try {
        const resultRef = tx.transaction(() =>
          executeProposal(row.type as ProposalType, row.payload, row.conversationId, row.id, source?.sourceDate),
        );
        decision = { status: 'approved', resultRef };
      } catch (err) {
        const error = source ? 'draft_failed' : err instanceof Error ? err.message : String(err);
        decision = { status: 'failed', error };
      }
      const updated = tx.update(schema.proposals).set({ ...decision, resolvedAt: nowMs() })
        .where(eq(schema.proposals.id, id)).returning().get();
      return { updated };
    }, { behavior: 'immediate' });
    if (!result) return reply.code(404).send({ error: 'not_found' });
    if ('resolved' in result) return reply.code(409).send({ error: 'already_resolved', status: result.resolved });
    return toRow(result.updated);
  });

  app.post('/proposals/:id/reject', async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const res = db
      .update(schema.proposals)
      .set({ status: 'rejected', resolvedAt: nowMs() })
      .where(and(eq(schema.proposals.id, id), eq(schema.proposals.status, 'pending')))
      .returning().get();
    if (res) return toRow(res);
    const row = db.select({ status: schema.proposals.status }).from(schema.proposals).where(eq(schema.proposals.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return reply.code(409).send({ error: 'already_resolved', status: row.status });
  });
}
