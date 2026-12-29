import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { eq } from 'drizzle-orm';
import type { AgentDraft, AgentDraftReceipt, ProposalRow } from '@dreamward/shared';
import { getDb, schema } from '../db/client';
import type { RequestApiKey } from '../plugins/apiKeyAuth';

const DRAFT_PREFIX = 'draft-';

export function draftSource(row: typeof schema.proposals.$inferSelect) {
  if (!row.id.startsWith(DRAFT_PREFIX)) return undefined;
  return (row.payload as Pick<ProposalRow, 'source'>).source;
}

/** A key can retry one submission without learning whether the owner has
 * resolved it. The agent supplies neither a proposal type nor a target id. */
export function submitDraft(key: RequestApiKey, input: AgentDraft): AgentDraftReceipt | null {
  const db = getDb();
  const { kind, sourceRef, sourceDate, title, text } = input;
  const id = DRAFT_PREFIX + createHash('sha256').update(JSON.stringify([key.id, sourceRef])).digest('hex');
  const source = { agent: key.name, sourceRef, sourceDate };
  const type = kind === 'insight' ? 'create_journal_entry' : 'create_action';
  const payload = kind === 'insight' ? { title, bodyMarkdown: text, source } : { title, description: text, source };

  const created = db.insert(schema.proposals)
    .values({ id, type, payload, summary: title, status: 'pending' })
    .onConflictDoNothing({ target: schema.proposals.id })
    .run();
  if (!created.changes) {
    const prev = db.select({ type: schema.proposals.type, payload: schema.proposals.payload })
      .from(schema.proposals).where(eq(schema.proposals.id, id)).get();
    if (prev?.type !== type || !isDeepStrictEqual(prev.payload, payload)) return null;
  }
  return { id, received: true };
}
