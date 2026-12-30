import { useEffect, useRef } from 'react';

// The practice and chat dialogs unmount on close, before native dialog.close()
// can restore focus. Leave focus alone if another control already has it.
export function useDialogTrigger(open: boolean) {
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && document.activeElement === document.body) {
      trigger.current?.focus();
    }
    wasOpen.current = open;
  }, [open]);
  return trigger;
}
