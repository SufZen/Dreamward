import ReactMarkdown from 'react-markdown';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, CalendarCheck } from 'lucide-react';
import { Button, Card, ClarityAvatar } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { api } from '@/lib/api';
import { useAssistantStore } from './store';
import { useAiAvailable } from '@/features/ikigai/hooks';
import { useBookCheck } from '@/features/journey/useBookCheck';

interface BriefingResponse {
  date: string;
  content: string;
  cached: boolean;
  stale: boolean;
}

export function BriefingCard() {
  const { lang } = useLang();
  const qc = useQueryClient();
  const openPanel = useAssistantStore((s) => s.openPanel);
  const isSaturday = new Date().getDay() === 6;
  const available = useAiAvailable();
  const account = useBookCheck();

  const briefing = useQuery({
    queryKey: ['briefing'],
    // A cache miss generates a briefing using the book, including recent journal entries.
    enabled: false,
    queryFn: () => api.get<BriefingResponse>('/agent/briefing'),
    retry: false,
    staleTime: 60 * 60_000,
  });

  const regenerate = useMutation({
    mutationFn: () => api.post<BriefingResponse>('/agent/briefing/regenerate'),
    onSuccess: (data) => qc.setQueryData(['briefing'], data),
  });

  const startReview = useMutation({
    mutationFn: () => api.post<{ conversationId: string }>('/agent/weekly-review/start'),
    onSuccess: (data) =>
      openPanel({
        conversationId: data.conversationId,
        focusMode: true,
        autoSend: lang === 'he' ? 'בוא נתחיל את הסקירה השבועית 🌱' : "Let's begin the weekly review 🌱",
      }),
  });

  if (!available.data) return null;

  return (
    <Card featured className="p-5">
      <div className="mb-3 flex items-center gap-2">
        <ClarityAvatar size={28} state={briefing.isLoading || regenerate.isPending ? 'thinking' : 'idle'} aria-hidden title="" />
        <h2 className="text-lg font-semibold">{lang === 'he' ? 'הבוקר שלך עם Clarity' : 'Your morning with Clarity'}</h2>
        {briefing.data && <button
          onClick={async () => { if (await account.check()) regenerate.mutate(); }}
          disabled={regenerate.isPending || account.checking}
          title={lang === 'he' ? 'רענן' : 'Regenerate'}
          className="ms-auto text-fg-subtle hover:text-foreground"
        >
          <RefreshCw size={15} className={regenerate.isPending ? 'animate-spin' : ''} />
        </button>}
      </div>

      <p className="mb-3 text-sm text-fg-muted">
        {lang === 'he'
          ? 'הכנת תדריך או סקירה עם Clarity עשויה לשלוח לספק ה־AI שלך מידע מהספר, כולל קטעים מהיומן האחרון.'
          : 'Preparing a briefing or review with Clarity may send book context, including recent journal excerpts, to your AI provider.'}
      </p>
      {account.issue && <p role="alert">{account.issue}</p>}
      {(briefing.isError || regenerate.isError) && (
        <p role="alert" className="mb-3 text-sm">
          {lang === 'he' ? 'התדריך לא זמין כרגע. אפשר לנסות שוב.' : 'Briefing unavailable. You can try again.'}
        </p>
      )}
      {briefing.isLoading || regenerate.isPending ? (
        <p className="text-sm text-fg-muted">{lang === 'he' ? 'התדריך של Clarity בדרך…' : 'Clarity is preparing something for you…'}</p>
      ) : briefing.data ? (
        <div dir="auto" className="dw-prose prose-sm">
          <ReactMarkdown>{briefing.data.content}</ReactMarkdown>
        </div>
      ) : (
        <Button variant="secondary" disabled={account.checking} onClick={async () => {
          if (await account.check()) void briefing.refetch();
        }}>
          {lang === 'he' ? 'בקשת תדריך מ־Clarity' : 'Request a briefing'}
        </Button>
      )}

      <div className="mt-4">
        <Button variant={isSaturday ? 'primary' : 'secondary'} size="sm" onClick={async () => {
          if (await account.check()) startReview.mutate();
        }} disabled={startReview.isPending || account.checking}>
          <CalendarCheck size={14} /> {lang === 'he' ? 'התחל סקירה שבועית' : 'Start weekly review'}
        </Button>
      </div>
    </Card>
  );
}
