import { createHash } from 'node:crypto';
import { and, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import {
  alignmentOptionsSchema, alignmentSchema, buildAlignment, selectedBoardSchema,
  type AlignmentSelection, type BoardPreview,
} from '@dreamward/shared';
import { stripHtml } from '../agent/text';
import { getDb, getDbContext, schema } from '../db/client';
import { activeFramework } from '../lib/framework';
import { rollupProgress } from './progress';

const { actions, categories, categorySections, goals, lifeChapters, lifeVisionPrompts, moodboards } = schema;
const allowedSection = inArray(categorySections.sectionType, ['vision', 'identity']);
// Legacy goal links have neither polymorphic column set. Disagreeing links
// must never grant access through the legacy column.
const linked = and(isNull(actions.deletedAt), isNotNull(actions.goalId), or(
  and(isNull(actions.linkedType), isNull(actions.linkedId)),
  and(eq(actions.linkedType, 'goal'), eq(actions.linkedId, actions.goalId)),
));

/** Owner-only picker. Never called from a bearer route. */
export function alignmentOptions() {
  const db = getDb();
  const labels = new Map<string, string>(activeFramework().structure.visionPrompts.map((p) => [p.id, p.en]));
  return alignmentOptionsSchema.parse({
    bookSession: getDbContext().bookSession,
    chapter: db.select({ id: lifeChapters.id, title: lifeChapters.title }).from(lifeChapters)
      .where(eq(lifeChapters.status, 'active')).get() ?? null,
    sections: db.select({
      id: categorySections.id, categoryId: categories.id, sectionType: categorySections.sectionType,
      labelEn: categories.labelEn, labelHe: categories.labelHe,
    }).from(categorySections).innerJoin(categories, eq(categories.id, categorySections.categoryId))
      .where(allowedSection).orderBy(categories.sortOrder, categorySections.sortOrder).all(),
    visions: db.select({ id: lifeVisionPrompts.id, question: lifeVisionPrompts.question }).from(lifeVisionPrompts)
      .where(isNotNull(lifeVisionPrompts.answerRichtext)).orderBy(lifeVisionPrompts.sortOrder).all()
      .map(({ id, question }) => ({ id, labelEn: labels.get(id) ?? question, labelHe: question })),
    goals: db.select({ id: goals.id, title: goals.title }).from(goals).orderBy(goals.sortOrder).all(),
    actions: db.select({ id: actions.id, goalId: actions.goalId, title: actions.title }).from(actions)
      .where(linked).orderBy(actions.sortOrder).all(),
    boards: db.select({ id: moodboards.id, title: moodboards.title }).from(moodboards).orderBy(moodboards.sortOrder).all(),
  });
}

export function validSelection(s: AlignmentSelection, bookSession: string | undefined): boolean {
  if (bookSession !== getDbContext().bookSession) return false;
  const options = alignmentOptions();
  return (!s.chapterId || s.chapterId === options.chapter?.id) &&
    s.sectionIds.every((id) => options.sections.some((item) => item.id === id)) &&
    s.visionIds.every((id) => options.visions.some((item) => item.id === id)) &&
    s.goalIds.every((id) => options.goals.some((item) => item.id === id)) &&
    s.actions.every((a) => options.actions.some((item) => item.id === a.id && item.goalId === a.goalId)) &&
    (!s.board || previewBoard(s.board.id)?.revision === s.board.revision);
}

export function readAlignment(s: AlignmentSelection) {
  const db = getDb();
  const asOf = Date.now();
  const selectedGoals = db.select().from(goals).where(inArray(goals.id, s.goalIds)).all();
  const links = new Map(s.actions.map((a) => [a.id, a.goalId]));
  const selectedActions = db.select().from(actions).where(and(
    linked, inArray(actions.id, [...links.keys()]), inArray(actions.goalId, selectedGoals.map((g) => g.id)),
  )).all().filter((a) => links.get(a.id) === a.goalId);
  const progress = rollupProgress(selectedGoals, selectedActions, asOf);
  const chapter = s.chapterId ? db.select().from(lifeChapters)
    .where(and(eq(lifeChapters.id, s.chapterId), eq(lifeChapters.status, 'active'))).get() ?? null : null;
  const sections = db.select().from(categorySections)
    .where(and(allowedSection, inArray(categorySections.id, s.sectionIds))).all();

  // The projection schema strips private columns, nested fields and the
  // full-book risk label. Never build a digest or read a shared summary.
  return alignmentSchema.parse({
    source: 'selected_records', asOf,
    suggestion: buildAlignment({ chapter, sections, goals: selectedGoals, actions: selectedActions }, asOf),
    chapter,
    sections: sections.map(({ id, categoryId, sectionType, updatedAt, content, bodyRichtext }) => ({
      id, categoryId, sectionType, updatedAt,
      ...(sectionType === 'identity' ? { identity: content ?? {} } : { text: stripHtml(bodyRichtext) }),
    })),
    visions: db.select().from(lifeVisionPrompts).where(inArray(lifeVisionPrompts.id, s.visionIds))
      .all().map((p) => ({ id: p.id, question: p.question, text: stripHtml(p.answerRichtext), updatedAt: p.updatedAt })),
    goals: selectedGoals,
    actions: selectedActions,
    progress: [...progress.values()].map((row) => ({ ...row, source: 'selected_actions' })),
  });
}

export function previewBoard(id: string): BoardPreview | undefined {
  const db = getDb();
  const row = db.select().from(moodboards).where(eq(moodboards.id, id)).get();
  if (!row) return;
  const images = db.select().from(schema.moodboardItems).where(eq(schema.moodboardItems.moodboardId, id)).all();
  const texts = db.select().from(schema.moodboardTextItems).where(eq(schema.moodboardTextItems.moodboardId, id)).all();
  const board = selectedBoardSchema.parse({
    ...row, source: 'selected_records', asOf: Date.now(), imageAvailable: false,
    items: [
      ...images.map((item) => ({ ...item, kind: 'image' })),
      ...texts.map((item) => ({ ...item, kind: 'text' })),
    ].sort((a, b) => a.zIndex - b.zIndex),
  });
  // Board autosave replaces items. Bind consent to the exact visible
  // projection, including text layers that lack an updatedAt column. An
  // unchanged canvas may be saved on open, so ignore clock-only changes.
  const revision = createHash('sha256').update(JSON.stringify({ ...board, asOf: 0, updatedAt: 0 })).digest('hex');
  return { board, revision };
}
