/* ============================================================================
 * @dreamward/mcp (library) — builds/starts the stdio MCP server exposing the user's Dreamward to any
 * MCP-capable agent (Claude Code/Desktop, Codex, Gemini CLI, Cursor, VS Code,
 * OpenCode…). All requests hit the Dreamward /api/v1 surface with a personal
 * API key, so auth, scope, rate limiting and the audit trail are enforced
 * server-side.
 *
 * Config (env):
 *   DREAMWARD_URL     e.g. http://localhost:4000 or https://life.example.com
 *   DREAMWARD_API_KEY personal key from Dreamward → Settings → AI agent access
 * ========================================================================= */
import pkg from '../package.json' with { type: 'json' };
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DreamwardClient, isAlignmentKey, isProposalKey } from '@dreamward/client';
import { createDreamwardServer, dedicatedStatus, type WhoAmI } from './server';

export { createDreamwardServer } from './server';
export { TOOLS, toolAccess, toolAnnotations } from './tools';

/** Starts the MCP server on stdio (used by the `dreamward-mcp` bin and `dreamward mcp`). */
export async function startStdio(opts: {
  baseUrl?: string; apiKey?: string; requireRead?: boolean; checkOnly?: boolean; proposalsOnly?: boolean; alignmentOnly?: boolean;
} = {}): Promise<void> {
  const requireRead = opts.requireRead || opts.checkOnly;
  const proposalsOnly = !!opts.proposalsOnly;
  const alignmentOnly = !!opts.alignmentOnly;
  const dedicated = alignmentOnly ? 'alignment' : proposalsOnly ? 'propose' : undefined;
  if (dedicated && (requireRead || (proposalsOnly && alignmentOnly) || opts.baseUrl !== undefined || opts.apiKey !== undefined)) {
    throw new Error('Use one dedicated mode with environment credentials. / יש לבחור מצב ייעודי אחד ופרטי חיבור ממשתני הסביבה.');
  }
  const baseUrl = opts.baseUrl ?? process.env.DREAMWARD_URL;
  const apiKey = opts.apiKey ?? process.env.DREAMWARD_API_KEY;
  const proposalDenied = 'MCP stopped. A verified proposal key and --proposals-only are required. / החיבור נעצר. נדרשים מפתח הצעות מאומת ומצב הצעות בלבד.';
  const alignmentDenied = 'MCP stopped. A verified selection key and --alignment-only are required. / החיבור נעצר. נדרשים מפתח בחירה מאומת ומצב בחירה בלבד.';
  if (dedicated && (!baseUrl || !apiKey)) {
    throw new Error('Set both DREAMWARD_URL and DREAMWARD_API_KEY. / יש להגדיר כתובת ומפתח ייעודיים יחד.');
  }
  if (!baseUrl || !apiKey) {
    console.error(
      '[dreamward-mcp] Missing configuration.\n' +
        '  DREAMWARD_URL     — your Dreamward server, e.g. http://localhost:4000\n' +
        '  DREAMWARD_API_KEY — personal key from Dreamward → Settings → AI agent access',
    );
    process.exit(1);
  }
  if (isProposalKey(apiKey) !== proposalsOnly) throw new Error(proposalDenied);
  if (isAlignmentKey(apiKey) !== alignmentOnly) throw new Error(alignmentDenied);
  const client = new DreamwardClient({ baseUrl, apiKey });

  // Strict clients must confirm the key's scope before registering any tools.
  let scope: WhoAmI['key']['scope'] | undefined;
  try {
    const me = await client.get<WhoAmI>('/whoami');
    scope = dedicated ? dedicatedStatus(me, dedicated).scope : me.key.scope;
  } catch (err) {
    if (proposalsOnly) throw new Error(proposalDenied);
    if (alignmentOnly) throw new Error(alignmentDenied);
    const status = (err as { status?: number }).status;
    if (!requireRead && status === 401) {
      console.error('[dreamward-mcp] The API key was rejected (401). Create a new one in Dreamward → Settings → AI agent access.');
      process.exit(1);
    }
  }

  if (requireRead && scope !== 'read') {
    throw new Error('MCP stopped. A verified read-only key is required. / החיבור נעצר. נדרש מפתח מאומת לקריאה בלבד.');
  }
  if ((scope === 'propose') !== proposalsOnly) throw new Error(proposalDenied);
  if ((scope === 'alignment') !== alignmentOnly) throw new Error(alignmentDenied);
  // Preserve discovery for older servers without /whoami unless strict mode was requested.
  scope ??= 'write';
  const server = createDreamwardServer({ client, version: pkg.version, scope, checkOnly: opts.checkOnly });
  await server.connect(new StdioServerTransport());
  if (alignmentOnly) return console.error('[dreamward-mcp] selected records only / פריטים שנבחרו בלבד');
  console.error(proposalsOnly
    ? '[dreamward-mcp] proposals only / הצעות בלבד'
    : `[dreamward-mcp] connected to ${baseUrl} (${scope} key)`);
}
