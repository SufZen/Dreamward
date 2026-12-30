import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@dreamward/design-system';
import { alignmentSelectionSchema, type AlignmentOptions, type AlignmentSelection, type BoardPreview } from '@dreamward/shared';
import { useMe } from '@/features/auth/useAuth';
import { api } from '@/lib/api';
import { useLang } from '@/lib/lang';

const empty: AlignmentSelection = {
  chapterId: null, sectionIds: [], visionIds: [], goalIds: [], actions: [], board: null,
};
const toggle = (ids: string[], id: string) => ids.includes(id) ? ids.filter((v) => v !== id) : [...ids, id];

export function AlignmentPicker({ saved, onCreate, disabled }: {
  saved?: AlignmentSelection;
  onCreate?: (selection: AlignmentSelection, bookSession: string) => void;
  disabled?: boolean;
}) {
  const { lang } = useLang();
  const he = lang === 'he';
  const { data: me } = useMe();
  const { data, isError } = useQuery({
    queryKey: ['alignment-options', me?.id], enabled: !!me, gcTime: 0, staleTime: 0,
    queryFn: () => api.get<AlignmentOptions>('/api-keys/alignment-options'),
  });
  if (isError) return <p role="alert">{he ? 'לא ניתן לטעון את הבחירה.' : 'Could not load selection.'}</p>;
  if (!data) return <p role="status">{he ? 'בטעינה…' : 'Loading…'}</p>;
  return <SelectionForm key={data.bookSession} data={data} saved={saved} onCreate={onCreate} disabled={disabled} />;
}

