/* ============================================================================
 * Settings → Agent access: personal API keys (create / list / revoke) and
 * the recent agent-activity audit feed. The raw token is shown exactly once,
 * in the reveal box right after creation.
 * ========================================================================= */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, CalendarDays, Check, Copy, Plug, ShieldAlert, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Input, cn } from '@dreamward/design-system';
import type { AlignmentSelection, ApiKeyScope, Label } from '@dreamward/shared';
import { AlignmentPicker, SelectionDetails } from './AlignmentPicker';
import { useMe } from '@/features/auth/useAuth';
import { ProposalCard } from '@/features/assistant/ProposalCard';
import { usePendingAgentDrafts } from '@/features/assistant/useProposals';
import { api } from '@/lib/api';
import { useLang } from '@/lib/lang';

const SCOPES: Record<ApiKeyScope, { label: Label; help: Label }> = {
  alignment: {
    label: { he: 'קריאת פריטים שנבחרו', en: 'Selected records only' },
    help: {
      he: 'רק הפריטים שסומנו, כולל עדכונים עתידיים בהם. מהפרק ישותפו הכותרת, הכוונה, תחומי המיקוד והתאריכים. היומן, הזיכרונות, התמונות והתיאורים של מטרות ופעולות נשארים פרטיים. אין כתיבה. כדי לשנות את הבחירה יש לבטל את המפתח וליצור חדש.',
      en: 'Share only checked records, including future edits. Chapter access includes its title, intention, focus areas and dates. Journal, memories, images and goal or action descriptions stay private. Read only. Revoke and replace the key to change your selection.',
    },
  },
  read: {
    label: { he: 'קריאה בלבד', en: 'Read-only' },
    help: {
      he: 'הסוכן יכול לקרוא תוכן בחשבון ולגשת לפיד לוח השנה. כדי לקבל טיוטות בלי לשתף תוכן, בחר ״טיוטות בלבד״.',
      en: 'The agent can read your content and calendar feed. Choose “Drafts only” to receive drafts without sharing your content.',
    },
  },
  propose: {
    label: { he: 'טיוטות בלבד', en: 'Drafts only' },
    help: {
      he: 'הסוכן יכול לשלוח טיוטות בלי גישה לתוכן החשבון או לפיד לוח השנה. רק באישורך תתווסף רשומה ליומן או פעולה לרשימת הפעולות.',
      en: 'The agent can submit drafts without access to your content or calendar feed. Only your approval adds a journal entry or an action.',
    },
  },
  write: {
    label: { he: 'קריאה וכתיבה', en: 'Read & write' },
    help: {
      he: 'הסוכן יכול לקרוא ולשנות תוכן בחשבון בלי לבקש אישור לכל שינוי.',
      en: 'The agent can read and change your content without asking for approval each time.',
    },
  },
};

