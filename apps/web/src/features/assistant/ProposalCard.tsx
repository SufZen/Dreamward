import { useId, useState } from 'react';
import { Bot, Check, X, ChevronDown, Sparkles, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { proposalPayloadSchemas, type ProposalRow, type ProposalType } from '@dreamward/shared';
import { Button, cn, toast } from '@dreamward/design-system';
import { ApiError } from '@/lib/api';
import { useLang } from '@/lib/lang';
import { useResolveProposal } from './useProposals';

const TYPE_LABEL: Record<ProposalType, { he: string; en: string }> = {
  create_goal: { he: 'מטרה חדשה', en: 'New goal' },
  update_goal_status: { he: 'עדכון סטטוס מטרה', en: 'Update goal status' },
  create_action: { he: 'פעולה חדשה', en: 'New action' },
  update_action: { he: 'עדכון פעולה', en: 'Update action' },
  complete_action: { he: 'סיום פעולה', en: 'Complete action' },
  delete_action: { he: 'מחיקת פעולה', en: 'Delete action' },
  create_journal_entry: { he: 'רשומת יומן', en: 'Journal entry' },
  update_section_content: { he: 'עדכון מקטע', en: 'Update section' },
  update_life_vision_answer: { he: 'עדכון תשובת חזון', en: 'Update vision answer' },
  update_content_block: { he: 'עדכון תוכן', en: 'Update content' },
  save_memory: { he: 'שמירת זיכרון', en: 'Save memory' },
  complete_weekly_review: { he: 'סיום סקירה שבועית', en: 'Complete weekly review' },
};

function draftPreview({ type, payload }: ProposalRow) {
  if (type === 'create_journal_entry') {
    const { data } = proposalPayloadSchemas.create_journal_entry.safeParse(payload);
    if (data?.title) return { title: data.title, text: data.bodyMarkdown, destination: 'journal' } as const;
  } else if (type === 'create_action') {
    const { data } = proposalPayloadSchemas.create_action.safeParse(payload);
    if (data?.description) return { title: data.title, text: data.description, destination: 'actions' } as const;
  }
  return null;
}

export function ProposalCard({
  proposal: initial,
  onResolved,
}: {
  proposal: ProposalRow;
  onResolved?: (status: ProposalRow['status']) => void;
}) {
  const { lang, t } = useLang();
  const he = lang === 'he';
  const titleId = useId();
  const { approve, reject } = useResolveProposal();
  const proposal = approve.data ?? reject.data ?? initial;
  const { source } = proposal;
  const draft = source ? draftPreview(proposal) : undefined;
  const [expanded, setExpanded] = useState(false);
  const busy = approve.isPending || reject.isPending;
  const label = TYPE_LABEL[proposal.type]?.[lang] ?? proposal.type;
  const failedMessage = he ? 'לא ניתן היה להחיל את ההצעה.' : 'Could not apply the suggestion.';

  const resolve = async (decision: typeof approve) => {
    try {
      const res = await decision.mutateAsync(proposal);
      // Failed approvals also leave the pending list.
      if (res.status === 'failed') toast(failedMessage, { tone: 'danger' });
      onResolved?.(res.status);
    } catch (err) {
      const stale = err instanceof ApiError && (err.status === 409 || err.status === 404);
      const message = stale
        ? he ? 'ההצעה כבר אינה ממתינה לאישור.' : 'This suggestion is no longer pending.'
        : he ? 'לא ניתן לאמת את ההחלטה. רענן את הרשימה ונסה שוב.' : 'Could not confirm your decision. Refresh and try again.';
      toast(message, { tone: 'danger' });
    }
  };

  const resolved = proposal.status !== 'pending';

  return (
    <div
      className={cn(
        'mt-2 min-w-0 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]',
        proposal.status === 'pending' && 'border-[color:var(--rz-border-accent)] bg-[color:var(--rz-accent-soft)]',
        proposal.status === 'approved' && 'border-border bg-success-soft',
        proposal.status === 'rejected' && 'border-border bg-surface opacity-70',
        proposal.status === 'failed' && 'border-border bg-danger-soft',
      )}
    >
      <div className="flex items-center gap-2">
        {source ? (
          <Bot size={15} className="shrink-0 text-primary" />
        ) : (
          <Sparkles size={14} className="shrink-0 text-primary" />
        )}
        <span className="text-xs font-medium text-fg-muted">
          {source ? (he ? 'טיוטה מסוכן חיצוני' : 'External agent draft') : label}
        </span>
        {proposal.status === 'approved' && <CheckCircle2 size={14} className="ms-auto text-success" />}
        {proposal.status === 'rejected' && <XCircle size={14} className="ms-auto text-fg-subtle" />}
        {proposal.status === 'failed' && <AlertTriangle size={14} className="ms-auto text-danger" />}
      </div>

      {source && (
        <div className="mt-1.5 text-xs leading-relaxed text-fg-muted">
          {draft && <p>{he ? 'יעד לאחר אישור' : 'Destination on approval'} · {t(draft.destination)}</p>}
          <p>{he ? 'המקור לפי הסוכן' : 'Source reported by agent'} · <bdi>{source.sourceLabel}</bdi></p>
          <p>{he ? 'מפתח הסוכן' : 'Agent key'} · <bdi>{source.agent}</bdi></p>
          <p>
            {proposal.type === 'create_journal_entry'
              ? he ? 'תאריך המקור והרשומה ביומן' : 'Source and journal entry date'
              : he ? 'תאריך המקור' : 'Source date'}
            {' · '}<time dir="ltr" dateTime={source.sourceDate}>{source.sourceDate}</time>
          </p>
          <p>{he ? 'מזהה המקור' : 'Source reference'} · <bdi dir="ltr">{source.sourceRef}</bdi></p>
        </div>
      )}
      <p id={titleId} dir="auto" className="mt-1.5 whitespace-pre-wrap font-medium leading-snug">
        {draft?.title ?? proposal.summary}
      </p>

      {draft && (
        <p dir="auto" className="mt-1.5 whitespace-pre-wrap rounded bg-bg-elevated p-2 leading-relaxed">{draft.text}</p>
      )}
      {source && !draft && (
        <p role="alert" className="mt-1 text-sm text-danger">
          {he ? 'אי אפשר להציג את הטיוטה המלאה ולכן אי אפשר לאשר אותה.' : 'Approval is unavailable because the full draft could not be displayed.'}
        </p>
      )}
      {!source && (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="mt-1 inline-flex items-center gap-1 text-xs text-fg-subtle hover:text-fg-muted"
          >
            <ChevronDown size={12} className={cn('transition-transform', expanded && 'rotate-180')} />
            {he ? 'פרטים' : 'Details'}
          </button>
          {expanded && (
            <pre dir="ltr" className="mt-1 max-h-48 overflow-auto rounded bg-bg-elevated p-2 text-2xs text-fg-muted">
              {JSON.stringify(proposal.payload, null, 2)}
            </pre>
          )}
        </>
      )}

      {proposal.status === 'failed' && (
        <p role="alert" className="mt-1 text-sm text-danger">{source ? failedMessage : proposal.error || failedMessage}</p>
      )}

      {!resolved && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            size="sm"
            aria-describedby={titleId}
            onClick={() => resolve(approve)}
            disabled={busy || draft === null}
            loading={approve.isPending}
          >
            <Check size={13} /> {he ? 'אשר' : 'Approve'}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-describedby={titleId}
            onClick={() => resolve(reject)}
            disabled={busy}
            loading={reject.isPending}
          >
            <X size={13} /> {he ? 'דחה' : 'Reject'}
          </Button>
        </div>
      )}
    </div>
  );
}
