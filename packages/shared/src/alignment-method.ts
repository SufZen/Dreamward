import { z } from 'zod';

export interface AlignmentInput {
  chapter: { id: string; title: string; focusCategoryIds: readonly string[] } | null;
  sections: readonly { id: string; categoryId: string; sectionType: string }[];
  goals: readonly { id: string; title: string; categoryId: string | null; status: string }[];
  actions: readonly {
    id: string; title: string; goalId: string | null; status: string; dueDate: number | null;
    completedAt: number | null; deletedAt?: number | null; linkedType?: string | null; linkedId?: string | null;
  }[];
}

export const alignmentMethodSchema = z.object({
  daily: z.object({
    actionId: z.string(), goalId: z.string(), chapterId: z.string().nullable(),
    sectionIds: z.array(z.string()), reason: z.object({ en: z.string(), he: z.string() }),
  }).nullable(),
  choices: z.array(z.enum(['do', 'skip', 'rest'])),
  weekly: z.object({
    from: z.number(), to: z.number(), completedActionIds: z.array(z.string()), openActionIds: z.array(z.string()),
  }),
});
export type AlignmentMethod = z.infer<typeof alignmentMethodSchema>;

/** Supply only authorized records. This suggestion never stores a decision or schedules a reminder. */
export function buildAlignment(input: AlignmentInput, now = Date.now()): AlignmentMethod {
  const { chapter, sections } = input;
  const goals = new Map(input.goals.map((g) => [g.id, g]));
  const linked = input.actions.flatMap((action) => {
    const goal = action.goalId && goals.get(action.goalId);
    if (!goal || action.deletedAt != null) return [];
    if ((action.linkedType != null || action.linkedId != null) &&
        (action.linkedType !== 'goal' || action.linkedId !== goal.id)) return [];
    const focus = goal.categoryId && chapter?.focusCategoryIds.includes(goal.categoryId) ? chapter : null;
    return [{ action, goal, focus }];
  });
  const open = linked.filter(({ action, goal }) => action.status === 'todo' && goal.status !== 'achieved');
  // Prefer chapter focus, then earliest due date. IDs break ties across clients.
  open.sort((a, b) => Number(!!b.focus) - Number(!!a.focus) ||
    (a.action.dueDate ?? Infinity) - (b.action.dueDate ?? Infinity) ||
    (a.action.id < b.action.id ? -1 : a.action.id > b.action.id ? 1 : 0));

  let daily: AlignmentMethod['daily'] = null;
  if (open[0]) {
    const { action, goal, focus } = open[0];
    daily = {
      actionId: action.id, goalId: goal.id, chapterId: focus?.id ?? null,
      sectionIds: sections.filter((s) => s.categoryId === goal.categoryId &&
        (s.sectionType === 'vision' || s.sectionType === 'identity')).map((s) => s.id).sort(),
      reason: {
        en: focus ? `This step supports “${goal.title}” in a focus area of “${focus.title}”.` : `This step supports “${goal.title}”.`,
        he: focus ? `הפעולה מקדמת את המטרה ״${goal.title}״ בתחום שבמוקד הפרק ״${focus.title}״.` : `הפעולה מקדמת את המטרה ״${goal.title}״.`,
      },
    };
  }

  const from = now - 7 * 24 * 60 * 60 * 1000;
  return {
    daily, choices: daily ? ['do', 'skip', 'rest'] : ['skip', 'rest'],
    weekly: {
      from, to: now,
      completedActionIds: linked.filter(({ action: a }) => a.status === 'done' && a.completedAt != null &&
        a.completedAt >= from && a.completedAt <= now).map(({ action }) => action.id).sort(),
      openActionIds: open.map(({ action }) => action.id),
    },
  };
}
