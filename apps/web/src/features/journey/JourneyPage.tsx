import { useEffect, useRef, useState } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Map, Moon, Presentation, SlidersHorizontal, Sun } from 'lucide-react';
import { Button, Card, Dialog, DreamwardLogo, Toaster, toast } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { useTheme } from '@/lib/theme';
import { LangToggle } from '@/components/layout/LangToggle';
import { useMe } from '@/features/auth/useAuth';
import { curriculumVersion, maxPackBytes, parseCourse, type Course } from './content';
import { Openings } from './companion/WeeklyIntro';
import { DreamwardCompanion } from './companion/DreamwardCompanion';
import { JourneyMap, PacePicker } from './JourneyMap';
import { LessonView, Summary } from './LessonView';
import { initial, parseProgress, toggleDay, type Progress } from './progress';

export function JourneyPage() {
  const { data: user } = useMe();
  if (!user) return null;
  return <LocalCourse key={user.id} owner={user.id} />;
}

export function JourneyDemo() {
  const { data: user } = useMe();
  return user ? <LocalCourse key={user.id} owner={user.id} demo /> : null;
}

function LocalCourse({ owner, demo }: { owner: number; demo?: boolean }) {
  const he = useLang().lang === 'he';
  const qc = useQueryClient();
  const key = ['local-journey', owner, curriculumVersion];
  const { data } = useQuery<Course>({ queryKey: key, queryFn: skipToken, gcTime: Infinity });
  const [issue, setIssue] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load(file: File) {
    setIssue(false);
    setBusy(true);
    try {
      if (file.size > maxPackBytes) throw new Error('File too large');
      const course = parseCourse(await file.text());
      if (qc.getQueryData<{ id: number }>(['me'])?.id === owner) qc.setQueryData(key, course);
    } catch {
      setIssue(true);
    } finally {
      setBusy(false);
    }
  }
  if (data) return demo ? <DemoView course={data} exit /> : (
    <Journey course={data} storageKey={`dw.journey.${curriculumVersion}.${owner}`}
      clearDrafts={() => qc.removeQueries({ queryKey: ['journey-unsaved', owner] })} />
  );
  return (
    <section className="mx-auto max-w-xl space-y-5 px-4 py-8">
      <DreamwardCompanion state="listening" mode={read(`dw.journey.${curriculumVersion}.${owner}`).mode} />
      <h1 className="text-3xl font-semibold">{demo ? (he ? 'הדגמה למנחה' : 'Coach demo') :
        (he ? 'מסע של 21 יום' : '21-day journey')}</h1>
      <Card className="space-y-4 p-5">
        <p>{he ? 'כדי להתחיל או לחזור למסע, בחרו את קובץ התרגילים שקיבלתם מ־Dreamward.' :
          'To start or resume, choose the exercise file you received from Dreamward.'}</p>
        <p className="text-sm text-fg-muted" id="pack-help">{he
          ? 'בחרו רק קובץ ממקור מוכר. הקובץ נפתח כאן במכשיר ונשאר בזיכרון הלשונית. אחרי רענון תצטרכו לבחור בו שוב. ההתקדמות נשמרת בנפרד.'
          : 'Choose a trusted file. It opens on this device in tab memory. Select it again after a refresh. Progress is stored separately.'}</p>
        <label className="block space-y-2">
          <span className="block font-medium">{he ? 'קובץ המסע' : 'Journey file'} · JSON · {curriculumVersion}</span>
          <input className="block w-full text-sm file:me-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-3 file:text-foreground"
            type="file" accept=".json,application/json" disabled={busy} aria-describedby="pack-help"
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file); }} />
        </label>
        {issue && <p role="alert">{he ? 'לא ניתן לפתוח את הקובץ. בחרו קובץ משתתף תקין עד 8 מ״ב.' :
          'Could not open this file. Choose a valid participant file up to 8 MB.'}</p>}
      </Card>
      {demo && <Link className="underline" to="/journey">{he ? 'חזרה למסע' : 'Return to journey'}</Link>}
    </section>
  );
}

