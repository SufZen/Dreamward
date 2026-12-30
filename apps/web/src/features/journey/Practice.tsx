import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { BookOpen, Check, ChevronRight, PenLine } from 'lucide-react';
import { Button, Dialog, Input, Textarea } from '@dreamward/design-system';
import { useCreateAction } from '@/features/actions/hooks';
import { useAreaLabel, useCategories } from '@/features/book/hooks';
import { useCreateGoal, useGoals } from '@/features/goals/hooks';
import type { JournalEntry } from '@/features/journal/hooks';
import { api } from '@/lib/api';
import { useLang } from '@/lib/lang';
import type { Lesson } from './content';
import { useBookCheck } from './useBookCheck';
import { useDialogTrigger } from './useDialogTrigger';
import { useMe } from '@/features/auth/useAuth';

const selectStyle = 'block mt-1 w-full min-w-0 rounded-md bg-surface px-3 py-2 text-sm text-foreground border border-border-strong';

function GoalPicker({ goal, onSelect, disabled }: { goal: string; onSelect: (goal: string) => void; disabled: boolean }) {
  const he = useLang().lang === 'he';
  const { data, isError } = useGoals();
  return (
    <label className="block text-sm">
      {he ? 'קישור למטרה' : 'Link to a goal'}
      <select className={selectStyle} value={goal} disabled={disabled} onChange={e => onSelect(e.target.value)}>
        <option value="">{he ? 'בלי קישור' : 'No link'}</option>
        {data?.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      {isError && <span role="status">{he ? 'המטרות לא נטענו' : 'Could not load goals'}</span>}
    </label>
  );
}

function AreaLink({ day }: { day: number }) {
  const he = useLang().lang === 'he';
  const { data } = useCategories();
  const label = useAreaLabel();
  const [area, setArea] = useState('');
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
      <label className="min-w-0">
        {day === 11
          ? (he ? 'לעריכת הזהות בספר, בחרו תחום ופתחו את סעיף הזהות.' : 'Choose a life area and edit Identity in your book.')
          : (he ? 'להוספת הרגל בספר, בחרו תחום ופתחו אסטרטגיה ואז הרגלים.' : 'Choose a life area, then open Strategy and edit Habits.')}
        <select className={selectStyle} value={area} onChange={e => setArea(e.target.value)}>
          <option value="">{he ? 'בחירת תחום' : 'Choose area'}</option>
          {data?.map(c => <option key={c.id} value={c.id}>{label(c.id)}</option>)}
        </select>
      </label>
      {area && <Destination path={`/book/category/${area}`} label={label(area)} />}
    </div>
  );
}

function Destination({ path, label }: { path: string; label: string }) {
  return (
    <Link className="inline-flex min-h-10 items-center gap-1 text-sm underline underline-offset-4" to={path}>
      {label}<ChevronRight size={15} className="rtl:rotate-180" />
    </Link>
  );
}

function journalBody(value: string) {
  return value.split(/\r?\n/).map(line => {
    const safe = line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
    return `<p>${safe}</p>`;
  }).join('');
}

type EditorProps = { lesson: Lesson; onClose: () => void; onSaved: (path: string) => void };