interface ApiKeyPublic {
  id: number;
  name: string;
  scope: ApiKeyScope;
  selection?: AlignmentSelection;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

interface ActivityRow {
  id: string;
  ts: number;
  keyName: string;
  method: string;
  path: string;
  action: string | null;
  summary: string | null;
  status: number;
}

const useApiKeys = (uid?: number) => useQuery({
  queryKey: ['api-keys', uid], enabled: !!uid, gcTime: 0, staleTime: 0, queryFn: () => api.get<ApiKeyPublic[]>('/api-keys'),
});
const useAgentActivity = () =>
  useQuery({ queryKey: ['agent-activity'], queryFn: () => api.get<ActivityRow[]>('/agent-activity?limit=50') });

export function ApiKeysSettings() {
  const { lang } = useLang();
  const he = lang === 'he';
  const qc = useQueryClient();
  const { data: me } = useMe();
  const { data: keys, isError: keysError } = useApiKeys(me?.id);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiKeyScope>('alignment');
  const [issued, setIssued] = useState<{ token: string; key: ApiKeyPublic } | null>(null);
  const newToken = issued?.token;
  const [copied, setCopied] = useState(false);
  const [showActivity, setShowActivity] = useState(false);

  const create = useMutation({
    mutationFn: (vars: { name: string; scope: ApiKeyScope; selection?: AlignmentSelection; bookSession?: string }) =>
      api.post<{ token: string; key: ApiKeyPublic }>('/api-keys', vars),
    onSuccess: (res) => {
      setIssued(res);
      setCopied(false);
      setName('');
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: number) => api.del(`/api-keys/${id}`),
    onSuccess: (_, id) => {
      setIssued((current) => current?.key.id === id ? null : current);
      return qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });

  const copyToken = async () => {
    if (!newToken) return;
    await navigator.clipboard.writeText(newToken);
    setCopied(true);
  };

  const activeKeys = (keys ?? []).filter((k) => !k.revokedAt);

  return (
    <Card className="p-6">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold">
        <Plug size={18} className="text-primary" /> {he ? 'גישת סוכני AI (מפתחות API)' : 'AI agent access (API keys)'}
      </h2>
      <p className="mb-4 text-sm text-fg-muted">
        {he
          ? 'כדאי ליצור מפתח נפרד לכל סוכן חיצוני. שם המפתח יופיע לצד הטיוטות שהסוכן שולח.'
          : 'Use a separate key for each external agent. The key name appears on drafts the agent submits.'}
      </p>

      {/* one-time token reveal */}
      {issued && (
        <div className="mb-4 rounded-md border border-warning bg-warning-soft p-3">
          <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
            <ShieldAlert size={14} />
            {SCOPES[issued.key.scope].label[lang]} ·
            {he ? 'העתק עכשיו — המפתח לא יוצג שוב:' : 'Copy now — this key will not be shown again:'}
          </p>
          <div className="flex items-center gap-2">
            <code dir="ltr" className="flex-1 select-all break-all rounded bg-surface px-2 py-1 font-mono text-xs">
              {newToken}
            </code>
            <Button size="sm" variant="secondary" onClick={copyToken}>
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? (he ? 'הועתק' : 'Copied') : he ? 'העתק' : 'Copy'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setIssued(null)}>
              {he ? 'סגור' : 'Dismiss'}
            </Button>
          </div>
        </div>
      )}

      {/* create form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && !create.isPending && scope !== 'alignment') create.mutate({ name: name.trim(), scope });
        }}
        className="flex flex-col gap-2 sm:flex-row"
      >
        <Input
          dir="auto"
          aria-label={he ? 'שם המפתח' : 'Key name'}
          maxLength={80}
          placeholder={he ? 'שם המפתח (למשל "Claude Code במחשב")' : 'Key name (e.g. "Claude Code on desktop")'}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="min-w-0 sm:flex-1"
        />
        <select
          value={scope}
          disabled={create.isPending}
          onChange={(e) => { setScope(e.target.value as ApiKeyScope); create.reset(); }}
          className="rz-select h-9 rounded-md border border-border bg-surface ps-2 text-sm text-foreground"
          aria-label={he ? 'הרשאות המפתח' : 'Key scope'}
          aria-describedby="agent-key-scope"
        >
          {Object.entries(SCOPES).map(([value, { label }]) => (
            <option key={value} value={value}>{label[lang]}</option>
          ))}
        </select>
        {scope !== 'alignment' && <Button type="submit" disabled={!name.trim() || create.isPending}>
          {he ? 'צור מפתח' : 'Create key'}
        </Button>}
      </form>
      <p id="agent-key-scope" className="mb-4 mt-2 text-sm text-fg-muted" aria-live="polite">
        {SCOPES[scope].help[lang]}
      </p>
      {scope === 'alignment' && !!name.trim() && <AlignmentPicker key={me?.id}
        disabled={!name.trim() || create.isPending}
        onCreate={(selection, bookSession) => create.mutate({ name: name.trim(), scope, selection, bookSession })} />}
      {create.isError && <p role="alert" className="text-sm text-danger">{he ? 'יצירת המפתח נכשלה.' : 'Could not create the key.'}</p>}
      {revoke.isError && <p role="alert" className="text-sm text-danger">{he ? 'ביטול המפתח נכשל.' : 'Could not revoke the key.'}</p>}

      {/* key list */}
      {keysError ? (
        <p role="alert" className="text-sm text-danger">{he ? 'טעינת המפתחות נכשלה.' : 'Could not load keys.'}</p>
      ) : !keys ? null : activeKeys.length === 0 ? (
        <p className="text-sm text-fg-faint">{he ? 'אין מפתחות פעילים' : 'No active keys'}</p>
      ) : (
        <div className="flex flex-col">
          {activeKeys.map((k) => (
            <div key={k.id} className="flex items-center gap-3 border-b border-border py-2.5 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate text-sm font-medium">
                  {k.name}
                </p>
                <p className="text-xs text-fg-subtle">
                  <bdi>#{k.id}</bdi>{' · '}
                  {k.lastUsedAt
                    ? (he ? 'שימוש אחרון ' : 'Last used ') + new Date(k.lastUsedAt).toLocaleString()
                    : he
                      ? 'טרם נעשה שימוש'
                      : 'Never used'}
                </p>
                {k.selection && <SelectionDetails saved={k.selection} />}
              </div>
              <Badge variant={k.scope === 'write' ? 'warning' : 'neutral'}>
                {SCOPES[k.scope].label[lang]}
              </Badge>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => revoke.mutate(k.id)}
                aria-label={`${he ? 'בטל מפתח' : 'Revoke key'} ${k.name}`}
                title={he ? 'בטל מפתח' : 'Revoke'}
              >
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
        </div>
      )}

      <PendingAgentDrafts />
      <CalendarFeedBlock />

      {/* agent activity */}
      <button
        onClick={() => setShowActivity((v) => !v)}
        className="mt-5 flex items-center gap-2 text-sm font-medium text-fg-muted hover:text-foreground"
      >
        <Bot size={15} />
        {he ? 'פעילות סוכנים אחרונה' : 'Recent agent activity'}
        <span className={cn('transition-transform', showActivity && 'rotate-90')}>‹</span>
      </button>
      {showActivity && <ActivityList />}
    </Card>
  );
}

function PendingAgentDrafts() {
  const { lang, t } = useLang();
  const he = lang === 'he';
  const drafts = usePendingAgentDrafts();
  return (
    <section className="mt-5 border-t border-border pt-4" aria-labelledby="agent-drafts">
      <h3 id="agent-drafts" className="mb-2 text-sm font-medium">
        {he ? 'טיוטות מסוכנים שממתינות לאישורך' : 'Agent drafts awaiting your review'}
      </h3>
      {drafts.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-danger">
          {he ? 'טעינת הטיוטות נכשלה.' : 'Could not load drafts.'}
          <Button size="sm" variant="secondary" onClick={() => drafts.refetch()} loading={drafts.isFetching}>
            {he ? 'נסה שוב' : 'Try again'}
          </Button>
        </div>
      )}
      {drafts.isPending && (
        <p role="status" className="text-sm text-fg-muted">{t('loading')}</p>
      )}
      {drafts.data?.map((draft) => <ProposalCard key={draft.id} proposal={draft} />)}
      {drafts.isSuccess && !drafts.data.length && (
        <p role="status" className="text-sm text-fg-muted">{he ? 'אין טיוטות ממתינות.' : 'No pending drafts.'}</p>
      )}
    </section>
  );
}

function CalendarFeedBlock() {
  const { lang } = useLang();
  const he = lang === 'he';
  const qc = useQueryClient();
  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const createFeed = useMutation({
    mutationFn: () =>
      api.post<{ token: string }>('/api-keys', { name: he ? 'פיד לוח השנה' : 'Calendar feed', scope: 'read' }),
    onSuccess: (res) => {
      setFeedUrl(`${window.location.origin}/api/feeds/calendar.ics?key=${res.token}`);
      setCopied(false);
      qc.invalidateQueries({ queryKey: ['api-keys'] });
    },
  });

  return (
    <div className="mt-5 border-t border-border pt-4">
      <p className="mb-2 flex items-center gap-2 text-sm font-medium">
        <CalendarDays size={15} /> {he ? 'פיד לוח השנה (ICS)' : 'Calendar feed (ICS)'}
      </p>
      <p className="mb-2 text-xs text-fg-muted">
        {he
          ? 'להצגת פעולות ומטרות עם תאריך יעד בלוח השנה. הכתובת כוללת מפתח קריאה נפרד שמאפשר גם לקרוא תוכן בחשבון. שמור עליה בסוד.'
          : 'Show dated actions and goals in your calendar. Keep this URL private. It includes a separate read-only key that can also read your account content.'}
      </p>
      {feedUrl ? (
        <div className="flex items-center gap-2">
          <code dir="ltr" className="flex-1 select-all break-all rounded bg-surface px-2 py-1 font-mono text-xs">
            {feedUrl}
          </code>
          <Button
            size="sm"
            variant="secondary"
            aria-label={he ? 'העתק את כתובת הפיד' : 'Copy feed URL'}
            onClick={async () => {
              await navigator.clipboard.writeText(feedUrl);
              setCopied(true);
            }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="secondary" onClick={() => createFeed.mutate()} disabled={createFeed.isPending}>
          {he ? 'צור כתובת פיד' : 'Create feed URL'}
        </Button>
      )}
      {createFeed.isError && (
        <p role="alert" className="text-sm text-danger">
          {he ? 'יצירת כתובת הפיד נכשלה.' : 'Could not create the feed URL.'}
        </p>
      )}
    </div>
  );
}

function ActivityList() {
  const { lang } = useLang();
  const he = lang === 'he';
  const { data: activity, isLoading } = useAgentActivity();

  if (isLoading) return <p className="mt-2 text-sm text-fg-faint">…</p>;
  if (!activity?.length)
    return <p className="mt-2 text-sm text-fg-faint">{he ? 'אין פעילות עדיין' : 'No activity yet'}</p>;

  return (
    <div className="mt-2 flex max-h-72 flex-col gap-1 overflow-y-auto">
      {activity.map((a) => (
        <div key={a.id} className="flex items-center gap-2 rounded bg-surface px-2 py-1.5 text-xs">
          <span className="whitespace-nowrap text-fg-subtle">{new Date(a.ts).toLocaleString()}</span>
          <Badge variant={a.status < 400 ? 'success' : 'danger'}>{a.action ?? `${a.method} ${a.path}`}</Badge>
          <span className="truncate text-fg-muted" title={a.summary ?? undefined}>
            {a.summary}
          </span>
          <span className="ms-auto whitespace-nowrap text-fg-faint">{a.keyName}</span>
        </div>
      ))}
    </div>
  );
}
