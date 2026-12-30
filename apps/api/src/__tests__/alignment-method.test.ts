import { describe, expect, it } from 'vitest';
import { alignmentMethodSchema, buildAlignment } from '@dreamward/shared';

const now = 1_800_000_000_000;
const week = 7 * 86_400_000;
const goal = { id: 'g', title: 'Read', categoryId: 'learning', status: 'not_relevant' };
const action = { id: 'a', title: 'Find a book', goalId: 'g', status: 'todo', dueDate: null, completedAt: null };
const input = {
  chapter: { id: 'c', title: 'Study', focusCategoryIds: ['learning'] },
  sections: [
    { id: 'v', categoryId: 'learning', sectionType: 'vision' },
    { id: 'i', categoryId: 'learning', sectionType: 'identity' },
    { id: 'private', categoryId: 'learning', sectionType: 'strategy' },
  ],
  goals: [goal, { ...goal, id: 'g2', categoryId: null }],
  actions: [{ ...action, id: 'b', goalId: 'g2', dueDate: now }, action],
};

describe('shared alignment method', () => {
  it('explains one step using only real links and works without AI', () => {
    const result = alignmentMethodSchema.parse(buildAlignment(input, now));
    expect(result.daily).toEqual({
      actionId: 'a', goalId: 'g', chapterId: 'c', sectionIds: ['i', 'v'],
      reason: { en: expect.stringContaining('Read'), he: expect.stringContaining('Study') },
    });
    expect(result.choices).toEqual(['do', 'skip', 'rest']);
    expect(result.weekly.openActionIds).toEqual(['a', 'b']);
    expect(buildAlignment({ ...input, chapter: null }, now).daily).toMatchObject({
      actionId: 'b', chapterId: null, sectionIds: [],
    });
  });

  it('avoids unlinked, deleted, conflicting or completed goals and makes no choice for the owner', () => {
    expect(buildAlignment({ ...input, goals: [] }, now)).toMatchObject({ daily: null, choices: ['skip', 'rest'] });
    expect(buildAlignment({ ...input, actions: [
      { ...action, goalId: null }, { ...action, deletedAt: now }, { ...action, linkedType: 'goal', linkedId: 'g2' },
    ] }, now).daily).toBeNull();
    expect(buildAlignment({ ...input, goals: [{ ...goal, status: 'achieved' }] }, now).daily).toBeNull();
  });

  it('reviews only linked completions in the last seven days, with a stable tie break', () => {
    const done = { ...action, status: 'done', completedAt: now - week };
    const actions = [done, { ...done, id: 'old', completedAt: now - week - 1 }, { ...done, id: 'later', completedAt: now + 1 },
      { ...done, id: 'other', goalId: 'unknown' }, { ...action, id: 'z' }, { ...action, id: 'y' }];
    const result = buildAlignment({ ...input, actions }, now);
    expect(result.weekly).toEqual({ from: now - week, to: now, completedActionIds: ['a'], openActionIds: ['y', 'z'] });
    expect(result).toEqual(buildAlignment({ ...input, actions: actions.slice().reverse() }, now));
  });
});