// Mounted only on request. Save a new record, never overwrite an earlier attempt.
function Editor({ lesson, onClose, onSaved }: EditorProps) {
  const { lang } = useLang();
  const he = lang === 'he';
  const { day, title, practiceHint } = lesson;
  const qc = useQueryClient();
  const { data: me } = useMe();
  // Recover accidental in-app Back navigation for the lifetime of the query cache.
  // No persistent storage. An intentional exit, a save or sign-out clears this.
  const key = ['journey-unsaved', me?.id, day];
  const [previous] = useState(() => qc.getQueryData<Record<string, string>>(key));
  const [draft, setDraft] = useState(previous?.draft ?? '');
  const [goal, setGoal] = useState(previous?.goal ?? '');
  const [date, setDate] = useState(previous?.date ?? '');
  const [choice, setChoice] = useState(previous?.choice ?? '');
  const [discard, setDiscard] = useState(false);
  const finished = useRef(false);
  const current = useRef({ draft, goal, date, choice });
  current.current = { draft, goal, date, choice };
  useEffect(() => () => {
    if (!finished.current && Object.values(current.current).some(Boolean) && qc.getQueryData(['me']) === me)
      qc.setQueryData(key, current.current);
  }, []);
  function clear() {
    finished.current = true;
    qc.removeQueries({ queryKey: key });
  }
  function leave() {
    clear();
    onClose();
  }
  const account = useBookCheck();
  const createGoal = useCreateGoal();
  const createAction = useCreateAction();
  const entry = useMutation({
    mutationFn: (text: string) => api.post<JournalEntry>('/journal', {
      title: `Dreamward · ${he ? 'יום' : 'Day'} ${day} · ${title}`,
      bodyRichtext: journalBody(text),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['journal'] }),
  });
  const busy = account.checking || entry.isPending || createGoal.isPending || createAction.isPending;
  const error = entry.isError || createGoal.isError || createAction.isError;
  const saveLabel = day === 13 ? (he ? 'יצירת מטרה' : 'Create goal') : day === 15
    ? (he ? 'יצירת פעולה' : 'Create action') : (he ? 'שמירה ביומן הפרטי' : 'Save to private journal');

  useEffect(() => {
    if (!draft && !date && !goal && !choice) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft, date, goal, choice]);

  async function save() {
    const text = draft.trim();
    if (!text || busy || !await account.check(leave)) return;
    try {
      if (day === 13) {
        await createGoal.mutateAsync({ title: text });
        clear();
        onSaved('/goals');
      } else if (day === 15) {
        await createAction.mutateAsync({ title: text, goalId: goal || null, dueDate: date ? new Date(date + 'T12:00').getTime() : null });
        clear();
        onSaved('/actions');
      } else {
        const note = [
          choice && `${he ? 'הבחירה שלי' : 'My choice'} · ${choice}`,
          text,
          date && `${he ? 'מועד לסקירה' : 'Review date'} · ${date}`,
        ].filter(Boolean).join('\n\n');
        const { id } = await entry.mutateAsync(note);
        clear();
        onSaved(`/journal/${id}`);
      }
    } catch { /* The mutation exposes the error and the draft stays in place. */ }
  }
  function cancel() {
    if (busy) return;
    if (draft || date || goal || choice) setDiscard(true);
    else leave();
  }
  return (
    <Dialog open label={saveLabel} onClose={cancel}>
      <div className="max-h-[80dvh] space-y-4 overflow-y-auto p-5">
        <h2 className="text-xl font-semibold">{title}</h2>
        {previous && <p role="status">{he ? 'הטיוטה חזרה מזיכרון הלשונית. היא עדיין לא נשמרה בספר.' : 'Draft restored from this tab. It hasn’t been saved to your book.'}</p>}
        {day === 21 && (
          <label className="block text-sm">
            {he ? 'מה מתאים לי עכשיו?' : 'What feels right now?'}
            <select className={selectStyle} value={choice} disabled={busy} onChange={e => setChoice(e.target.value)}>
              <option value="">{he ? 'להשאיר פתוח' : 'Leave this open'}</option>
              <option>{he ? 'להמשיך בתרגול' : 'Continue practicing'}</option>
              <option>{he ? 'לנסות כיוון אחר' : 'Try a different direction'}</option>
              <option>{he ? 'לעצור כאן' : 'Pause here'}</option>
            </select>
          </label>
        )}
        <label className="block text-sm leading-relaxed">
          <span className="whitespace-pre-line">{practiceHint}</span>
          {day === 13 || day === 15 ? (
            <Input autoFocus dir="auto" className="mt-3" value={draft} onChange={e => setDraft(e.target.value)}
              aria-label={day === 13 ? (he ? 'המטרה שלי' : 'My goal') : (he ? 'הפעולה שלי' : 'My action')} disabled={busy} />
          ) : (
            <Textarea autoFocus dir="auto" rows={5} className="mt-3" value={draft} onChange={e => setDraft(e.target.value)}
              aria-label={he ? 'התרגול שלי' : 'My reflection'} disabled={busy} />
          )}
        </label>
        {day === 15 && <GoalPicker goal={goal} onSelect={setGoal} disabled={busy} />}
        {(day === 15 || day === 21) && (
          <label className="block text-sm">
            {day === 15 ? (he ? 'מועד הפעולה' : 'Action date') : (he ? 'מועד לסקירה ביומן, ללא תזכורת' : 'Review date in journal, no reminder')}
            <Input type="date" className="mt-1" value={date} onChange={e => setDate(e.target.value)} disabled={busy} />
          </label>
        )}
        <p className="text-sm text-fg-muted">
          {he ? 'השמירה יוצרת רשומה חדשה בספר שלך. אין שליחה למנחה. אם הופעלו שגרות AI בחשבון, הן עשויות להשתמש בתוכן מהספר.' :
            'Saving creates a new record in your book. Nothing goes to a coach. Any AI routines enabled on your account may use book content.'}
        </p>
        {account.issue && <p role="alert">{account.issue}</p>}
        {error && <p role="alert">{he ? 'לא התקבל אישור שמירה. כדאי לבדוק בספר לפני ניסיון נוסף.' : 'Save unconfirmed. Check your book before retrying.'}</p>}
        {discard ? (
          <>
            <p role="alert">{he ? 'לצאת ולוותר על הטיוטה?' : 'Discard this draft?'}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setDiscard(false)}>{he ? 'חזרה לכתיבה' : 'Keep writing'}</Button>
              <Button variant="ghost" onClick={leave}>{he ? 'יציאה ללא שמירה' : 'Discard and leave'}</Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} disabled={!draft.trim()} onClick={save}>{saveLabel}</Button>
            <Button variant="ghost" disabled={busy} onClick={cancel}>{he ? 'ביטול' : 'Cancel'}</Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export function Practice({ lesson }: { lesson: Lesson }) {
  const { lang, t } = useLang();
  const he = lang === 'he';
  const { day } = lesson;
  const [editing, setEditing] = useState(false);
  const trigger = useDialogTrigger(editing);
  const [saved, setSaved] = useState('');
  const account = useBookCheck();
  const label = day === 21 ? (he ? 'בחירת המשך' : 'Choose next steps') :
    day === 13 ? (he ? 'ניסוח מטרה' : 'Draft a goal') : day === 15 ? (he ? 'תכנון פעולה' : 'Plan an action')
    : (he ? 'כתיבת תרגול' : 'Write a reflection');
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Button ref={trigger} aria-haspopup="dialog" variant="secondary" size="lg" loading={account.checking} onClick={async () => {
          if (await account.check()) setEditing(true);
        }}><PenLine size={16} />
          {saved ? (he ? 'תרגול נוסף' : 'Another attempt') : label}
        </Button>
        {saved && <span role="status" className="flex items-center gap-2 text-sm"><Check size={15} />{t('saved')}
          <Destination path={saved} label={he ? 'לפתיחה ועריכה' : 'Open and edit'} /></span>}
        {day === 10 && <Destination path="/chapter" label={t('chapter')} />}
        {day === 12 && <Destination path="/book/life-vision" label={t('lifeVision')} />}
        {day === 14 && <Destination path="/goals" label={t('goals')} />}
        {day % 7 === 0 && <Destination path="/review" label={he ? 'סקירת השבוע בספר' : 'Book review'} />}
      </div>
      {account.issue && <p role="alert">{account.issue}</p>}
      {(day === 11 || day === 20) && <AreaLink day={day} />}
      {editing && <Editor lesson={lesson} onClose={() => setEditing(false)} onSaved={path => { setSaved(path); setEditing(false); }} />}
    </>
  );
}

export function LookBack({ through }: { through: number }) {
  const he = useLang().lang === 'he';
  const account = useBookCheck();
  // The search endpoint returns only matches. Open each entry in the existing editor.
  const notes = useMutation({
    mutationFn: () => api.get<Pick<JournalEntry, 'id' | 'title'>[]>('/journal?q=Dreamward'),
  });
  const matches = notes.data?.filter(row => {
    const day = row.title?.match(/^Dreamward · (?:יום|Day) (\d+) · /)?.[1];
    return day && Number(day) <= through;
  });
  return (
    <div className="text-sm">
      <Button variant="secondary" loading={notes.isPending || account.checking} onClick={async () => {
        if (notes.data) notes.reset();
        else if (await account.check()) notes.mutate();
      }}>
        <BookOpen size={16} />
        {notes.data ? (he ? 'הסתרת הרשומות' : 'Hide entries') : (he ? 'חיפוש רשומות המסע ביומן שלי' : 'Find journey entries in my journal')}
      </Button>
      {account.issue && <p role="alert">{account.issue}</p>}
      {notes.isError && <p role="alert">{he ? 'החיפוש לא הצליח. אפשר לפתוח את היומן.' : 'Search failed. You can open your journal.'}</p>}
      {matches && (
        <div className="mt-2 flex flex-col items-start">
          {matches.map(row => <Destination key={row.id} path={`/journal/${row.id}`} label={row.title!} />)}
          <p className="text-fg-muted">{he ? 'החיפוש לפי כותרת כולל גם מסעות קודמים. רשומה ששמה השתנה עשויה להופיע רק ביומן.' :
            'Title matches include past journeys. Renamed entries may only appear in your journal.'}</p>
        </div>
      )}
      {(notes.data || notes.isError) && <Destination path="/journal" label={he ? 'ליומן' : 'Open journal'} />}
    </div>
  );
}
