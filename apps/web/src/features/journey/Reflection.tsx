import { useState } from 'react';
import { Copy, MessageCircle, X } from 'lucide-react';
import { Button, Dialog, Textarea } from '@dreamward/design-system';
import { useLang } from '@/lib/lang';
import { useAssistantStore } from '@/features/assistant/store';
import type { Lesson } from './content';
import { useDialogTrigger } from './useDialogTrigger';
import { DreamwardCompanion, type CompanionMode } from './companion/DreamwardCompanion';

export function Question({ lesson, mode, guiding, demo }: {
  lesson: Lesson; mode: CompanionMode; guiding: boolean; demo: boolean;
}) {
  const he = useLang().lang === 'he';
  const [example, setExample] = useState(false);
  const chatOpen = useAssistantStore(s => s.open && s.journey?.day === lesson.day);
  const trigger = useDialogTrigger(!demo && chatOpen);
  const open = () => {
    if (demo) {
      setExample(!example);
      return;
    }
    useAssistantStore.getState().openPanel({ journey: {
      day: lesson.day,
      mode,
      prompt: [`${he ? 'יום' : 'Day'} ${lesson.day} · ${lesson.title}`, lesson.prompt].join('\n'),
    } });
  };
  const label = demo ? (he ? 'שיחה לדוגמה · הדמיה' : 'Example conversation · simulation') : (he ? 'שיחה עם Dreamward · בינה מלאכותית' : 'Talk with Dreamward · AI');
  return (
    <section className="space-y-3">
      <div className="relative flex items-center gap-3">
        {mode !== 'hidden' && <span aria-hidden className="pointer-events-none shrink-0">
          <DreamwardCompanion mode={mode} state={guiding || example ? 'guiding' : 'listening'} size={76} />
        </span>}
        <div>
          <h2 className="text-xl font-medium leading-snug sm:text-2xl">{lesson.question}</h2>
          {(!demo || lesson.dialogue) && <button className="mt-1 inline-flex min-h-10 items-center gap-2 rounded-md text-sm text-fg-muted hover:text-foreground"
            ref={trigger} onClick={open} aria-expanded={demo ? example : undefined} aria-haspopup={demo ? undefined : 'dialog'}>
            {mode !== 'hidden' && <span aria-hidden className="absolute start-0 top-1/2 h-[76px] w-[76px] -translate-y-1/2 rounded-full" />}
            <MessageCircle size={16} />{label}
          </button>}
        </div>
      </div>
      {example && (
        <div role="status" className="space-y-2 rounded-lg bg-surface p-4 text-sm">
          {lesson.dialogue?.map((line, index) => <p key={index} dir="auto">{line}</p>)}
          <p className="text-fg-muted">{he ? 'דוגמה כתובה מראש, ללא פנייה ל־AI.' : 'Scripted example. No AI request.'}</p>
        </div>
      )}
    </section>
  );
}

export function FacilitatorExample({ lesson }: { lesson: Lesson }) {
  const he = useLang().lang === 'he';
  return (
    <div className="space-y-3 rounded-lg bg-surface p-4 text-sm leading-relaxed">
      <p><strong>{he ? 'תשובה לדוגמה · פרופיל בדוי' : 'Sample response · fictional profile'}</strong></p>
      <p>{lesson.example}</p>
    </div>
  );
}

/** Start empty every time. Never retrieve an entry, address a recipient, or send anything. */
export function ShareSelection() {
  const he = useLang().lang === 'he';
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const label = he ? 'הכנת קטע לשיתוף' : 'Prepare an excerpt';
  function close() { setOpen(false); setText(''); setStatus(''); }
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(he ? 'הקטע הועתק. לא נשלח דבר.' : 'Copied. Nothing was sent.');
    } catch {
      setStatus(he ? 'אפשר לסמן את הקטע ולהעתיק ידנית.' : 'Select the excerpt and copy it manually.');
    }
  }
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}><Copy size={16} />{label}</Button>
      <Dialog open={open} label={label} onClose={close}>
        <div className="max-h-[80dvh] space-y-4 overflow-y-auto p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{label}</h2>
            <Button variant="ghost" size="icon" onClick={close} aria-label={he ? 'סגירה' : 'Close'}><X size={18} /></Button>
          </div>
          <label className="block text-sm">
            {he ? 'איזו תובנה או פעולה מתאים לך לשתף? רק מה שכתוב כאן יועתק ללוח המכשיר.' : 'Which insight or action would you share? Only this text will go to your clipboard.'}
            <Textarea className="mt-2" dir="auto" value={text} rows={4} onChange={e => { setText(e.target.value); setStatus(''); }} />
          </label>
            <p className="text-sm text-fg-muted">{he ? 'סגירה מוחקת את הטקסט מהחלון. עותק שנשמר בלוח המכשיר יישאר שם עד שיוחלף.' : 'Closing clears this field. Copied text stays on your clipboard until replaced.'}</p>
          <Button onClick={copy} disabled={!text.trim()}>{he ? 'העתקה ללוח' : 'Copy to clipboard'}</Button>
          <p role="status">{status}</p>
        </div>
      </Dialog>
    </>
  );
}
