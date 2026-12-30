import { useEffect, useMemo } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot, Cable, Inbox, Notebook, Sparkles } from 'lucide-react';
import { Button, Card, cn } from '@dreamward/design-system';
import { apiKeyScopeSchema, type DraftEdit } from '@dreamward/shared';
import { api } from '@/lib/api';
import { isDesktop } from '@/lib/desktop';
import { useLang } from '@/lib/lang';
import { useMe } from '@/features/auth/useAuth';
import { InboxEdits } from '@/features/assistant/ProposalCard';
import { AiSettings } from './AiSettings';
import { ApiKeysSettings } from './ApiKeysSettings';
import { RoutinesSettings } from './RoutinesSettings';
import { useDeactivateProvider, useProviders } from './useLlmProviders';

const supportsSelection = apiKeyScopeSchema.safeParse('alignment').success;

const paths = [
  { id: 'off', Icon: Notebook, en: 'Without AI', he: 'בלי AI', info: { en: 'Your book and daily steps', he: 'הספר והצעדים היומיים שלך' } },
  { id: 'clarity', Icon: Sparkles, en: 'Clarity', he: 'Clarity', info: { en: 'API key or local model', he: 'מפתח API או מודל מקומי' } },
  { id: 'agent', Icon: Bot, en: 'Own agent', he: 'סוכן משלך', info: { en: 'MCP or connector', he: 'MCP או מחבר חיצוני' } },
  { id: 'rest', Icon: Cable, en: 'REST API', he: 'REST API', info: { en: 'Automations', he: 'אוטומציות' } },
] as const;

export function ConnectionChoices({ current }: { current?: string }) {
  const { lang } = useLang();
  return (
    <nav aria-label={lang === 'he' ? 'אפשרויות חיבור' : 'Connection options'}
      className="grid w-full grid-cols-2 gap-2 text-start lg:grid-cols-4">
      {paths.map(({ id, Icon, info, ...label }) => (
        <Link key={id} to={`/settings?connection=${id}`} aria-current={id === current ? 'page' : undefined}
          className={cn('rounded-lg border p-3 text-sm transition-colors hover:bg-surface-hover',
            id === current ? 'border-primary bg-surface' : 'border-border')}>
          <span className="flex items-center gap-2 font-medium"><Icon aria-hidden size={16} />{label[lang]}</span>
          <span className="mt-1 block text-xs text-fg-muted">{info[lang]}</span>
        </Link>
      ))}
    </nav>
  );
}

