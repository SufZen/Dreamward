/* ============================================================================
 * apps/api — lib/apiKeys.ts
 * Personal API keys for programmatic agent access. Tokens are high-entropy
 * random (256 bits), so a fast deterministic SHA-256 (not argon2) is the right
 * at-rest hash: offline brute force is infeasible and lookup stays O(1) via
 * the unique index on token_hash. The raw token is shown exactly once.
 * ========================================================================= */
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { alignmentSelectionSchema, apiKeyScopeSchema, type AlignmentSelection, type ApiKeyScope } from '@dreamward/shared';
import { getControlDb, controlSchema } from '../db/control';

export const TOKEN_PREFIX = 'lbk_';
const PREFIX_DISPLAY_LEN = 12;
/** last_used_at writes are throttled to once a minute per key. */
const LAST_USED_BUMP_MS = 60_000;

export type { ApiKeyScope };
// Older servers accept only lbk_ and check for read-only by exclusion.
const prefixes: Record<ApiKeyScope, string> = {
  read: TOKEN_PREFIX, write: TOKEN_PREFIX, propose: 'dwp_', alignment: 'dwa_',
};

export function parseSelection(json: string | null): AlignmentSelection | undefined {
  if (!json) return;
  try {
    return alignmentSelectionSchema.parse(JSON.parse(json));
  } catch {
    return undefined;
  }
}

export interface ResolvedApiKey {
  keyId: number;
  uid: number;
  scope: ApiKeyScope;
  selection?: AlignmentSelection;
  name: string;
}

export function generateApiKey(scope: ApiKeyScope = 'read'): string {
  return prefixes[scope] + randomBytes(32).toString('base64url');
}

export function hashApiKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function displayPrefix(token: string): string {
  return token.slice(0, PREFIX_DISPLAY_LEN);
}

/** A control restore must expire every selection in the incoming copy. */
export function revokeBookSelections(uid: number | 'all', db = getControlDb()): void {
  const { apiKeys } = controlSchema;
  db.update(apiKeys)
    .set({ revokedAt: Date.now(), alignmentSelection: null })
    .where(and(uid === 'all' ? undefined : eq(apiKeys.userId, uid), eq(apiKeys.scope, 'alignment'), isNull(apiKeys.revokedAt)))
    .run();
}

/**
 * Resolves a bearer token to its owner. Returns null for unknown, revoked,
 * or disabled-user keys — the caller answers 401 without detail.
 */
export function resolveApiKey(token: string): ResolvedApiKey | null {
  if (!Object.values(prefixes).some((prefix) => token.startsWith(prefix))) return null;
  const db = getControlDb();
  const row = db
    .select({
      id: controlSchema.apiKeys.id,
      userId: controlSchema.apiKeys.userId,
      scope: controlSchema.apiKeys.scope,
      selection: controlSchema.apiKeys.alignmentSelection,
      name: controlSchema.apiKeys.name,
      revokedAt: controlSchema.apiKeys.revokedAt,
      lastUsedAt: controlSchema.apiKeys.lastUsedAt,
    })
    .from(controlSchema.apiKeys)
    .where(eq(controlSchema.apiKeys.tokenHash, hashApiKey(token)))
    .get();
  if (!row || row.revokedAt !== null) return null;
  const scope = apiKeyScopeSchema.safeParse(row.scope);
  if (!scope.success || !token.startsWith(prefixes[scope.data])) return null;
  const selection = parseSelection(row.selection);
  if (scope.data === 'alignment' ? !selection : row.selection !== null) return null;

  const user = db
    .select({ status: controlSchema.controlUsers.status })
    .from(controlSchema.controlUsers)
    .where(eq(controlSchema.controlUsers.id, row.userId))
    .get();
  if (!user || user.status !== 'active') return null;

  const now = Date.now();
  if (row.lastUsedAt === null || now - row.lastUsedAt > LAST_USED_BUMP_MS) {
    db.update(controlSchema.apiKeys)
      .set({ lastUsedAt: now })
      .where(eq(controlSchema.apiKeys.id, row.id))
      .run();
  }

  return { keyId: row.id, uid: row.userId, scope: scope.data, name: row.name, selection };
}
