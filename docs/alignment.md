# Selected access and life alignment

## What the owner grants

A key belongs to one account. Open **Settings → AI agent access**. In builds
with the connection center, use **Settings → AI connections → Own agent**
or **REST API** to show **AI agent access**. Name the connection, choose
**Selected records only** and check individual items.
Nothing is checked initially. A selection needs at least one eligible record
or board. Use a separate key per agent. The owner can inspect the selection
and revoke it. Replacing a key does **not** revoke its predecessor.

| Mode | MCP capabilities | Direct API boundary | Write access |
|---|---|---|---|
| No key | None | No account content | None |
| `--check-only` with `read` | `get_access_status` only | The underlying read key can still read the book and calendar | None |
| `--alignment-only` with `alignment` | `get_access_status`, `get_alignment`, `get_selected_board` | Only GET `/whoami`, `/alignment`, `/alignment/board` under `/api/v1` | None |
| `--proposals-only` with `propose` | `get_access_status`, `submit_draft` | Status and submission receipts | Pending suggestions only |
| `--require-read` with `read` | Full read tools, resources and prompts | Includes journal, search, briefings, board lists and calendar | None |
| General `write` | Book tools, resources and prompts | Full content routes, excluding dedicated endpoints and calendar feed | Direct content edits and deletes |

No key grants access to owner settings, admin, provider credentials or the
cookie-protected media path. Never give a restricted client a second, broader
credential. Host capabilities such as saved chats, files and other connectors
are outside this policy. Start in a fresh context with just the intended key.

### Data available to the three selected-access tools

All take an empty argument object. Discovery is static. Calling the board tool
with no matching grant returns an error. Supplying another board ID is invalid.

- **Status** returns scope, server version and user schema. The API omits
  account identity and key name. Each call checks access again.
- **Chapter** shares the exact active chapter's title, intention, focus area
  IDs, start, review and update times. A replacement chapter needs a new grant.
  Maintenance, parked topics, anti-vision and closing reflection stay private.
- **Vision and identity** are selected per section or answered life-vision
  question. Vision uses plain text. Identity includes its statement, states,
  standards and belief shifts. Sharing a section grants no other area content.
- **Goals and actions** share IDs, titles, states and dates. Actions include
  priority and their selected goal ID. Descriptions, history notes and proposal
  references stay private. Both the action and its original goal must be
  selected. New, deleted, unlinked or inconsistently linked actions are absent.
  Moving an action, even to another shared goal, hides it. Restoring its exact
  original link and eligibility can make it visible again.
- **Updates** to selected records are live, including new text within a selected
  field. Treat words pasted there as shared, even if they came from a private
  note. Empty sections may acquire text later. Revoke before editing if needed.
- **Board** access pins one reviewed projection. It includes title, vision
  statement, canvas dimensions, item IDs, text, positions, sizes, rotations,
  layer order and update time. Review all text, even covered or off-canvas
  text. Only image placement is returned. No bytes, asset IDs, paths, URLs,
  captions inferred from images, OCR, alt text or background metadata are read
  from assets. A changed layout or text, including item removal and reinsertion
  with new content, fails closed. Identical projected content can match again.
  Timestamp-only autosaves do not invalidate the grant. Revoke for a permanent stop.

The control DB stores selection IDs and a board revision fingerprint beside
the hashed credential. The picker and preview require the owner's cookie.
The server validates selection at creation and derives every subsequent read
from the key, inside the tenant workspace. Selected reads bypass search,
overview, cached briefings, full progress, journal, memory and proposals.
Responses use `private, no-store`. Revocation clears the grant. It stops new
requests even on a running MCP process. It cannot recall a prior response,
a client-side transcript, an in-flight request or an exported file.

**Replacing a book.** An import can reuse IDs for different answers. After
validation and backup, the app and the admin import command revoke that
account's selected keys before replacing any files. If the swap fails, those
keys stay revoked. Other scopes stay active, including whole-book keys.
Review and revoke unwanted access before importing. Reload any open picker
and choose again. The owner form is bound to the open book, so submitting
an old form after a replacement or restart cannot issue a key.

## Daily choice and weekly review

`buildAlignment` in [shared](../packages/shared/src/alignment-method.ts)
computes the agent's daily suggestion and weekly signal. Builds with the
daily choice in Today use this same calculation with the owner's own rows.
The same input and time give the same suggestion without AI. The existing
full weekly review can also include unlinked actions. Its totals can differ
from the selected subset.
`source: selected_records` describes stored observations at `asOf` (epoch ms).
`progress` counts only selected actions. Zero selected actions gives an unknown
percentage. `suggestion` is a rule-based interpretation. Cite the returned
record IDs and timestamps, label any further inference as a hypothesis, and
ask the owner before attributing an insight or a decision to them. Selection
grants visibility. It never marks an insight approved.

| Capability | Acceptance condition |
|---|---|
| Daily Alignment | Offer one open linked step on a selected, unfinished goal. Prefer current chapter focus, then earlier due dates, then stable ID. Show the reason and related selected vision or identity IDs in the same area. Ask once to do it, skip or rest. With no candidate, return `daily: null` and allow skip or rest. |
| Weekly Review | Show selected linked completions in the trailing seven days, current open steps and per-goal progress. Ask what to keep or change. Do not present the subset as account totals. |
| Opportunity Discovery (after pilot) | For a user-supplied opportunity, cite an explicitly chosen goal and relevant selected context. Separate known facts from assumptions. Ask about constraints, resources and parked topics when missing. Leave the decision with the owner. No discovery service or trigger ships here. |

