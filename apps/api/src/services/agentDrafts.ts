import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, count, eq, sql } from 'drizzle-orm';
import type { AgentDraft, AgentDraftReceipt, ProposalRow } from '@dreamward/shared';
import { getDb, schema } from '../db/client';
import type { RequestApiKey } from '../plugins/apiKeyAuth';

export const DRAFT_PREFIX = 'draft-';
// The previous release only executes 'pending' proposals. Keep new drafts
// out of its approval queue even during an emergency rollback.
export const DRAFT_PENDING = 'draft_pending';
const MAX_PENDING_PER_KEY = 100;

export function draftSource(row: typeof schema.proposals.$inferSelect) {
  if (!row.id.startsWith(DRAFT_PREFIX)) return undefined;
  return (row.payload as Pick<ProposalRow, 'source'>).source;
}

/** A key can retry one submission without learning whether the owner has
 * resolved it. The agent supplies neither a proposal type nor a target id. */
export function submitDraft(key: RequestApiKey, input: AgentDraft): AgentDraftReceipt | 'conflict' | 'full' {
  const db = getDb();
  const { kind, sourceLabel, sourceRef, sourceDate, title, text } = input;
  const id = DRAFT_PREFIX + createHash('sha256').update(JSON.stringify([key.id, sourceRef])).digest('hex');
  const source = { agent: key.name, sourceLabel, sourceRef, sourceDate };
  const type = kind === 'insight' ? 'create_journal_entry' : 'create_action';
  const content = kind === 'insight' ? { bodyMarkdown: text } : { description: text };
  const payload = { title, ...content, source, keyId: key.id };

  return db.transaction((tx) => {
    const prev = tx.select({ type: schema.proposals.type, payload: schema.proposals.payload })
      .from(schema.proposals).where(eq(schema.proposals.id, id)).get();
    if (prev) {
      // Approval metadata is owner-only and must never affect a retry.
      const { approvedEntryDate: _date, ...submitted } = prev.payload as Record<string, unknown>;
      if (prev.type !== type || !isDeepStrictEqual(submitted, payload)) return 'conflict';
    } else {
      const pending = tx.select({ n: count() }).from(schema.proposals).where(and(
        eq(schema.proposals.status, DRAFT_PENDING),
        sql`json_extract(${schema.proposals.payload}, '$.keyId') = ${key.id}`,
      )).get()!;
      if (pending.n >= MAX_PENDING_PER_KEY) return 'full';
      tx.insert(schema.proposals).values({ id, type, payload, summary: title, status: DRAFT_PENDING }).run();
    }
    return { id, received: true as const };
  }, { behavior: 'immediate' });
}
