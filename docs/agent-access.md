# Agent Access — MCP, CLI & the Agent API

Your Dreamward is a system your own AI agents can work with: any MCP-capable
agent (Claude Code, Claude Desktop, Codex, Gemini CLI, Cursor, VS Code,
Windsurf, OpenCode, Hermes…) or automation (n8n, scripts) gets access to your
book according to the permissions on a personal API key. You can also let an
agent propose new entries without giving it access to the book. Your Claude /
ChatGPT / Gemini agent runs Clarity's rituals on *your* subscription.

## Personal API keys

Open **Settings → AI agent access** to create, inspect or revoke a key.
In builds with the connection center, open **Settings → AI connections**
and choose **Own agent** or **REST API**. Both show the **AI agent access**
form immediately. The instructions below use that form in either layout.

For a planning client, start with [selected records](#read-selected-records).
Keep whole-book credentials, calendar URLs and saved logins out of that
client. Each personal key has

- a **name** ("Claude Code on desktop") so audit entries are attributable,
- a **scope** — `alignment` (selected records), `read` (whole-book GET), `write` (content CRUD) or `propose` (draft submission only),
- a one-time token reveal (`dwa_…`, `lbk_…` or `dwp_…`) with a stored hash,
- revocation effective on the next request. A response already in flight may still arrive.

Keys never grant admin. A disabled account's keys stop working on the next
request. All `/api/v1` traffic is rate-limited per key (120/min).

## Read selected records

In [AI agent access](#personal-api-keys), choose **Selected records only**.
Enter a name, choose
individual items, then create a key. The picker starts empty. Selecting a goal
leaves its actions unchecked. Inspect the text before including a board.
Expand **What is shared now** to check an active selection. Revoke and replace
the key to change it. Each agent should have its own key. Importing a
replacement book revokes selected keys before the swap. Other scopes
stay active. Review those grants before importing.

Use matching builds of the server, web app and CLI. Check that
`dreamward mcp --help` lists `--alignment-only`. Inject a dedicated pair of
`DREAMWARD_URL` and `DREAMWARD_API_KEY` from the host's secret store and run
`dreamward mcp --alignment-only`. Use HTTPS or loopback HTTP. This mode ignores
saved logins, rejects redirects and refuses to start without verified scope.
Keep the token out of chat, arguments, setup output and shared files.

| MCP tool (no arguments) | GET under `/api/v1` | Result |
|---|---|---|
| `get_access_status` | `/whoami` | Scope `alignment`, version and user schema. Account and key name are omitted. |
| `get_alignment` | `/alignment` | Selected records, progress, one suggested next step and a seven-day review |
| `get_selected_board` | `/alignment/board` | One matching board revision as text and layout. Absent, changed or deleted boards return HTTP 404. |

All three tools are read-only. The API checks the key and selection on every
request before reading the user's workspace. There are no resources, prompt
templates, general lists, search, calendar feed, journal, memory, cached
briefing, media, proposal submission or write permissions. Native
`--check-only` limits MCP discovery with a **whole-book** read key. Use a new
selection key for this profile. See the [permission matrix, demo, client
checks and recovery steps](alignment.md).

## Submit drafts for owner approval

Use a server, web app and CLI that all support proposals. Published version
0.9.1 predates this feature. In [AI agent access](#personal-api-keys), issue a separate
`propose` key. Inject `DREAMWARD_URL` and `DREAMWARD_API_KEY` from the host's secret
store and launch `dreamward mcp --proposals-only`. Keep the token out of chat,
command arguments and shared configuration. Use HTTPS for a remote server.

The only tools are `get_access_status` and `submit_draft`. No resources or
prompts are advertised. The API permits just `GET /api/v1/whoami` (with
`user: null`) and `POST /api/v1/drafts`. The key cannot read the book, list
drafts, resolve a proposal, edit existing content or manage keys. The API
also rejects submissions with ordinary read or write keys.

Show the exact suggestion to the owner and get consent **before sending**.
Submission stores the proposed text in the owner's private proposal history.
Send one JSON object per suggestion, for example

```json
{
  "kind": "action",
  "title": "Test a short break",
  "text": "Try a five-minute walk after lunch.",
  "sourceLabel": "Weekly planning session",
  "sourceRef": "sample-0001",
  "sourceDate": "2026-01-15"
}
```

Keep titles within 160 characters and text within 4,000. Include a short
source label (up to 120 characters) the owner can recognize. Use an opaque
reference (8–80 letters, digits, underscores or hyphens) per suggestion
and a calendar date. A successful submission returns only `id` and
`received: true`. Retry with the same key, reference and content to get
the same receipt, even after resolution. Different content under the same
reference returns HTTP 409. Each key can have up to 100 pending drafts.
New submissions at that limit return HTTP 429. Retries still return their
original receipts within the request rate limit. Key rotation starts a new reference namespace.
The MCP tool distinguishes `source_conflict`, `pending_limit` and
`rate_limited` without returning the upstream response body.

Review **Agent drafts awaiting your review** in [AI agent access](#personal-api-keys).
In builds with the connection center, **Settings → AI connections → Draft inbox**
opens this section directly. There you can also edit the title and text
before approval. Check the final wording and choose approve or reject.
Approval creates
one new journal entry for `insight` (noon on the source date in the
approver’s local time zone), or a new
unlinked action for `action`. Rejection leaves the book unchanged. Resolved
insights keep their calendar date in the web journal across time zones
unless the owner later changes the entry date. Resolved
proposals remain in history. Revoking the key stops new requests and leaves
existing pending items for the owner to decide. Before downgrading, resolve
outstanding drafts and revoke the key. Older servers reject its `dwp_` prefix.
The separate queue state also prevents 0.9.1 from executing pending drafts.

## The audit trail

Every mutation an agent makes (create/update/delete) is recorded per user:
timestamp, key name, action (`action.create`, `goal.delete`…), a truncated
payload summary, the HTTP status — and for updates/deletes the **full prior
state of the row**, so anything an agent changed can be recovered by hand.
Open [AI agent access](#personal-api-keys) and expand **Recent agent activity**.
Action deletes are soft (restorable in the DB); other entities rely on the
prior-state capture. Draft submissions use a metadata-only activity record.
The audit omits draft text and source references, including on validation errors.

## REST surface — `/api/v1`

Send the personal key as a bearer token. Authentication, admin and provider
configuration are unavailable with API keys.

| Area | Endpoints |
|---|---|
| Drafts | `GET /whoami`, `POST /drafts` (submission requires `propose`) |
| Selected read | `GET /alignment`, `GET /alignment/board` (both require `alignment`) |
| Search | `GET /api/v1/search?q=` |
| Categories | `GET /categories`, `GET /categories/:id`, `PUT /sections/:id/content` (markdown) |
| Content blocks | `GET /content-blocks[/:id]`, `PUT /content-blocks/:id/content` (markdown) |
| Life vision | `GET /life-vision`, `PUT /life-vision/:id/answer` (markdown) |
| Goals | full CRUD + `GET /goals/progress`, `PATCH /goals/:id/status` |
| Actions | full CRUD + `PATCH /actions/reorder` |
| Journal | full CRUD + `POST /journal/markdown` |
| Moodboards | CRUD (content JSON) |
| Briefing | `GET /briefings/latest` |
| Current chapter | `GET /chapters/current`, `GET /chapters`, `POST /chapters`, `PUT /chapters/:id`, `POST /chapters/:id/close` |
| Life wheel | `GET /ratings/latest`, `GET /ratings?categoryId=`, `POST /ratings` |
| IKIGAI | `GET /ikigai`, `GET /ikigai/:id`, `POST /ikigai/draft`, `PUT /ikigai/:id`, `POST /ikigai/:id/complete`, `DELETE /ikigai/:id` (drafts only) |

Identity sections take `statement`, `states`, `standards` and `beliefShifts`
(`[{from, to}]`) on `PUT /sections/:id/content`.

## Connect your agent with book access

These steps cover whole-book access. For a planning assistant, follow
[Read selected records](#read-selected-records) instead. Never switch an
existing status check to full read to fill a gap in selected data.

1. Open [AI agent access](#personal-api-keys). Choose **Read-only** for
   the entire book, including the journal, or **Read & write** for direct
   changes. Create a separate key per agent for independent revocation.
2. **Log in the CLI once** (it stores the URL + key in `~/.dreamward/config.json`, 0600):

   ```bash
   npx -y dreamward login --url https://your-dreamward --key lbk_…
   ```
   *(from a checkout: `pnpm --filter dreamward build && node packages/cli/dist/index.js login …`)*

3. **Set up your agent** — dry run first, then `--write` to apply (a `.bak` is kept):

   ```bash
   dreamward setup claude-code          # prints the `claude mcp add …` command (--write runs it)
   dreamward setup claude-desktop --write
   dreamward setup cursor --write
   dreamward setup vscode --write       # .vscode/mcp.json in this workspace
   dreamward setup windsurf --write
   dreamward setup gemini --write       # ~/.gemini/settings.json
   dreamward setup codex --write        # ~/.codex/config.toml
   dreamward setup opencode --write
   dreamward setup other                # generic JSON for any MCP client
   ```

   The generated config launches `dreamward mcp` (the MCP server is built into
   the CLI). Add `--npx` to launch it via `npx -y dreamward mcp` instead.

   The dry run shows only the `dreamward` entry it will add, never the rest of
   the file (other servers' keys stay off your screen and out of agent
   transcripts). Your API key is masked (`lbk_…1a2b`). Add `--show-key` when you
   need it in full to copy-paste (`claude-code`, `other`).

   **Desktop app?** Log in with `--url desktop`: agents then always reach the
   running app, whatever local port it got (see [desktop.md](desktop.md)).

### Require a read-only key at startup

For whole-book read access, create a separate **Read-only** key for each agent.
Use a build whose `dreamward mcp --help` lists `--require-read` (the published
0.9.1 CLI predates this flag). Run `dreamward setup codex` without `--write`
to preview the entry. Add `--require-read` after `mcp` in the launch arguments.
Supply `DREAMWARD_URL` and `DREAMWARD_API_KEY` to that process through your
host's secret storage. Strict mode requires both values and ignores saved
logins. Verify the expected key name and scope during provisioning without
printing the response. Keep keys out of command arguments and shared configs.

`dreamward mcp --require-read` starts only when `GET /api/v1/whoami` confirms
the key has scope `read`. A write key, a missing scope or an unreachable server
stops startup before tool registration. The default command retains support for
older servers that lack this endpoint. The API checks access on every request.

Read access includes the entire account. Start with `dreamward mcp --check-only`
for a content-free test. This implies `--require-read` and registers just
`get_access_status` with no resources or prompts. Each call rechecks access
and returns only scope, server version and schema number. The underlying
key still has whole-book access. Leave this check unchanged when setting up
[selected access](#read-selected-records) with its own key and process.
Keep personal search terms out of diagnostic URLs. To disconnect, revoke
the named key in [AI agent access](#personal-api-keys), then remove it from the client.

### What the agent gets

**Tools** (37 with a write key, 18 read-only with a read key — write tools are
hidden, not just refused). Every tool carries MCP safety annotations
(`readOnlyHint`, `destructiveHint`, `idempotentHint`) so agents can ask
before changing anything.

| Area | Tools |
|---|---|
| Context | `get_overview` (the whole book as compact markdown — start here), `search_content` |
| Meaning & focus | `get_current_chapter`, `start_chapter`, `update_chapter`, `get_life_wheel`, `rate_category`, `list_rating_history`, `get_ikigai`, `start_ikigai_draft`, `update_ikigai_draft` |
| Book | `list_categories`, `get_category`, `update_section` (incl. identity), `list_content_blocks`, `get_content_block`, `update_content_block`, `get_life_vision`, `update_life_vision_answer` |
| Goals & actions | `list_goals` (progress + risk), `get_goal`, `create_goal`, `update_goal`, `set_goal_status`, `delete_goal`, `list_actions`, `create_action`, `update_action`, `complete_action`, `delete_action` |
| Journal & more | `list_journal_entries`, `get_journal_entry`, `create_journal_entry`, `update_journal_entry`, `delete_journal_entry`, `list_moodboards`, `get_latest_briefing` |

**Resources** — `dreamward://overview` (markdown), `dreamward://chapter`,
`dreamward://ikigai`, `dreamward://wheel`, `dreamward://category/{id}`.

**Prompts (Clarity's rituals — run them on your own AI subscription)** —
`daily-plan`, `weekly-review`, `ikigai-coach`, `chapter-reset`,
`rate-my-wheel`, each with an optional `language` argument (`en` / `he`).
In Claude Code they appear as `/dreamward:weekly-review`; in Claude Desktop
under the **+** menu.

### Manual configuration (any MCP client)

The examples below grant whole-book access. A planning client needs the
[dedicated launch mode and selected key](#read-selected-records). Avoid
putting real tokens in shared configuration or source control.

```json
{
  "mcpServers": {
    "dreamward": {
      "command": "npx",
      "args": ["-y", "dreamward", "mcp"],
      "env": { "DREAMWARD_URL": "https://your-dreamward", "DREAMWARD_API_KEY": "lbk_…" }
    }
  }
}
```

Codex (`~/.codex/config.toml`):

```toml
[mcp_servers.dreamward]
command = "npx"
args = ["-y", "dreamward", "mcp"]

[mcp_servers.dreamward.env]
DREAMWARD_URL = "https://your-dreamward"
DREAMWARD_API_KEY = "lbk_…"
```

### Server-side agents (Hermes / OpenClaw)

The MCP build is a **single self-contained file** (`packages/mcp/dist/index.js`,
SDK and all dependencies bundled) — it runs anywhere with just `node`:

```bash
pnpm --filter @dreamward/mcp build
scp packages/mcp/dist/index.js <host>:/opt/mcp-custom/dreamward-mcp.js
```

```yaml
mcp_servers:
  dreamward:
    command: node
    args: [/opt/mcp-custom/dreamward-mcp.js]
    env:
      DREAMWARD_URL: https://your-dreamward
      DREAMWARD_API_KEY: lbk_…
    enabled: true
```

Re-copy the bundle after Dreamward releases that change MCP tools.

### Automations (n8n, Make, Zapier, scripts, custom GPT Actions)

- **OpenAPI 3.1**: `https://your-dreamward/api/v1/openapi.json` (public — it
  describes the API, no data), browsable at `/api/v1/docs`. Import it into n8n
  (HTTP Request node → *Import cURL/OpenAPI*), a custom GPT's *Actions*, or an
  SDK generator.
- Send the key as a bearer token from the automation's secret store.
  For planning, use an `alignment` key and only its three GET routes.
- n8n can also run the MCP server through its **MCP Client** node
  (command `npx -y dreamward mcp` with the two env vars).

## CLI (`packages/cli`)

```bash
dreamward whoami
dreamward chapter                  # current life chapter
dreamward wheel                    # latest 1-10 rating per category
dreamward ikigai                   # your current IKIGAI
dreamward goals list
dreamward actions add "Run 5k" --goal <id> --due 2026-08-01 --priority high
dreamward actions done <id>
echo "Today I…" | dreamward journal add --title "Evening note"
dreamward search "marathon"        # --json anywhere for scripting
dreamward mcp                      # run the MCP server on stdio
dreamward setup <agent>            # connect an AI agent (see above)
```

Config lives in `~/.dreamward/config.json` (0600); `DREAMWARD_URL` /
`DREAMWARD_API_KEY` env vars override it.

## Autonomous routines ("the reality engine")

**Settings → Autonomous Clarity routines.** Scheduled Clarity runs (5-minute
scheduler tick, once per routine per day, only with an active AI provider):

- **Daily plan** — reviews goals (with progress/risk rollups) and open
  actions, proposes today's 3–5 priorities, refreshes the morning briefing.
- **Weekly review prep** (Fridays) — summarizes the week before the Saturday
  ritual.
- **Goal drift** (Sun + Wed) — finds stalled/at-risk goals and proposes
  corrective steps.

Writes go through the proposal system. With **auto-apply** on, action-scoped
proposals (`create/update/complete_action`) apply immediately (provenance
`agent`, visible on each action); goal/section changes and deletes always wait
for your approval. Each routine shows its last run + status, and "Run now"
triggers it manually.

## Calendar feed (ICS)

In [AI agent access](#personal-api-keys), **Calendar feed** creates a whole-book
read key and a
URL like `https://your-dreamward/api/feeds/calendar.ics?key=lbk_…` you can
subscribe to from Google/Apple/Outlook Calendar. Actions with due dates and
goals with target dates appear as all-day events (done ones marked ✓).
The URL contains a reusable credential. Anyone with it can extract the key
and read the entire book through the API. Keep it private and out of
planning clients. Selected and proposal keys cannot subscribe. Revoke
the feed key to stop future requests.
