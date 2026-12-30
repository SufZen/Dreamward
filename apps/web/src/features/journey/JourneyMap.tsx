import { Check, ChevronRight, LockKeyhole, RotateCcw, X } from 'lucide-react';
import { Button, Card, cn } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import type { Lesson } from './content';
import { WeeklyIntro } from './companion/WeeklyIntro';
import { Trail } from './Trail';
import type { Progress, Pace } from './progress';

export const weeks = [
  { he: 'גילוי', en: 'Discover' },
  { he: 'חיבור', en: 'Connect' },
  { he: 'תרגול', en: 'Practice' },
];

export function PacePicker({ pace, onPick }: { pace: Pace; onPick: (value: Pace) => void }) {
  const he = useLang().lang === 'he';
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 font-medium">{he ? 'איזה קצב מתאים לי?' : 'What pace feels right?'}</legend>
      <div className="flex flex-wrap gap-2">
        {(['daily', 'flexible'] as const).map(value => (
          <label key={value} className={cn('flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm',
            value === pace ? 'border-foreground bg-surface' : 'border-border-strong')}>
            <input type="radio" name="pace" value={value} checked={pace === value}
              className="accent-[var(--rz-accent-text)]" onChange={() => onPick(value)} />
            {value === 'daily' ? (he ? 'תרגיל ביום' : 'One a day') : (he ? 'קצב חופשי' : 'At my own pace')}
          </label>
        ))}
      </div>
      <p className="text-sm text-fg-muted">
        {pace === 'daily'
          ? (he ? 'בסוף התרגיל אפשר לעצור ולחזור מחר.' : 'You can pause after each exercise and return tomorrow.')
          : (he ? 'אפשר להמשיך מיד לתרגיל הבא.' : 'Go straight to the next exercise when you’re ready.')}
      </p>
    </fieldset>
  );
}

interface Props {
  days: Lesson[];
  progress: Progress;
  demo: boolean;
  openDay: (day: number) => void;
  onPace: (pace: Pace) => void;
  onSummary: () => void;
  onRestart: () => void;
  close?: () => void;
}

export function JourneyMap({ days, progress, demo, openDay, onPace, onSummary, onRestart, close }: Props) {
  const { lang } = useLang();
  const he = lang === 'he';
  const { current, started, summary, mode, done } = progress;
  return (
    <>
      {close ? (
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold">{he ? 'מפת המסע' : 'Journey map'}</h1>
          <Button variant="ghost" onClick={close}><X size={16} />{he ? 'חזרה' : 'Return'}</Button>
        </div>
      ) : (
        <section className="grid items-center gap-4 md:grid-cols-[1.2fr_1fr]">
          <div className="space-y-3">
            <h1 className="text-3xl font-semibold sm:text-4xl">
              {started ? (he ? 'אפשר להמשיך מכאן' : 'Ready when you are') : days[0]?.question}
            </h1>
            <p className="leading-relaxed text-fg-muted">
              {he ? 'בכל יום יש שאלה ותרגיל של 10–15 דקות. אפשר לדלג, לחזור או לעצור בכל שלב.'
                : 'Each day has one question and a 10–15 minute exercise. Skip, revisit or stop at any time.'}
            </p>
          </div>
          <Trail mode={mode} guiding={started} />
        </section>
      )}
      {!started && !close && (
        <Card className="space-y-4 p-4 sm:p-5">
          <div className="flex items-start gap-3 text-sm leading-relaxed text-fg-muted">
            <LockKeyhole size={18} className="mt-0.5 shrink-0" />
            <p>{demo
              ? (he ? 'הדוגמאות מוכנות מראש. בהדגמה אין גישה לספר ואין פנייה לספק AI.' : 'Examples are scripted. The demo does not access your book or contact an AI provider.')
              : (he ? 'ההתקדמות נשמרת בדפדפן הזה. רק מה שבחרת לשמור ייכנס לספר שלך. למנחה אין גישה אליו דרך המסע. אפשר לתרגל בלי AI.'
                : 'This browser remembers your progress. You choose what to save to your book. Coaches have no access through the journey. AI is optional.')}</p>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <PacePicker pace={progress.pace} onPick={onPace} />
            <Button size="lg" onClick={() => openDay(1)}>
              {he ? 'להתחיל ביום הראשון' : 'Start day one'} <ChevronRight size={18} className="rtl:rotate-180" />
            </Button>
          </div>
        </Card>
      )}
      {started && !close && (
        <Button size="lg" className="self-start" onClick={() => summary ? onSummary() : openDay(current)}>
          {summary ? (he ? 'לתוכנית ההמשך' : 'My next steps') : (he ? `להמשיך ליום ${current}` : `Continue to day ${current}`)}
          <ChevronRight size={18} className="rtl:rotate-180" />
        </Button>
      )}
      {close && <div className="grid gap-3 lg:grid-cols-3">
        {weeks.map((week, index) => (
          <Card key={week.en} className="flex flex-col p-3">
            <h2 className="mb-1 px-2 pt-1 font-semibold">
              {he ? 'שבוע' : 'Week'} {index + 1} · {week[lang]}
            </h2>
            <div className="mb-2 px-1"><WeeklyIntro week={index + 1} lang={lang} /></div>
            {days.slice(index * 7, index * 7 + 7).map(({ day, title }) => {
              const complete = done.includes(day);
              const active = started && day === current && !summary;
              return (
                <button key={day} onClick={() => openDay(day)} aria-current={active ? 'step' : undefined}
                  className={cn('flex min-h-11 w-full items-center gap-2 rounded-md px-2 py-2 text-start text-sm hover:bg-surface-hover',
                    active && 'bg-surface font-semibold ring-1 ring-inset ring-border-strong', day % 7 === 0 && 'mt-1 border-t border-border font-medium')}>
                  <span className="sr-only">{he ? 'יום' : 'Day'}</span>
                  <span className="w-5 shrink-0 tabular-nums text-fg-muted">{day}</span>
                  <span className="flex-1">{title}</span>
                  {complete && <><Check size={16} /><span className="sr-only">{he ? 'בוצע' : 'Done'}</span></>}
                </button>
              );
            })}
          </Card>
        ))}
      </div>}
      {started && close && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" onClick={onRestart}><RotateCcw size={16} /> {he ? 'התחלה מחדש' : 'Restart journey'}</Button>
          {(summary || done.includes(21)) && <Button variant="secondary" onClick={onSummary}>{he ? 'לסיכום' : 'My summary'}</Button>}
        </div>
      )}
    </>
  );
}
