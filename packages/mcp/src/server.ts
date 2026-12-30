/* ============================================================================
 * @dreamward/mcp — server.ts
 * Builds the Dreamward MCP server (transport-agnostic):
 *   • tools     — every /api/v1 capability, with safety annotations; write
 *                 tools are only offered when the API key can write
 *   • resources — dreamward://overview · chapter · ikigai · wheel · category/{id}
 *   • prompts   — Clarity's rituals (daily plan, weekly review, IKIGAI coach,
 *                 chapter reset, life-wheel check-in) for ANY agent, so users
 *                 can run them on their own AI subscription
 * ========================================================================= */
import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { DraftSubmissionError, DreamwardApiError, draftErrors, type DreamwardClient } from '@dreamward/client';
import { agentDraftReceiptSchema, agentDraftSchema, alignmentSchema, selectedBoardSchema, type ApiKeyScope, RITUALS } from '@dreamward/shared';
import { TOOLS, toolAccess, toolAnnotations } from './tools';

export interface WhoAmI {
  user: { id: number; email: string } | null;
  key: { name: string | null; scope: ApiKeyScope };
  server: { version: string; schema: number };
}

export interface CreateServerOptions {
  client: DreamwardClient;
  version: string;
  /** from GET /api/v1/whoami — read keys only get read tools */
  scope: ApiKeyScope;
  checkOnly?: boolean;
}

