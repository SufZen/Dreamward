import { z } from 'zod';
import { alignmentMethodSchema } from './alignment-method';
import {
  actionSchema, chapterSchema, goalProgressSchema, goalSchema, identityContentSchema,
  moodboardItemSchema, moodboardSchema,
} from './schemas';

const id = z.string().min(1).max(128);
const link = z.object({ id, goalId: id }).strict();
const board = z.object({ id, revision: z.string().regex(/^[0-9a-f]{64}$/) }).strict();

// One immutable grant per key. A new chapter, goal, action or board needs
// another explicit selection. An action stays tied to the original goal.
export const alignmentSelectionSchema = z.object({
  chapterId: id.nullable(),
  sectionIds: z.array(id).max(32),
  visionIds: z.array(id).max(32),
  goalIds: z.array(id).max(50),
  actions: z.array(link).max(200),
  board: board.nullable(),
}).strict().refine((s) =>
  !!(s.chapterId || s.sectionIds.length || s.visionIds.length || s.goalIds.length || s.board) &&
  s.actions.every((a) => s.goalIds.includes(a.goalId)) &&
  [s.sectionIds, s.visionIds, s.goalIds, s.actions.map((a) => a.id)].every((ids) => new Set(ids).size === ids.length),
);
export type AlignmentSelection = z.infer<typeof alignmentSelectionSchema>;

const named = z.object({ id, title: z.string() });
const section = z.object({ id, categoryId: id, sectionType: z.enum(['vision', 'identity']) });
export const alignmentOptionsSchema = z.object({
  bookSession: z.string().uuid(),
  chapter: named.nullable(),
  sections: z.array(section.extend({ labelEn: z.string(), labelHe: z.string() })),
  visions: z.array(z.object({ id, labelEn: z.string(), labelHe: z.string() })),
  goals: z.array(named),
  actions: z.array(link.extend({ title: z.string() })),
  boards: z.array(named),
});
export type AlignmentOptions = z.infer<typeof alignmentOptionsSchema>;

const record = { source: z.literal('selected_records'), asOf: z.number().int() };
export const alignmentSchema = z.object({
  ...record,
  suggestion: alignmentMethodSchema,
  chapter: chapterSchema.pick({
    id: true, title: true, intention: true, focusCategoryIds: true, startDate: true, reviewDate: true, updatedAt: true,
  }).nullable(),
  sections: z.array(section.extend({
    updatedAt: z.number().int(), text: z.string().optional(), identity: identityContentSchema.optional(),
  })),
  visions: z.array(z.object({ id, question: z.string(), text: z.string(), updatedAt: z.number().int() })),
  goals: z.array(goalSchema.pick({ id: true, title: true, status: true, targetDate: true, updatedAt: true })),
  actions: z.array(actionSchema.pick({
    id: true, title: true, dueDate: true, status: true, priority: true, createdAt: true, updatedAt: true, completedAt: true,
  }).extend({ goalId: id })),
  progress: z.array(goalProgressSchema.omit({ risk: true }).extend({ source: z.literal('selected_actions') })),
});

const placement = moodboardItemSchema.pick({
  id: true, x: true, y: true, width: true, height: true, rotation: true, zIndex: true,
});
export const selectedBoardSchema = moodboardSchema.pick({
  id: true, title: true, canvasWidth: true, canvasHeight: true, visionStatement: true, updatedAt: true,
}).extend({
  ...record,
  imageAvailable: z.literal(false),
  items: z.array(z.discriminatedUnion('kind', [
    placement.extend({ kind: z.literal('image') }),
    placement.extend({ kind: z.literal('text'), text: z.string() }),
  ])),
});
export type BoardPreview = { revision: string; board: z.infer<typeof selectedBoardSchema> };