export function DemoView({ course, exit }: { course: Course; exit?: boolean }) {
  const he = useLang().lang === 'he';
  const { mode, toggle } = useTheme();
  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 sm:px-6">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-2 border-b border-border py-3">
        <DreamwardLogo height={25} />
        <div className="flex items-center">
          {exit && <Link to="/journey" className="text-sm underline">{he ? 'יציאה מהדגמה' : 'Exit demo'}</Link>}
          <LangToggle />
          <Button size="icon" variant="ghost" onClick={toggle} aria-label={he ? 'החלפת ערכת צבעים' : 'Toggle theme'}>
            {mode === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </Button>
        </div>
      </header>
      <p className="mb-4 text-sm font-medium">
        {he ? 'הדגמה למנחה · פרופיל בדוי · ללא שמירה' : 'Coach demo · Fictional profile · Nothing is saved'}
      </p>
      <Journey course={course} />
      <Toaster />
    </main>
  );
}

function read(key?: string) {
  if (!key) return initial;
  try {
    return parseProgress(localStorage.getItem(key));
  } catch {
    return initial;
  }
}

type Screen = 'home' | 'map' | 'lesson' | 'summary';

function Journey({ course, storageKey, clearDrafts }: { course: Course; storageKey?: string; clearDrafts?: () => void }) {
  const { lang } = useLang();
  const he = lang === 'he';
  const demo = !storageKey;
  const [progress, setProgress] = useState(() => read(storageKey));
  const [temporary, setTemporary] = useState(false);
  const [screen, setScreen] = useState<Screen>(() => !progress.started ? 'home' : progress.summary ? 'summary' : 'lesson');
  const [returnTo, setReturnTo] = useState<Screen>('lesson');
  const [dialog, setDialog] = useState<'preferences' | 'restart' | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const days = course[lang];
  const { current, done, mode, pace } = progress;
  const lesson = days.find(d => d.day === current)!;
  const settings = he ? 'העדפות המסע' : 'Journey settings';
  const restartLabel = he ? 'להתחיל מחדש?' : 'Restart journey?';
  useEffect(() => {
    if (!storageKey) return;
    function sync(e: StorageEvent) {
      if (e.key !== storageKey) return;
      const { done, mode, pace } = parseProgress(e.newValue);
      setProgress(old => ({ ...old, done, mode, pace }));
    }
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);

  function update(changes: Partial<Progress>) {
    const latest = storageKey && !temporary ? read(storageKey) : progress;
    const next = { ...latest, ...changes };
    // Keep this tab on its own lesson even if another tab just advanced.
    setProgress({ ...progress, done: latest.done, ...changes });
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }

  useEffect(() => {
    const heading = top.current?.querySelector('h1');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    top.current?.closest('main')?.scrollTo({ top: 0 });
    if (demo) window.scrollTo({ top: 0 });
  }, [current, screen, demo]);

  function openDay(day: number) {
    update({ started: true, current: day });
    setScreen('lesson');
  }
  function summarize() {
    update({ started: true, summary: true });
    setScreen('summary');
  }
  function showMap() { setReturnTo(screen); setScreen('map'); }
  function pause() {
    update({ current: Math.min(21, current + 1) });
    setScreen('home');
  }
  const view = { progress, demo, openDay, showMap };
  return (
    <Openings.Provider value={course.openings}>
    <div ref={top} className="flex min-w-0 flex-col gap-5 sm:gap-6 [&_h1:focus]:outline-none">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <div>
          <p className="font-medium">{he ? 'מסע של 21 יום' : '21-day journey'}</p>
          <p className="text-sm text-fg-muted">{progress.started
            ? (he ? `${done.length} מתוך 21 סומנו` : `${done.length} of 21 marked`)
            : (he ? 'שלושה שבועות · בקצב שלך' : 'Three weeks · Your pace')}</p>
        </div>
        <div className="flex items-center gap-1">
          {screen !== 'map' && (
            <Button variant="secondary" onClick={showMap}><Map size={16} />{he ? 'מפת המסע' : 'Journey map'}</Button>
          )}
          <Button variant="ghost" size="icon" title={settings} aria-label={settings} onClick={() => setDialog('preferences')}>
            <SlidersHorizontal size={18} />
          </Button>
        </div>
      </div>
      {progress.started && (
        <div className="flex gap-1" aria-hidden>
          {days.map(({ day }) => (
            <div key={day} className={`h-1 flex-1 rounded-full ${day === 8 || day === 15 ? 'ms-2' : ''} ${done.includes(day) ? 'bg-foreground' : 'bg-[color:var(--rz-border-strong)]'}`} />
          ))}
        </div>
      )}
      {temporary && <p role="alert">{he ? 'אחסון הדפדפן לא זמין. ההתקדמות זמנית עד היציאה מהמסך.' : 'Browser storage is unavailable. Progress lasts until you leave this screen.'}</p>}
      {screen === 'home' || screen === 'map' ? (
        <JourneyMap {...view} days={days} onPace={value => update({ pace: value })} onSummary={summarize}
          onRestart={() => setDialog('restart')} close={screen === 'map' ? () => setScreen(returnTo) : undefined} />
      ) : screen === 'summary' ? (
        <Summary {...view} last={days[20]!} />
      ) : (
        <LessonView {...view} key={current} lesson={lesson} summarize={summarize} pauseForToday={pause} toggle={() => {
          const next = toggleDay(storageKey && !temporary ? read(storageKey) : progress, current);
          update({ done: next.done });
          toast(next.done.includes(current) ? (he ? 'היום סומן' : 'Day marked') : (he ? 'הסימון הוסר' : 'Mark removed'));
        }} />
      )}
      {!demo && (
        <footer className="border-t border-border pt-4 text-sm text-fg-muted">
          <Link to="/journey/demo" className="inline-flex min-h-10 items-center gap-2 hover:text-foreground">
            <Presentation size={17} /> {he ? 'הדגמה למנחה עם פרופיל בדוי' : 'Coach demo with a fictional profile'}
          </Link>
        </footer>
      )}
      <Dialog open={dialog !== null} label={dialog === 'restart' ? restartLabel : settings} onClose={() => setDialog(null)}>
        <div className="max-h-[80dvh] space-y-5 overflow-y-auto p-5">
          {dialog === 'restart' ? (
            <>
              <h2 className="text-xl font-semibold">{restartLabel}</h2>
              <p>{he ? 'רק סימוני ההתקדמות במסע הזה יתאפסו. הרשומות בספר שלך יישארו כפי שהן.' : 'Only journey progress will reset. Your book stays as it is.'}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setDialog(null)}>{he ? 'ביטול' : 'Cancel'}</Button>
                <Button onClick={() => { clearDrafts?.(); update({ ...initial, mode, pace }); setScreen('home'); setDialog(null); }}>
                  {he ? 'איפוס ההתקדמות' : 'Reset progress'}
                </Button>
              </div>
            </>
          ) : (
            <>
              <h2 className="text-xl font-semibold">{settings}</h2>
              <PacePicker pace={pace} onPick={value => update({ pace: value })} />
              <fieldset className="space-y-2">
                <legend className="font-medium">{he ? 'הדמות של Dreamward' : 'Dreamward companion'}</legend>
                {(['animated', 'static', 'hidden'] as const).map((choice, index) => (
                  <label key={choice} className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="companion" checked={mode === choice} onChange={() => update({ mode: choice })} />
                    {(he ? ['תנועה עדינה', 'דמות ללא תנועה', 'טקסט בלבד'] : ['Gentle motion', 'Still companion', 'Text only'])[index]}
                  </label>
                ))}
              </fieldset>
              <p className="text-sm text-fg-muted">{he ? 'אפשר לתרגל בלי AI. הליווי אינו טיפול או תחליף למנחה אנושי.' : 'AI is optional. The guide does not provide therapy or replace a human facilitator.'}</p>
              <Button onClick={() => setDialog(null)}>{he ? 'חזרה למסע' : 'Return to journey'}</Button>
            </>
          )}
        </div>
      </Dialog>
    </div>
    </Openings.Provider>
  );
}
