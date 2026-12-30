import type { FastifyInstance } from 'fastify';
import { and, desc, eq, like, notLike } from 'drizzle-orm';
import { draftReviewSchema, type ProposalRow, type ProposalType } from '@dreamward/shared';
import { getDb, schema } from '../db/client';
import { nowMs } from '../lib/id';
import { executeProposal } from '../services/proposalExecutor';
import { DRAFT_PENDING, DRAFT_PREFIX, draftSource } from '../services/agentDrafts';

function toRow(r: typeof schema.proposals.$inferSelect): ProposalRow {
  return {
    id: r.id,
    source: draftSource(r),
    conversationId: r.conversationId,
    type: r.type as ProposalType,
    payload: r.payload,
    summary: r.summary,
    status: r.status === DRAFT_PENDING ? 'pending' : r.status as ProposalRow['status'],
    error: r.error,
    resultRef: r.resultRef,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  };
}

export default async function proposalRoutes(app: FastifyInstance) {
  app.get('/proposals', async (req) => {
    const { status, source } = req.query as { status?: string; source?: string };
    const db = getDb();
    // The default queue is Clarity's. External submissions have a dedicated
    // owner view so they cannot displace Clarity cards or reach stale clients.
    const external = source === 'external';
    const pending = external ? DRAFT_PENDING : 'pending';
    const queue = (external ? like : notLike)(schema.proposals.id, DRAFT_PREFIX + '%');
    const filter = status === 'pending' ? pending : status;
    const rows = db.select().from(schema.proposals)
      .where(and(queue, filter ? eq(schema.proposals.status, filter) : undefined))
      .orderBy(desc(schema.proposals.createdAt)).all();
    const pendingCount = status && status !== 'pending'
      ? db.$count(schema.proposals, and(queue, eq(schema.proposals.status, pending)))
      : rows.filter((r) => r.status === pending).length;
    return { items: rows.map(toRow), pendingCount: await pendingCount };
  });

  app.post('/proposals/:id/approve', async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    // The mutation and the decision must commit together. The nested savepoint
    // lets us record a failed proposal without retaining partial mutations.
    const result = db.transaction((tx) => {
      const row = tx.select().from(schema.proposals).where(eq(schema.proposals.id, id)).get();
      if (!row) return null;
      const source = draftSource(row);
      if (row.status !== (source ? DRAFT_PENDING : 'pending')) return { resolved: row.status };
      let entryDate: number | undefined;
      let payload = row.payload;
      if (source) {
        const review = draftReviewSchema.safeParse(req.body);
        if (!review.success || review.data.reviewedDraft !== id) return { needsReview: true };
        // Apply the owner's wording only to the new item. Keep the original
        // submission intact for attribution and identical retry receipts.
        const edit = review.data.edit;
        if (edit) {
          if (row.type === 'create_journal_entry') payload = { title: edit.title, bodyMarkdown: edit.text };
          else if (row.type === 'create_action') payload = { title: edit.title, description: edit.text };
          else return { needsReview: true };
        }
        entryDate = Date.parse(source.sourceDate + 'T12:00:00Z') - review.data.offsetMinutes * 60_000;
      }
      let decision;
      try {
        const resultRef = tx.transaction(() =>
          executeProposal(row.type as ProposalType, payload, row.conversationId, row.id, entryDate),
        );
        // Keep the date-only projection valid until the owner changes the
        // journal timestamp. The original source date remains in history.
        const journal = row.type === 'create_journal_entry' && entryDate !== undefined;
        decision = { status: 'approved', resultRef, ...(journal ? {
          payload: { ...(row.payload as object), approvedEntryDate: entryDate },
        } : {}) };
      } catch (err) {
        const error = source ? 'draft_failed' : err instanceof Error ? err.message : String(err);
        decision = { status: 'failed', error };
      }
      const updated = tx.update(schema.proposals).set({ ...decision, resolvedAt: nowMs() })
        .where(eq(schema.proposals.id, id)).returning().get();
      return { updated };
    }, { behavior: 'immediate' });
    if (!result) return reply.code(404).send({ error: 'not_found' });
    if ('needsReview' in result) return reply.code(400).send({ error: 'draft_review_required' });
    if ('resolved' in result) return reply.code(409).send({ error: 'already_resolved', status: result.resolved });
    return toRow(result.updated);
  });

  app.post('/proposals/:id/reject', async (req, reply) => {
    const { id } = req.params as { id: string };
    const db = getDb();
    const res = db
      .update(schema.proposals)
      .set({ status: 'rejected', resolvedAt: nowMs() })
      .where(and(eq(schema.proposals.id, id), eq(schema.proposals.status, id.startsWith(DRAFT_PREFIX) ? DRAFT_PENDING : 'pending')))
      .returning().get();
    if (res) return toRow(res);
    const row = db.select({ status: schema.proposals.status }).from(schema.proposals).where(eq(schema.proposals.id, id)).get();
    if (!row) return reply.code(404).send({ error: 'not_found' });
    return reply.code(409).send({ error: 'already_resolved', status: row.status });
  });
}