export function ConnectionCenter() {
  const { lang, t } = useLang();
  const he = lang === 'he';
  const [params] = useSearchParams();
  const location = useLocation();
  const { data: me } = useMe();
  // Preserve only unsaved edits for this account. Leaving the panel clears one-time keys.
  const edits = useMemo(() => new Map<string, DraftEdit>(), [me?.id]);
  const providers = useProviders();
  const active = providers.data?.find((p) => p.isActive);
  const off = useDeactivateProvider();
  const keys = useQuery({
    queryKey: ['api-keys', me?.id], enabled: !!me, staleTime: 0, gcTime: 0,
    queryFn: () => api.get<{ revokedAt: number | null }[]>('/api-keys'),
    select: (rows) => rows.some((row) => row.revokedAt == null),
  });
  const current = paths.find((p) => p.id === params.get('connection'))?.id;
  const external = current === 'agent' || current === 'rest';

  useEffect(() => {
    if (location.hash !== '#agent-drafts') return;
    const heading = document.getElementById('agent-drafts');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
      heading.scrollIntoView({ block: 'start' });
    }
  }, [location]);

  return (
    <section className="flex min-w-0 flex-col gap-4" aria-labelledby="connections">
      <Card className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold" id="connections">{he ? 'חיבורי AI' : 'AI connections'}</h2>
            <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
              {isDesktop ? (he ? 'החשבון המקומי במכשיר הזה' : 'Local account on this device')
                : <>{he ? 'החשבון הנוכחי' : 'Current account'} · <bdi dir="ltr">{me?.email}</bdi></>}
            </p>
          </div>
          <Link to="/settings?connection=agent#agent-drafts"
            className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline">
            <Inbox size={16} />{he ? 'תיבת הטיוטות' : 'Draft inbox'}
          </Link>
        </div>
        <div role="status" className="flex flex-wrap gap-x-5 gap-y-1 text-sm [overflow-wrap:anywhere]">
          <p>Clarity · {providers.isError ? (he ? 'מצב לא ידוע' : 'Status unknown') : !providers.data ? t('loading')
            : active ? <>{he ? 'ספק נבחר' : 'Selected provider'} <bdi>{active.name}</bdi></> : (he ? 'כבוי' : 'Off')}</p>
          <p>{he ? 'גישה חיצונית' : 'External access'} · {keys.isError ? (he ? 'מצב לא ידוע' : 'Status unknown')
            : keys.isPending ? t('loading') : keys.data ? (he ? 'יש מפתחות פעילים' : 'Active keys') : (he ? 'אין מפתחות פעילים' : 'No active keys')}</p>
        </div>
        <ConnectionChoices current={current} />
        {current === 'off' && (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p>{he
              ? 'הספר, הפעולות והסקירה השבועית זמינים גם בלי AI. כיבוי Clarity שומר את הספקים ואת הגדרות השגרות להפעלה מחדש.'
              : 'Your book, steps and weekly review work without AI. Turning off Clarity keeps your providers and routine settings for later.'}</p>
            {active && <Button size="sm" loading={off.isPending} onClick={() => off.mutate(active.id)}>
              {he ? 'כיבוי Clarity' : 'Turn off Clarity'}
            </Button>}
            {off.isError && <p role="alert" className="text-danger">{he ? 'הכיבוי נכשל. אפשר לנסות שוב.' : 'Could not turn off Clarity. Try again.'}</p>}
            <Link to="/settings?connection=agent" className="text-primary underline">
              {he ? 'גישה חיצונית נפרדת. כאן אפשר לבדוק ולבטל מפתחות.' : 'External access is separate. Review or revoke keys here.'}
            </Link>
          </div>
        )}
        {external && (
          <div className="grid gap-2 text-sm text-fg-muted">
            {current === 'agent' ? (
              <>
                <p className="[overflow-wrap:anywhere]">
                  {he ? 'לחיבור מקומי דרך stdio, הגדירו במנהל הסודות של הסוכן את' : 'For local stdio, set'}{' '}
                  <code dir="ltr">DREAMWARD_URL</code> {he ? 'ואת' : 'and'} <code dir="ltr">DREAMWARD_API_KEY</code>{' '}
                  {he ? 'עם מפתח ייעודי. הפעילו את הפקודה שמתאימה להרשאה שלו.' : 'in the agent’s secret store. Use a dedicated key and run the command for its permission.'}
                </p>
                <ul className="grid gap-2 [overflow-wrap:anywhere]">
                  {supportsSelection && <li>{he ? 'קריאת פריטים שנבחרו' : 'Selected records only'}
                    <code className="block" dir="ltr">dreamward mcp --alignment-only</code></li>}
                  <li>{he ? 'טיוטות בלבד' : 'Drafts only'}
                    <code className="block" dir="ltr">dreamward mcp --proposals-only</code></li>
                  <li>{he ? 'קריאה בלבד של כל הספר' : 'Read-only (whole book)'}
                    <code className="block" dir="ltr">dreamward mcp --require-read</code></li>
                  <li>{he ? 'קריאה וכתיבה' : 'Read & write'}
                    <code className="block" dir="ltr">dreamward mcp</code></li>
                </ul>
                <p>{he
                  ? 'לחיבור פרטי אפשר להשתמש ב־Secure MCP Tunnel אם המחבר תומך בו. Remote MCP דורש שרת מתווך עם אימות. ההגדרות כאן אינן מקימות או בודקות את החיבורים האלה.'
                  : 'Use a Secure MCP Tunnel where your connector supports it. Remote MCP needs a separate authenticated bridge. Dreamward does not set up or verify either transport here.'}</p>
              </>
            ) : (
              <p>{he ? 'לאוטומציה יש להשתמש בכתובת השרת עם הנתיב' : 'Use your server URL with'} <code dir="ltr">/api/v1</code>.
                {' '}{he ? 'את המפתח שומרים במנהל הסודות של האוטומציה ומעבירים בכותרת' : 'Store the key in your automation’s secret store. Send it in the request header'} <code dir="ltr">Authorization: Bearer &lt;key&gt;</code>.</p>
            )}
            <p>{he
              ? 'כדאי לבחור הרשאה מצומצמת לכל חיבור. ״טיוטות בלבד״ מאפשרת להציע פעולה או רשומה ליומן בלי לקרוא את הספר. אם האוטומציה כבר מתזמנת את המשימה, השאירו את השגרה המקבילה של Clarity כבויה.'
              : 'Give each connection the least access it needs. Drafts only can suggest steps or journal entries without reading your book. If an automation already runs a task, leave the matching Clarity routine off.'}</p>
          </div>
        )}
      </Card>
      {current === 'clarity' && <><AiSettings /><RoutinesSettings /></>}
      {external && (
        <InboxEdits.Provider key={me?.id} value={edits}>
          <ApiKeysSettings key={current} />
        </InboxEdits.Provider>
      )}
    </section>
  );
}