function SelectionForm({ data, saved, onCreate, disabled }: {
  data: AlignmentOptions;
  saved?: AlignmentSelection;
  onCreate?: (selection: AlignmentSelection, bookSession: string) => void;
  disabled?: boolean;
}) {
  const he = useLang().lang === 'he';
  const [selection, setSelection] = useState(saved ?? empty);
  const [boardId, setBoardId] = useState(saved?.board?.id ?? '');
  const preview = useQuery({
    queryKey: ['alignment-preview', data.bookSession, boardId], enabled: !!boardId, gcTime: 0, staleTime: 0,
    queryFn: () => api.get<BoardPreview>('/api-keys/alignment-board/' + encodeURIComponent(boardId)),
    retry: false,
  });

  const board = preview.data?.board;
  const revision = preview.data?.revision;
  const matches = !!revision && selection.board?.revision === revision && selection.board.id === boardId;
  const valid = alignmentSelectionSchema.safeParse(selection).success && (!boardId || matches);
  const check = (title: string, selected: boolean, change: () => void) => (
    <label className="flex items-start gap-2 py-1">
      <input type="checkbox" className="mt-1 shrink-0" checked={selected} onChange={change} />
      <span dir="auto" className="min-w-0 break-words">{title}</span>
    </label>
  );
  const { chapter, sections, visions, goals, actions, boards } = data;
  const visible = (selected: boolean) => !saved || selected;
  const label = (row: { labelEn: string; labelHe: string }) => he ? row.labelHe : row.labelEn;
  const title = (kind: string) => kind === 'vision' ? (he ? 'חזון' : 'Vision') : (he ? 'זהות' : 'Identity');
  const selectedActions = selection.actions.map((a) => a.id);

  return (
    <fieldset disabled={!!saved} className="mb-4 min-w-0 space-y-3 rounded-lg bg-surface p-3 text-sm">
      {chapter && visible(selection.chapterId === chapter.id) && check(
        (he ? 'פרק נוכחי · ' : 'Current chapter · ') + chapter.title,
        selection.chapterId === chapter.id,
        () => setSelection({ ...selection, chapterId: selection.chapterId ? null : chapter.id }),
      )}
      <details open={!!saved}>
        <summary className="cursor-pointer font-medium">
          {he ? 'חזון וזהות' : 'Vision and identity'} · {selection.sectionIds.length + selection.visionIds.length}
        </summary>
        <div className="mt-2 grid gap-x-3 sm:grid-cols-2">
          {sections.filter((s) => visible(selection.sectionIds.includes(s.id))).map((s) =>
            <div key={s.id}>{check(label(s) + ' · ' + title(s.sectionType), selection.sectionIds.includes(s.id),
              () => setSelection({ ...selection, sectionIds: toggle(selection.sectionIds, s.id) }))}</div>)}
        </div>
        {visions.filter((v) => visible(selection.visionIds.includes(v.id))).map((v) =>
          <div key={v.id}>{check(label(v), selection.visionIds.includes(v.id),
            () => setSelection({ ...selection, visionIds: toggle(selection.visionIds, v.id) }))}</div>)}
      </details>
      {!!goals.length && <div>
        <p className="font-medium">{he ? 'מטרות ופעולות' : 'Goals and actions'}</p>
        {!saved && <p className="mb-1 text-xs text-fg-muted">
          {he ? 'סימון מטרה מאפשר לבחור פעולות בנפרד. ההתקדמות מחושבת רק לפעולות שסומנו.'
            : 'Select a goal to choose its actions individually. Only selected actions count toward progress.'}
        </p>}
        {goals.filter((g) => visible(selection.goalIds.includes(g.id))).map((g) => {
          const selected = selection.goalIds.includes(g.id);
          return <div key={g.id}>
            {check(g.title, selected, () => setSelection({
              ...selection, goalIds: toggle(selection.goalIds, g.id),
              actions: selection.actions.filter((a) => a.goalId !== g.id),
            }))}
            {selected && actions.filter((a) => a.goalId === g.id).map(({ id, title }) => {
              const chosen = selection.actions.some((a) => a.id === id && a.goalId === g.id);
              return visible(chosen) && <div className="ps-6" key={id}>{check(title, chosen, () => setSelection({
                ...selection, actions: selectedActions.includes(id)
                  ? selection.actions.filter((a) => a.id !== id)
                  : [...selection.actions, { id, goalId: g.id }],
              }))}</div>;
            })}
          </div>;
        })}
      </div>}
      {(!saved && boards.length > 0 || boardId) && <div>
        {!saved && <label className="block font-medium">
          {he ? 'לוח חזון אחד' : 'One vision board'}
          <select className="rz-select mt-1 block h-9 w-full rounded-md border border-border bg-surface ps-2" value={boardId}
            onChange={(e) => { setBoardId(e.target.value); setSelection({ ...selection, board: null }); }}>
            <option value="">{he ? 'ללא לוח' : 'No board'}</option>
            {boards.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
          </select>
        </label>}
        {boardId && (preview.isError || (saved && board && !matches)
          ? <p role="alert">{he ? 'גרסת הלוח אינה זמינה לשיתוף.' : 'Board revision unavailable.'}</p>
          : board && revision ? <div className="mt-2 space-y-1 rounded-md bg-surface-hover p-3">
            <p dir="auto" className="font-medium">{board.title}</p>
            <p dir="auto">{board.visionStatement}</p>
            {board.items.map((item) => item.kind === 'text' && <p key={item.id} dir="auto">{item.text}</p>)}
            <p className="text-xs text-fg-muted">{he
              ? 'הטקסט והפריסה של גרסה זו בלבד. התמונות נשארות פרטיות. עריכה תעצור את הגישה ללוח.'
              : 'Only this revision’s text and layout. Images stay private. Editing stops board access.'}</p>
            {!saved && check(he ? 'לשתף את הגרסה הזו' : 'Share this revision', matches,
              () => setSelection({ ...selection, board: matches ? null : { id: boardId, revision } }))}
          </div> : <p role="status">{he ? 'בטעינה…' : 'Loading…'}</p>)}
      </div>}
      {!saved && <Button disabled={disabled || !valid} onClick={() => onCreate?.(selection, data.bookSession)}>
        {he ? 'יצירת מפתח לבחירה בלבד' : 'Create selected access key'}
      </Button>}
    </fieldset>
  );
}

export function SelectionDetails({ saved }: { saved: AlignmentSelection }) {
  const { lang } = useLang();
  const [open, setOpen] = useState(false);
  return <details className="mt-1" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer text-xs text-fg-muted">{lang === 'he' ? 'מה משותף עכשיו' : 'What is shared now'}</summary>
    {open && <AlignmentPicker saved={saved} />}
  </details>;
}
