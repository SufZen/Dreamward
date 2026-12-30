/* ============================================================================
 * @dreamward/client — thin typed HTTP client for the Dreamward agent API
 * (/api/v1, bearer API-key auth). Shared by the MCP server and the CLI.
 * ========================================================================= */

import { resolveBaseUrl } from './desktop';

export { DESKTOP_URL, desktopAppDir, resolveBaseUrl } from './desktop';

// Keep the published client independent of the private shared package and Zod.
export interface AgentDraft {
  kind: 'insight' | 'action';
  title: string;
  text: string;
  sourceLabel: string;
  sourceRef: string;
  sourceDate: string;
}
export interface AgentDraftReceipt {
  id: string;
  received: true;
}

export function isProposalKey(key: string): boolean {
  return key.trim().startsWith('dwp_');
}

export function isAlignmentKey(key: string): boolean {
  return key.trim().startsWith('dwa_');
}

function restrictedBaseUrl(baseUrl: string): string {
  try {
    const url = new URL(resolveBaseUrl(baseUrl));
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if ((url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) &&
        !url.username && !url.password && !url.href.includes('?') && !url.href.includes('#')) {
      return url.href;
    }
  } catch {
    // URL parser errors can include the entire configuration value.
  }
  throw new Error('Use HTTPS or local HTTP for dedicated keys. / למפתחות ייעודיים יש להשתמש ב־HTTPS או ב־HTTP מקומי.');
}

/** Linear-time `/+$` removal (a regex here is quadratic on long slash runs). */
function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url.charCodeAt(end - 1) === 47 /* / */) end--;
  return url.slice(0, end);
}

export class DreamwardApiError extends Error {
  constructor(
    public status: number,
    public body: string,
  ) {
    super(`Dreamward API ${status}: ${body}`);
    this.name = 'DreamwardApiError';
  }
}

/** Only these fixed values may cross the draft tool boundary. */
export const draftErrors = {
  source_conflict: 'Reference already used for different text. Ask the owner to review. / המזהה כבר בשימוש לנוסח אחר. יש לפנות לבעל החשבון.',
  pending_limit: 'Draft queue full. Wait for owner review. / רשימת הטיוטות מלאה. יש להמתין להחלטת בעל החשבון.',
  rate_limited: 'Wait before retrying with the same reference. / יש להמתין ולנסות שוב עם אותו מזהה.',
} as const;

export class DraftSubmissionError extends Error {
  constructor(readonly code: keyof typeof draftErrors) {
    super(draftErrors[code]);
  }
}

export interface DreamwardClientOptions {
  /** e.g. https://dreamward.example.com — /api/v1 is appended automatically. `desktop` = the running desktop app. */
  baseUrl: string;
  /** Personal (lbk_…), proposal (dwp_…) or alignment (dwa_…) key. */
  apiKey: string;
}

export class DreamwardClient {
  private readonly baseUrl: string;
  private readonly headers: Record<string, string>;
  readonly proposalsOnly: boolean;
  readonly alignmentOnly: boolean;

  constructor(opts: DreamwardClientOptions) {
    this.proposalsOnly = isProposalKey(opts.apiKey);
    this.alignmentOnly = isAlignmentKey(opts.apiKey);
    // Pin the address used to verify the key, even if the desktop app restarts.
    this.baseUrl = this.proposalsOnly || this.alignmentOnly ? restrictedBaseUrl(opts.baseUrl) : opts.baseUrl;
    this.headers = { Authorization: `Bearer ${opts.apiKey}` };
  }

  /** Ordinary keys follow the desktop app across restarts. */
  private get root(): string {
    return trimTrailingSlashes(resolveBaseUrl(this.baseUrl)) + '/api/v1';
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const draft = method === 'POST' && path === '/drafts';
    const alignment = path === '/alignment' || path === '/alignment/board';
    if (this.alignmentOnly ? method !== 'GET' || (!alignment && path !== '/whoami') : alignment) {
      throw new Error('Selected access only. / גישה לבחירה בלבד.');
    }
    if (this.proposalsOnly && !draft && !(method === 'GET' && path === '/whoami')) {
      throw new Error('Proposal key only. / מפתח להצעות בלבד.');
    }
    // Content-Type only when a body exists — Fastify 400s on empty JSON bodies.
    const res = await fetch(this.root + path, {
      method,
      ...(this.proposalsOnly || this.alignmentOnly || draft ? { redirect: 'error' } : {}),
      ...(this.alignmentOnly ? { cache: 'no-store' } : {}),
      headers: body === undefined ? this.headers : { ...this.headers, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    if (draft && res.status === 409) throw new DraftSubmissionError('source_conflict');
    if (draft && res.status === 429) {
      let full = false;
      try { full = JSON.parse(text)?.error === 'pending_limit'; } catch { /* proxy response */ }
      throw new DraftSubmissionError(full ? 'pending_limit' : 'rate_limited');
    }
    if (!res.ok) throw new DreamwardApiError(res.status, this.proposalsOnly || this.alignmentOnly || draft ? '' : text.slice(0, 500));
    return (text ? JSON.parse(text) : null) as T;
  }

  get<T = unknown>(path: string): Promise<T> {
    return this.request<T>('GET', path);
  }

  /** The caller supplies the shared projection or an equivalent decoder. */
  async readSelection<T>(path: '/alignment' | '/alignment/board', schema: { parse(input: unknown): T }): Promise<T> {
    return schema.parse(await this.get(path));
  }
  async submitDraft(draft: AgentDraft): Promise<AgentDraftReceipt> {
    if (!this.proposalsOnly) throw new Error('A proposal key is required. / נדרש מפתח להצעות.');
    try {
      const receipt = await this.post<AgentDraftReceipt>('/drafts', draft);
      const { id, received } = receipt;
      if (Object.keys(receipt).length === 2 && typeof id === 'string' && /^draft-[a-f0-9]{64}$/.test(id) && received === true) {
        return { id, received };
      }
    } catch (error) {
      if (error instanceof DraftSubmissionError) throw error;
      // A network or JSON error can contain the upstream response.
    }
    throw new Error('Draft receipt unavailable. / לא התקבל אישור קליטה לטיוטה.');
  }
  post<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', path, body);
  }
  put<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', path, body);
  }
  patch<T = unknown>(path: string, body?: unknown): Promise<T> {
    return this.request<T>('PATCH', path, body);
  }
  del<T = unknown>(path: string): Promise<T> {
    return this.request<T>('DELETE', path);
  }
}
