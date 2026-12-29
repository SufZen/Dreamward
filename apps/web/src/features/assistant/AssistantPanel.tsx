import { useEffect, useRef, useState } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import { X, Send, Square, Plus, Search, Sparkles, Settings as SettingsIcon } from 'lucide-react';
import { Button, ClarityAvatar, Dialog, cn } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { DreamwardCompanion } from '@/features/journey/companion/DreamwardCompanion';
import { useBookCheck } from '@/features/journey/useBookCheck';
import { useProviders } from '@/features/settings/useLlmProviders';
import { useAssistantStore, type JourneyDraft } from './store';
import { usePageContext } from './usePageContext';
import { useAgentChat, type UiMessage } from './useAgentChat';
import { OnboardingMotion } from '@/components/OnboardingMotion';
import { ProposalCard } from './ProposalCard';

function ToolChip({ name }: { name: string }) {
  const { lang } = useLang();
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-2xs text-fg-muted">
      <Search size={10} /> {name}
    </span>
  );
}

/** Hide fenced ```json {"proposals":…} blocks — they render as proposal cards. */
function stripProposalBlocks(text: string): string {
  return text
    .replace(/```(?:json)?\s*[\s\S]*?"proposals"[\s\S]*?```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function Message({ msg, onProposalResolved }: { msg: UiMessage; onProposalResolved: (id: string, s: never) => void }) {
  const { lang } = useLang();
  const isUser = msg.role === 'user';
  const rendered = isUser ? msg.content : stripProposalBlocks(msg.content);
  return (
    <div className={cn('flex flex-col', isUser ? 'items-start' : 'items-stretch')}>
      <div
        dir="auto"
        className={cn(
          'max-w-full rounded-xl px-3.5 py-2.5 text-sm leading-relaxed',
          isUser ? 'self-start bg-surface' : 'self-stretch bg-bg-elevated',
        )}
      >
        {isUser ? (
          <span className="whitespace-pre-wrap">{msg.content}</span>
        ) : (
          <div className="dw-prose prose-sm">
            <ReactMarkdown>{rendered || (msg.streaming ? '…' : '')}</ReactMarkdown>
            {msg.interruption && (
              <p role="status" className="text-sm text-fg-muted">
                {msg.interruption === 'cancelled'
                  ? lang === 'he' ? 'התשובה נעצרה.' : 'Reply stopped.'
                  : lang === 'he' ? 'לא התקבלה תשובה מלאה. אפשר לחזור לתרגול.' : 'The reply was interrupted. You can return to the exercise.'}
              </p>
            )}
          </div>
        )}
        {msg.tools.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {msg.tools.map((t, i) => (
              <ToolChip key={i} name={t} />
            ))}
          </div>
        )}
      </div>
      {msg.proposals.map((p) => (
        <ProposalCard key={p.id} proposal={p} onResolved={(s) => onProposalResolved(p.id, s as never)} />
      ))}
    </div>
  );
}

function suggestionsFor(route: string, categoryId: string | undefined, lang: 'he' | 'en'): string[] {
  if (categoryId)
    return lang === 'he'
      ? ['מה אתה רואה בתחום הזה שאני אולי מפספס?', 'עזור לי לבחור צעד אחד קטן כאן']
      : ['What do you see here that I might be missing?', 'Help me pick one small step here'];
  if (route.startsWith('/ikigai'))
    return lang === 'he'
      ? ['מה אתה רואה בספר החיים שלי שאני אוהב באמת?', 'במה אני טוב לדעתך, לפי מה שכתבתי?', 'עזור לי לנסח את האיקיגאי שלי']
      : ['What do you see in my book that I truly love?', 'What am I good at, based on what I wrote?', 'Help me phrase my IKIGAI'];
  if (route.startsWith('/chapter'))
    return lang === 'he'
      ? ['על אילו תחומים כדאי לי להתמקד בפרק הזה?', 'מה כדאי לשים ברשימת "לא עכשיו"?']
      : ['Which areas should I focus on this chapter?', 'What belongs on my “not now” list?'];
  if (route.startsWith('/goals'))
    return lang === 'he'
      ? ['בוא נעבור על המטרות שלי יחד', 'איזו מטרה הכי תזיז אותי קדימה עכשיו?']
      : ["Let's go over my goals together", 'Which goal would move me most right now?'];
  return lang === 'he'
    ? ['במה כדאי לי להתמקד היום?', 'הזכר לי לאן אני בעצם הולך']
    : ['What should I focus on today?', 'Remind me where I’m really headed'];
}

function ChatSession({
  conversationId,
  onNewChat,
  onStreamingChange,
  journey,
  onDraftChange,
}: {
  conversationId: string | null;
  onNewChat?: () => void;
  journey?: JourneyDraft;
  onDraftChange?: (dirty: boolean) => void;
  /** Lets the header avatar show Clarity thinking while a reply streams. */
  onStreamingChange: (streaming: boolean) => void;
}) {
  const { lang } = useLang();
  const pageContext = usePageContext();
  const { messages, streaming, send, stop, markProposal } = useAgentChat(conversationId, !!journey);
  useEffect(() => onStreamingChange(streaming), [streaming, onStreamingChange]);
  const account = useBookCheck();
  const qc = useQueryClient();
  const draftKey = ['journey-unsaved', account.owner, 'chat', journey?.day];
  // Keep the cache entry observed while composing. The short recovery window
  // starts on Back, even if the writer spent a long time on this screen.
  const draft = useQuery<string>({ queryKey: draftKey, queryFn: skipToken, subscribed: !!journey });
  const [restored] = useState(() => journey && draft.data ? draft.data : undefined);
  const [input, setInput] = useState(restored ?? journey?.prompt ?? '');
  const close = useAssistantStore(s => s.close);
  const scrollRef = useRef<HTMLDivElement>(null);
  const consumeAutoSend = useAssistantStore((s) => s.consumeAutoSend);
  const autoSentRef = useRef(false);
  // Keep only the unsent text across in-app Back. Explicit discard clears it.
  useEffect(() => {
    if (!journey) return;
    const dirty = !!input.trim() && (messages.length > 0 || input !== journey.prompt);
    onDraftChange?.(dirty);
    if (!dirty) {
      if (qc.getQueryData(draftKey)) qc.setQueryData(draftKey, '');
      return;
    }
    qc.setQueryData(draftKey, input);
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [input, journey, messages.length, onDraftChange]);

  useEffect(() => {
    if (journey && !messages.length) return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: journey ? 'instant' : 'smooth' });
  }, [messages, journey]);

  // fire a one-shot opener (e.g. the weekly-review kickoff) once per mount
  useEffect(() => {
    if (journey || autoSentRef.current) return;
    const opener = consumeAutoSend();
    if (opener) {
      autoSentRef.current = true;
      void send(opener, pageContext);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (text: string) => {
    if (!text.trim() || streaming || account.checking) return;
    if (journey && !await account.check(() => { qc.removeQueries({ queryKey: draftKey }); close(); })) return;
    onDraftChange?.(false);
    setInput('');
    void send(text, pageContext);
  };

  const empty = messages.length === 0;

  return (
    <>
      <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto p-4" role={journey ? 'log' : undefined}>
        {empty && journey ? (
          <div className="space-y-3 text-sm leading-relaxed">
            {restored && <p role="status">{lang === 'he' ? 'טיוטה מהלשונית הזו שוחזרה לשיחה חדשה.' : 'Unsent text from this tab was restored into a new chat.'}</p>}
            <p className="font-medium">
              {lang === 'he' ? 'אפשר לערוך את שאלת היום לפני השליחה.' : 'You can edit today’s prompt before sending.'}
            </p>
            <p id="journey-chat-privacy" className="text-fg-muted">
              {lang === 'he'
                ? 'השיחה תישמר בחשבון שלך. ספק ה־AI הפעיל יקבל את ההודעות ומידע מהספר שלך. ל־Clarity יש גישה גם ליומן הפרטי.'
                : 'This chat will be saved in your account. Your active AI provider receives messages and context from your book. Clarity can also read your private journal.'}
            </p>
          </div>
        ) : empty ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-fg-muted">
            <Sparkles size={32} className="text-primary" />
            <p className="text-sm">
              {lang === 'he'
                ? 'היי, כאן Clarity 👋 בוא נעשה סדר: מה באמת חשוב לך, לאן אתה הולך, ומה הצעד הבא בדרך.'
                : "Hi, I'm Clarity 👋 Let's make things clear: what you truly want, where you're heading, and the next step to get there."}
            </p>
            <div className="flex flex-col gap-2">
              {suggestionsFor(pageContext.route, pageContext.categoryId, lang).map((s) => (
                <button
                  key={s}
                  onClick={() => submit(s)}
                  className="rounded-full border border-border px-3 py-1.5 text-xs hover:border-primary hover:text-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <Message key={m.id} msg={m} onProposalResolved={markProposal} />)
        )}
      </div>

      <div className="border-t border-border p-3">
        {account.issue && <p role="alert">{account.issue}</p>}
        <div className="flex items-end gap-2">
          {onNewChat && (
            <button
              onClick={onNewChat}
              title={lang === 'he' ? 'שיחה חדשה' : 'New chat'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface"
            >
              <Plus size={18} />
            </button>
          )}
          <textarea
            dir="auto"
            aria-label={journey ? (lang === 'he' ? 'הודעה ל־Dreamward' : 'Message Dreamward') : (lang === 'he' ? 'הודעה ל־Clarity' : 'Message Clarity')}
            aria-describedby={journey && empty ? 'journey-chat-privacy' : undefined}
            value={input}
            disabled={account.checking}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (!journey && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                submit(input);
              }
            }}
            rows={journey && empty ? 5 : 1}
            placeholder={journey ? (lang === 'he' ? 'כתיבת הודעה…' : 'Write a message…') : (lang === 'he' ? 'כתיבה ל-Clarity…' : 'Message Clarity…')}
            className="max-h-32 min-h-9 min-w-0 flex-1 resize-none rounded-md border border-border bg-surface px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-[color:var(--rz-accent-ring)] transition-[border-color,box-shadow]"
          />
          {streaming ? (
            <Button size="icon" variant="secondary" onClick={stop} aria-label={lang === 'he' ? 'עצירת התשובה' : 'Stop reply'}>
              <Square size={15} />
            </Button>
          ) : (
            <Button size="icon" onClick={() => submit(input)} disabled={!input.trim() || account.checking} aria-label={lang === 'he' ? 'שליחה' : 'Send'}>
              <Send size={15} />
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

export function AssistantPanel() {
  const { lang } = useLang();
  const qc = useQueryClient();
  const owner = useBookCheck().owner;
  const { open, conversationId, focusMode, close, setConversationId, journey } = useAssistantStore();
  const { data: providers, isError, isPending } = useProviders();
  const [newCounter, setNewCounter] = useState(0);
  const [streaming, setStreaming] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!open) { setDirty(false); setStreaming(false); } }, [open]);
  const hasActiveProvider = providers?.some((p) => p.isActive);

  const sessionKey = conversationId ?? `new-${newCounter}`;

  if (!open) return null;

  if (journey) {
    const he = lang === 'he';
    const label = he ? 'שיחה עם Dreamward' : 'Talk with Dreamward';
    function leave() {
      if ((dirty || streaming) && !window.confirm(he
        ? 'לסגור את השיחה? טיוטה שלא נשלחה תימחק ותשובה בתהליך תיעצר.'
        : 'Close the chat? Any unsent draft will be discarded and the current reply will stop.')) return;
      qc.removeQueries({ queryKey: ['journey-unsaved', owner, 'chat', journey?.day] });
      close();
    }
    return (
      <Dialog open onClose={leave} label={label}>
        <div className="flex h-[min(80dvh,638px)] flex-col">
          <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
            <DreamwardCompanion size={44} mode={journey.mode} state={streaming ? 'thinking' : 'listening'} />
            <h2 className="font-semibold">{label}</h2>
            <Button variant="ghost" className="ms-auto px-2" onClick={leave}>
              {he ? 'חזרה לתרגול' : 'Back to exercise'}
            </Button>
          </header>
          {!isError && hasActiveProvider ? (
            <ChatSession conversationId={null} journey={journey} onStreamingChange={setStreaming} onDraftChange={setDirty} />
          ) : (
            <div className="space-y-4 overflow-y-auto p-5 text-sm">
              <p role="status" className="text-fg-muted">
                {isPending
                  ? he ? 'בדיקת זמינות של Clarity…' : 'Checking Clarity availability…'
                  : he ? 'השיחה אינה זמינה כרגע. אפשר להמשיך בתרגול באופן עצמאי.' : 'Chat is unavailable. You can continue on your own.'}
              </p>
              <p dir="auto" className="whitespace-pre-wrap">{journey.prompt}</p>
            </div>
          )}
        </div>
      </Dialog>
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-[color:var(--rz-overlay)] sm:hidden" onClick={close} />
      <aside
        className={cn(
          'fixed inset-y-0 z-50 flex flex-col border-s border-border bg-bg-sunken shadow-rz-3',
          'inset-x-0 sm:inset-x-auto sm:end-0',
          focusMode ? 'sm:w-[560px]' : 'sm:w-[420px]',
        )}
      >
        <header className="flex items-center gap-2 border-b border-border px-4 py-3">
          <ClarityAvatar size={28} state={streaming ? 'thinking' : 'idle'} aria-hidden title="" />
          <span className="font-semibold">Clarity</span>
          <button onClick={close} className="ms-auto text-fg-muted hover:text-foreground">
            <X size={18} />
          </button>
        </header>

        {hasActiveProvider === false ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-fg-muted">
            <OnboardingMotion name="clarity" className="max-w-[280px]" />
            <p className="text-sm">
              {lang === 'he'
                ? 'עוד צעד אחד כדי לפגוש את Clarity — חבר מודל AI בהגדרות כדי להתחיל.'
                : 'Clarity is almost ready to meet you — connect an AI model in Settings to begin.'}
            </p>
            <Link to="/settings" onClick={close}>
              <Button size="sm">
                <SettingsIcon size={14} /> {lang === 'he' ? 'הגדרות AI' : 'AI settings'}
              </Button>
            </Link>
          </div>
        ) : (
          <ChatSession
            key={sessionKey}
            conversationId={conversationId}
            onStreamingChange={setStreaming}
            onNewChat={() => {
              setConversationId(null);
              setNewCounter((c) => c + 1);
            }}
          />
        )}
      </aside>
    </>
  );
}