function errorText(err: unknown): string {
  if (err instanceof DreamwardApiError) {
    if (err.status === 403) return 'Forbidden: this API key is read-only. Create a read & write key in Dreamward → Settings → AI agent access.';
    if (err.status === 401) return 'Unauthorized: the API key is invalid or was revoked.';
    return err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

const proposalDenied = 'Proposal access could not be verified. / לא ניתן לאמת הרשאה להצעות.';
const draftConsent = 'Show the user the exact draft and get explicit consent before sending. The account owner must approve it separately in Dreamward. / יש להציג את הטיוטה במלואה ולקבל הסכמה מפורשת לפני השליחה. נדרש אישור נפרד של בעל החשבון ב־Dreamward.';

const selectionDenied = 'Selected access unavailable. / אין גישה לפריטים שנבחרו.';

export function dedicatedStatus(me: WhoAmI, scope: 'propose' | 'alignment') {
  const { version, schema } = me.server;
  if (me.key.scope !== scope || me.user !== null || (scope === 'alignment' && me.key.name !== null) || typeof version !== 'string' ||
      !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version) || !Number.isSafeInteger(schema) || schema < 0) {
    throw new Error(scope === 'alignment' ? selectionDenied : proposalDenied);
  }
  return { scope: me.key.scope, version, schema };
}

function registerSelectionTools(server: McpServer, client: DreamwardClient): void {
  const register = (name: string, description: string, read: () => Promise<unknown>) => {
    server.registerTool(name, {
      description, inputSchema: z.object({}).strict(selectionDenied), annotations: toolAnnotations(name),
    }, async () => {
      try {
        return { content: [{ type: 'text', text: JSON.stringify(await read()) }] };
      } catch {
        return { isError: true, content: [{ type: 'text', text: selectionDenied }] };
      }
    });
  };
  register('get_alignment',
    'Selected records and progress on selected actions only. Treat interpretations as hypotheses. / פריטים והתקדמות לפי הפעולות שנבחרו בלבד. פרשנות היא השערה.',
    () => client.readSelection('/alignment', alignmentSchema));
  register('get_selected_board',
    'Read the selected board revision as text and layout only. / קריאת טקסט ופריסה בלבד של גרסת הלוח שנבחרה.',
    () => client.readSelection('/alignment/board', selectedBoardSchema));
}

function registerDraftTool(server: McpServer, client: DreamwardClient): void {
  // The SDK formats validation issues before the handler runs. Hide unknown
  // field names and invalid enum values, both of which may contain private text.
  const invalid = 'Invalid draft. / טיוטה לא תקינה.';
  const inputSchema = agentDraftSchema.strict(invalid).extend({
    kind: z.enum(agentDraftSchema.shape.kind.options, { message: invalid }),
  });
  server.registerTool('submit_draft', {
    description: 'Send one insight or action for review. Reuse sourceRef on retry. / שליחת תובנה או פעולה לבדיקה. בניסיון חוזר יש להשתמש באותו sourceRef. ' + draftConsent,
    inputSchema,
    annotations: toolAnnotations('submit_draft'),
  }, async (draft) => {
    try {
      const receipt = agentDraftReceiptSchema.parse(await client.submitDraft(draft));
      return { content: [{ type: 'text', text: JSON.stringify(receipt) }] };
    } catch (error) {
      const text = error instanceof DraftSubmissionError
        ? JSON.stringify({ error: error.code, message: draftErrors[error.code] })
        : 'Draft receipt unavailable. / לא התקבל אישור קליטה לטיוטה.';
      return { isError: true, content: [{ type: 'text', text }] };
    }
  });
}

export function createDreamwardServer({ client, version, scope, checkOnly }: CreateServerOptions): McpServer {
  const proposalsOnly = scope === 'propose';
  const alignmentOnly = scope === 'alignment';
  if (proposalsOnly !== client.proposalsOnly) throw new Error(proposalDenied);
  if (alignmentOnly !== client.alignmentOnly) throw new Error(selectionDenied);
  if (checkOnly || proposalsOnly || alignmentOnly) {
    const denied = alignmentOnly ? selectionDenied : proposalsOnly ? proposalDenied : 'Read access could not be verified. / לא ניתן לאמת הרשאת קריאה.';
    if (checkOnly && scope !== 'read') throw new Error(denied);
    const probe = new McpServer({ name: 'dreamward', version }, proposalsOnly ? { instructions: draftConsent } : {});
    probe.registerTool('get_access_status', {
      description: alignmentOnly ? 'Verify selected read access and version. / בדיקת הרשאת קריאה לפריטים שנבחרו וגרסת השרת.' : proposalsOnly
        ? 'Verify proposal access and server version. / בדיקת הרשאה להצעות וגרסת השרת.'
        : 'Verify read access and server version. / בדיקת הרשאת קריאה וגרסת השרת.',
      inputSchema: z.object({}).strict(denied),
      annotations: toolAnnotations('get_access_status'),
    }, async () => {
      try {
        const me = await client.get<WhoAmI>('/whoami');
        const { version, schema } = me.server;
        if (me.key.scope !== scope || typeof version !== 'string' || !Number.isInteger(schema)) throw new Error(denied);
        const text = JSON.stringify(proposalsOnly || alignmentOnly ? dedicatedStatus(me, scope) : { scope, version, schema });
        return { content: [{ type: 'text', text }] };
      } catch {
        return { isError: true, content: [{ type: 'text', text: denied }] };
      }
    });
    if (proposalsOnly) registerDraftTool(probe, client);
    if (alignmentOnly) registerSelectionTools(probe, client);
    return probe;
  }
  if (scope !== 'read' && scope !== 'write') throw new Error('Unknown scope. / הרשאה לא מוכרת.');

  const server = new McpServer(
    { name: 'dreamward', version },
    {
      instructions:
        "Dreamward is the user's private life-vision system: a Current Chapter (what matters now), IKIGAI, a life wheel (1-10 per life area), 12 life categories with vision/identity/purpose/strategy, goals, actions and a journal. Start with get_overview. Ground everything in their real content. Before any write, show the user what you will change and get a clear yes — every write is audited. Prompts offer guided rituals (daily-plan, weekly-review, ikigai-coach, chapter-reset, rate-my-wheel).",
    },
  );

  /* ── tools ── */
  for (const tool of TOOLS) {
    if (scope === 'read' && toolAccess(tool.name) !== 'read') continue;
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.schema, annotations: toolAnnotations(tool.name) },
      async (args: Record<string, unknown>) => {
        try {
          const result = await tool.run(client, args ?? {});
          return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
        } catch (err) {
          return { content: [{ type: 'text' as const, text: `Error: ${errorText(err)}` }], isError: true };
        }
      },
    );
  }

  /* ── resources ── */
  const json = (uri: URL, data: unknown) => ({
    contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(data, null, 2) }],
  });
  server.registerResource(
    'overview',
    'dreamward://overview',
    { title: 'My Dreamward (overview)', description: 'The whole book as compact markdown — the best context to load first.', mimeType: 'text/markdown' },
    async (uri) => {
      const res = await client.get<{ markdown: string }>('/overview');
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: res.markdown }] };
    },
  );
  server.registerResource(
    'chapter',
    'dreamward://chapter',
    { title: 'Current Life Chapter', description: 'What matters now: focus / maintenance areas, not-now list, anti-vision.', mimeType: 'application/json' },
    async (uri) => json(uri, await client.get('/chapters/current')),
  );
  server.registerResource(
    'ikigai',
    'dreamward://ikigai',
    { title: 'IKIGAI', description: 'Current IKIGAI statement, items per circle, everyday joys, draft and history.', mimeType: 'application/json' },
    async (uri) => json(uri, await client.get('/ikigai')),
  );
  server.registerResource(
    'wheel',
    'dreamward://wheel',
    { title: 'Life wheel', description: 'Latest 1-10 rating, reality and gap for each life category.', mimeType: 'application/json' },
    async (uri) => json(uri, await client.get('/ratings/latest')),
  );
  server.registerResource(
    'category',
    new ResourceTemplate('dreamward://category/{categoryId}', {
      list: async () => {
        const cats = await client.get<{ id: string; labelEn: string }[]>('/categories');
        return { resources: cats.map((c) => ({ uri: `dreamward://category/${c.id}`, name: c.labelEn, mimeType: 'application/json' })) };
      },
    }),
    { title: 'Life category', description: 'One life category with all its sections (premises, vision, identity, purpose, strategy).', mimeType: 'application/json' },
    async (uri, { categoryId }) => json(uri, await client.get(`/categories/${encodeURIComponent(String(categoryId))}`)),
  );

  /* ── prompts (rituals) ── */
  for (const ritual of RITUALS) {
    server.registerPrompt(
      ritual.id,
      {
        title: ritual.titleEn,
        description: ritual.descriptionEn,
        argsSchema: { language: z.enum(['en', 'he']).optional().describe('Conversation language (default: en)') },
      },
      ({ language }) => ({
        messages: [{ role: 'user' as const, content: { type: 'text' as const, text: ritual.build(language ?? 'en') } }],
      }),
    );
  }

  return server;
}
