import { useEffect } from 'react';
import { useLocation, useMatch } from 'react-router-dom';
import { ClarityAvatar, cn } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { useAssistantStore } from './store';
import { usePendingCount } from './useProposals';
import { AssistantPanel } from './AssistantPanel';

export function AssistantLauncher() {
  const { key } = useLocation();
  const { journey, close } = useAssistantStore();
  const inJourney = !!useMatch('/journey');

  // A draft belongs to one lesson. Also clear the store when the signed-in shell unmounts.
  useEffect(() => () => close(), [close]);
  useEffect(() => {
    if (inJourney) return () => close();
  }, [inJourney, key, close]);

  if (inJourney || journey) return inJourney && journey ? <AssistantPanel /> : null;
  return <StandardLauncher />;
}

function StandardLauncher() {
  const { lang } = useLang();
  const { open, openPanel } = useAssistantStore();
  const { data: pending } = usePendingCount();

  return (
    <>
      {!open && (
        <button
          onClick={() => openPanel()}
          title={lang === 'he' ? 'שיחה עם Clarity' : 'Talk with Clarity'}
          aria-label={lang === 'he' ? 'שיחה עם Clarity' : 'Talk with Clarity'}
          data-tour="clarity"
          className={cn(
            'fixed bottom-6 z-30 flex h-14 w-14 items-center justify-center rounded-full',
            'shadow-glow ring-1 ring-[color:var(--rz-border-accent)] rz-press transition-transform duration-spring ease-spring hover:scale-105',
            'end-6',
          )}
        >
          <ClarityAvatar size={56} state="idle" aria-hidden title="" />
          {!!pending && pending > 0 && (
            <span className="absolute -top-1 -end-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-2xs font-bold text-white">
              {pending}
            </span>
          )}
        </button>
      )}
      <AssistantPanel />
    </>
  );
}
