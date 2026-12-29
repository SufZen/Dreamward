import { ArrowLeft, ArrowRight, Check, CircleCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button, Card, buttonVariants, cn } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { WeeklyIntro } from './companion/WeeklyIntro';
import { DreamwardCompanion } from './companion/DreamwardCompanion';
import { weeks } from './JourneyMap';
import { LookBack, Practice } from './Practice';
import { FacilitatorExample, Question, ShareSelection } from './Reflection';
import type { Lesson } from './content';
import type { Progress } from './progress';

interface Props {
  progress: Progress;
  demo: boolean;
  openDay: (day: number) => void;
  showMap: () => void;
}

export function LessonView({ lesson, progress, demo, openDay, pauseForToday, toggle, summarize }: Props & {
  lesson: Lesson; toggle: () => void; summarize: () => void; pauseForToday: () => void;
}) {
  const { lang } = useLang();
  const he = lang === 'he';
  const { day } = lesson;
  const complete = progress.done.includes(day);
  const week = Math.ceil(day / 7);
  const review = day % 7 === 0;
  const last = day === 21;
  const pause = complete && progress.pace === 'daily' && !last;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div>
          <p className="mb-1 text-sm text-fg-muted">
            {he ? 'שבוע' : 'Week'} {week} · {weeks[week - 1]![lang]} · {he ? 'יום' : 'Day'} {day}
            {review && (he ? ' · סקירה שבועית' : ' · Weekly review')}
          </p>
          <h1 className="text-3xl font-semibold">{lesson.title}</h1>
        </div>
        {(day - 1) % 7 === 0 && <WeeklyIntro week={week} lang={lang} />}
      </div>
      <div className="space-y-2">
        <p className="leading-relaxed">{lesson.principle}</p>
        {lesson.script && (
          <details className="text-sm text-fg-muted">
            <summary className="w-fit cursor-pointer py-2 font-medium">{he ? 'לקריאת הפתיחה' : 'Read the introduction'}</summary>
            <p className="dw-prose py-2">{lesson.script}</p>
          </details>
        )}
      </div>
      <Card featured className="space-y-5 p-4 sm:p-6">
        <Question lesson={lesson} mode={progress.mode} guiding={complete} demo={demo} />
        <div className="space-y-2 border-t border-border pt-4">
          <h2 className="font-semibold">{he ? 'התרגול שלי' : 'My practice'}</h2>
          <p className="leading-relaxed">{lesson.exercise}</p>
          <p className="text-sm leading-relaxed text-fg-muted">{he ? 'מה אפשר לשמור' : 'What you can save'} · {lesson.artifact}</p>
        </div>
        {demo ? <FacilitatorExample lesson={lesson} /> : (
          <>
            {review && <LookBack through={day} />}
            <Practice lesson={lesson} />
          </>
        )}
      </Card>
      {review && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-fg-muted">{he ? 'אפשר לעבור שוב על הימים במפה. השיתוף עם המנחה לבחירתך.' :
            'Revisit any day on the map. Sharing with your coach is optional.'}</p>
          {!demo && <ShareSelection />}
        </div>
      )}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={complete ? 'secondary' : 'primary'} size="lg" onClick={toggle} aria-pressed={complete}>
            {complete ? <CircleCheck size={17} /> : <Check size={17} />}
            {complete ? (he ? 'ביטול סימון ביצוע' : 'Undo completion') : (he ? 'סימון שביצעתי' : 'Mark as done')}
          </Button>
          {pause && <Button onClick={pauseForToday} size="lg">{he ? 'להיום סיימתי' : 'Pause for today'}</Button>}
          <Button variant={complete && !pause ? 'primary' : 'ghost'} size="lg"
            onClick={() => last ? summarize() : openDay(day + 1)}>
            {last ? (he ? 'לסיכום ולבחירת המשך' : 'Summary and next steps') :
              complete ? (he ? 'ליום הבא' : 'Next day') : (he ? 'דילוג ליום הבא' : 'Skip to next day')}
            <ArrowRight size={16} className="rtl:rotate-180" />
          </Button>
          {day > 1 && <Button variant="ghost" className="ms-auto" onClick={() => openDay(day - 1)}>
            <ArrowLeft size={16} className="rtl:rotate-180" /> {he ? 'יום קודם' : 'Previous day'}
          </Button>}
        </div>
        <p className="text-sm text-fg-muted" role="status">
          {complete ? (he ? 'היום סומן. אפשר לחזור אליו בכל זמן.' : 'Day marked. Revisit anytime.') :
            (he ? 'הסימון מתעד ביצוע בלבד. אפשר להמשיך גם בלי לכתוב.' : 'Marking a day records completion only. You can continue without writing.')}
        </p>
      </div>
    </>
  );
}

export function Summary({ progress, demo, openDay, showMap, last }: Props & { last: Lesson }) {
  const he = useLang().lang === 'he';
  return (
    <>
      <section className="flex items-center gap-3">
        <DreamwardCompanion mode={progress.mode} state="guiding" size={80} />
        <div>
          <h1 className="text-3xl font-semibold">{he ? 'מה לקחת איתי הלאה?' : 'What will I take with me?'}</h1>
          <p className="mt-2 text-fg-muted">{he ? 'אפשר לחזור לאחד הרגעים במסע ולבחור מה, אם בכלל, כדאי לנסות שוב.' : 'Revisit a moment in the journey and decide what, if anything, to try again.'}</p>
        </div>
      </section>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { day: 1, label: he ? 'נקודת ההתחלה' : 'My starting point' },
          { day: 14, label: he ? 'מפת הכיוון שלי' : 'My direction' },
          { day: 17, label: he ? 'מה ניסיתי בפועל' : 'What I tried' },
        ].map(({ day, label }) => (
          <button key={day} onClick={() => openDay(day)} className="rounded-lg border border-border bg-card p-4 text-start hover:bg-surface-hover">
            <span className="block text-sm text-fg-muted">{he ? 'יום' : 'Day'} {day}</span>
            <span className="mt-1 flex items-center justify-between font-medium">{label}<ArrowRight size={16} className="rtl:rotate-180" /></span>
          </button>
        ))}
      </div>
      <Card className="space-y-4 p-5">
        <h2 className="text-xl font-semibold">{he ? 'תוכנית ל־30 הימים הבאים' : 'A plan for the next 30 days'}</h2>
        <p className="leading-relaxed">{last.question}</p>
        {demo ? <FacilitatorExample lesson={last} /> : (
          <>
            <LookBack through={21} />
            <Practice lesson={last} />
            <ShareSelection />
          </>
        )}
      </Card>
      <div className="flex flex-wrap gap-2">
        {!demo && <Link to="/actions" className={cn(buttonVariants({ size: 'lg' }))}>{he ? 'לבחור פעולה להמשך' : 'Choose a next action'}</Link>}
        <Button onClick={() => openDay(21)} variant="secondary" size="lg">{he ? 'לסקירה של יום 21' : 'Day 21 review'}</Button>
        <Button onClick={showMap} variant="ghost" size="lg">{he ? 'לחזור למפה' : 'Return to map'}</Button>
      </div>
    </>
  );
}
