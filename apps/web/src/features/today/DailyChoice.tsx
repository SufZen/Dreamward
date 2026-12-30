import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { buildAlignment, type AlignmentMethod, type Chapter } from '@dreamward/shared';
import { Button } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import type { Action } from '@/features/actions/hooks';
import type { Goal } from '@/features/goals/hooks';
import { useAreaLabel } from '@/features/book/hooks';
import { useMe } from '@/features/auth/useAuth';

type Choice = AlignmentMethod['choices'][number];
type Decision = { choice: 'skip' | 'rest' } | { choice: 'do'; actionId: string };

const labels = {
  do: { en: 'I’ll do this', he: 'זה הצעד שלי' },
  skip: { en: 'Skip today', he: 'דילוג להיום' },
  rest: { en: 'Choose rest', he: 'מנוחה היום' },
};

function readChoice(key: string): Decision | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    if (saved?.choice === 'skip' || saved?.choice === 'rest' ||
        (saved?.choice === 'do' && typeof saved.actionId === 'string')) return saved;
  } catch { /* Storage can be unavailable in private browsing. */ }
  return null;
}

/** A tab-local intention. Only the usual step checkbox records completion. */
export function useDailyChoice() {
  const { data: me } = useMe();
  const [day, setDay] = useState(() => new Date().toDateString());
  useEffect(() => {
    const refresh = () => setDay(new Date().toDateString());
    const timer = setTimeout(refresh, new Date().setHours(24, 0, 0, 0) - Date.now());
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [day]);

  const key = `dw.choice.${me?.id}.${day}`;
  const [state, setState] = useState(() => ({ key, decision: readChoice(key) }));
  function choose(decision: Decision | null) {
    setState({ key, decision });
    try {
      if (decision) sessionStorage.setItem(key, JSON.stringify(decision));
      else sessionStorage.removeItem(key);
    } catch { /* Still works for this visit. */ }
  }

  return { decision: state.key === key ? state.decision : readChoice(key), choose };
}

export function DailyChoice({ actions, goals, chapter, decision, choose }: {
  actions: Action[];
  goals: Goal[];
  chapter: Chapter | null;
} & ReturnType<typeof useDailyChoice>) {
  const { lang } = useLang();
  const he = lang === 'he';
  const areaLabel = useAreaLabel();
  // Link to the area itself without downloading its private section contents.
  const { daily, choices, weekly } = buildAlignment({ actions, goals, chapter, sections: [] });
  const step = actions.find((a) => a.id === daily?.actionId);
  const goal = goals.find((g) => g.id === daily?.goalId);
  const selected = decision?.choice === 'do' ? actions.find((a) => a.id === decision.actionId) : undefined;
  function select(choice: Choice) {
    if (choice !== 'do') choose({ choice });
    else if (step) choose({ choice, actionId: step.id });
  }

  return (
    <div className="my-2 grid gap-2 rounded-lg bg-surface p-3 text-sm [overflow-wrap:anywhere]">
      {decision ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="min-w-0 font-medium">
            {decision.choice === 'rest' ? (he ? 'היום בחרתי לנוח.' : 'I’m resting today.')
              : decision.choice === 'skip' ? (he ? 'דילגתי על בחירת צעד להיום.' : 'I skipped today’s choice.')
              : selected ? <>{selected.status === 'done' ? (he ? 'בוצע' : 'Done') : (he ? 'הבחירה שלי' : 'My choice')} · <bdi>{selected.title}</bdi></>
              : (he ? 'הצעד שבחרת כבר לא זמין.' : 'Your chosen step is no longer available.')}
          </p>
          <Button variant="ghost" size="sm" onClick={() => choose(null)}>{he ? 'שינוי הבחירה' : 'Change choice'}</Button>
        </div>
      ) : (
        <>
          {daily && step && goal ? (
            <>
              <h3 className="font-semibold">{he ? 'צעד אחד להיום' : 'One step for today'} · <bdi>{step.title}</bdi></h3>
              <p>{daily.reason[lang]}</p>
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-primary">
                <Link className="hover:underline" to={`/goals#goal-${goal.id}`}>{he ? 'למטרה' : 'View goal'}</Link>
                {goal.categoryId && <Link className="hover:underline" to={`/book/category/${goal.categoryId}`}>
                  {he ? 'חזון וזהות' : 'Vision and identity'} · {areaLabel(goal.categoryId)}
                </Link>}
              </div>
            </>
          ) : (
            <p>{he ? 'כדי לקבל הצעה לצעד יומי, אפשר לקשר פעולה למטרה פתוחה.' : 'Link a step to an open goal to get a daily suggestion.'}
              {' '}<Link to="/goals" className="text-primary underline">{he ? 'למטרות' : 'View goals'}</Link></p>
          )}
          <div className="flex flex-wrap gap-1">
            {choices.map((choice) => (
              <Button key={choice} size="sm" variant={choice === 'do' ? 'primary' : 'secondary'} onClick={() => select(choice)}>
                {labels[choice][lang]}
              </Button>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap justify-between gap-2 text-xs text-fg-muted">
        <span>{he ? 'הבחירה נשמרת בלשונית להיום בלבד.' : 'Your choice stays in this tab for today.'}</span>
        <Link to="/review" className="underline">
          {he ? 'סקירה שבועית' : 'Weekly review'}
          {weekly.completedActionIds.length > 0 && (he ? ' · יש צעדים שהושלמו' : ' · Steps completed')}
        </Link>
      </div>
    </div>
  );
}