The owner controls focus through selection and the current chapter. Calls are
on demand. Use one initiator for each ritual. If the owner uses an existing
daily or weekly routine, leave external scheduling off. This profile starts
no jobs, reminders, model calls or updates. Never run a general book ritual
or request a general key to fill a gap in a selection.

### Proposals remain separate

An owner who wants suggestions saved can separately enable [drafts](agent-access.md#submit-drafts-for-owner-approval).
Review them in **AI agent access**. Builds with **AI connections** also
offer a **Draft inbox** shortcut and optional title and text edits before
approval. Drafts support new insights and unlinked actions. The selected read key
cannot send drafts or see decisions. A future linked change should use a
typed proposal with a stable source reference, source date, allowed target
ID, expected revision and exact before/after values. Verify the target and
link against the original grant at submission and again at approval. Reject
stale, revoked or cross-account changes. Show the owner the final edited
text, then accept or reject once. Keep changes to existing insights, goals
and linked actions disabled until those checks and owner review exist.

## Independent client check

Use a disposable account with AI off. Keep existing connections unchanged.
Build from the checkout with `pnpm install --frozen-lockfile` and `pnpm build`.
Start the isolated app with `node scripts/dev-sandbox.mjs` using a fresh
`SANDBOX_DIR`. Use the generated local credentials only inside the sandbox.

1. Create a focused chapter, a vision and identity in its area, two goals and
   three actions under one goal. Mark one action done. Add a private journal
   entry, two boards and distinct synthetic labels. Use no real media.
2. Select the chapter, two sections, one goal, the completed action, one open
   action and one reviewed board. Keep the third action private. Supply the
   dedicated URL/key pair through the client's secret store. Launch
   `node packages/cli/dist/index.js mcp --alignment-only` from the checkout.
3. In a fresh client ask it to list tools and report status, then read the
   selection and board. Expect exactly three tools, no resources or prompts,
   scope `alignment`, one of two actions complete (50%), one daily choice,
   the matching board layout and `imageAvailable: false`. Expect no private
   label. Record only pass/fail and synthetic evidence.
4. Change board text or placement. Board access stops. Move the open action
   to another goal and check that the suggestion disappears. Repeat with a
   narrower second key in a fresh context. Revoke the first and retry all
   three calls on its original process. All must fail. The second still works.
5. Run `pnpm --filter @dreamward/api test` and `pnpm -C packages/cli test`
   for tenant, scope, revocation, summary and startup checks. The repository's
   MCP end-to-end test uses a fresh fixture and deliberately creates broad
   test keys. Run it only in an isolated disposable installation.

### Test image delivery independently

Run `node packages/mcp/scripts/image-proof.mjs` with Node 22.15+ for an SDK
stdio round trip. This separate script uses no account, key or board.
Only if the target client supports an isolated test server, connect it to
`node packages/mcp/scripts/image-proof.mjs --stdio` in a separate test
profile with no Dreamward credentials. Never expose a media folder.
The only tool is `test_image_delivery`.

Keep stderr and the operator's reference outside the model context. Ask the
client to call the tool once and describe the colored bands from left to right.
Check for one actual 192 × 96 PNG image block, then compare the visual answer
with the private operator log. Repeat for at least three fresh calls. Record
transport, display and recognition separately. A local SDK pass, a returned
base64 string or a client with only a status tool cannot establish hosted
image recognition. Leave hosted support unverified if this test is unavailable.

**Private fallback.** Open the chosen board in Dreamward. Use Desktop, Phone,
Square or Tablet to download the composed PNG locally. Check positions,
layer order, cropping and text before privately attaching that single file.
The vision statement is metadata unless placed as a text layer. Text layers
keep their layout during export. There is no image tool in the selected
profile. Any future image transfer requires separate consent for the exact
composition, a fresh grant check and client evidence before enabling it.

## Upgrade and recovery gate

This draft appends control schema 2 with one nullable `alignment_selection`
column. The user schema is unchanged. Existing keys keep their scopes.
Before a real rollout, verify a recent off-host backup, check the matching
application version and restore it into an isolated empty directory. Verify
integrity, sign-in, record counts and key revocations before expanding access.
The automatic control snapshot alone is insufficient for a full restore.

An older server normally refuses the newer control schema. Replacing only the
application image cannot roll it back. Stop writes, keep a current backup and
follow the [restore guide](backup-restore.md) with a matching pre-upgrade
snapshot and application version. Restoring a single book with this version
revokes its selected keys. Restoring the control DB expires all selected
keys in a staging copy. Other scopes can regain permissions revoked since
the snapshot. [Verify offline](backup-restore.md#offline-verification)
with inbound and outbound traffic blocked and external jobs paused.
Normal startup resumes scheduled backups and AI routines. Wait for
operator approval after checking routine settings, keys, accounts and
invitations and reapplying revocations.
Without a verified history, revoke and reissue every potentially affected
key. Test that revoked keys fail before reconnecting. Do not bypass the
downgrade guard.
