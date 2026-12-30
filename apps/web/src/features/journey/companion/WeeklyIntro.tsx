import { createContext, useContext, useState } from 'react';
import type { Opening } from '../content';
import { Button, Dialog } from '@dreamward/design-system';
import { CirclePlay, X } from 'lucide-react';

export const Openings = createContext<Opening[]>([]);

export function WeeklyIntro({ week, lang }: { week: number; lang: 'he' | 'en' }) {
  const [open, setOpen] = useState(false);
  const he = lang === 'he';
  const film = useContext(Openings)[week - 1];
  if (!film) return null;
  const script = film[lang];

  const label = he ? `פתיח לשבוע ${week}` : `Week ${week} opening`;
  const transcript = script.split(/\r?\n\r?\n/).slice(1).map(cue => cue.split(/\r?\n/).slice(1).join(' ').trim());

  return (
    <>
      <Button variant="ghost" className="h-11 px-2" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <CirclePlay size={18} aria-hidden="true" />
        {label}
      </Button>
      <Dialog label={label} open={open} onClose={() => setOpen(false)}>
        <div className="max-h-[min(79vh,630px)] overflow-y-auto" lang={lang} dir={he ? 'rtl' : 'ltr'}>
          <div className="flex items-center justify-between gap-2 p-3 ps-5">
            <h2 className="text-lg font-semibold">{label}</h2>
            <Button variant="ghost" size="icon" aria-label={he ? 'סגירה' : 'Close'} onClick={() => setOpen(false)}>
              <X size={18} aria-hidden="true" />
            </Button>
          </div>
          <video
            key={lang}
            className="aspect-video w-full"
            controls
            muted
            playsInline
            preload="none"
            aria-label={label}
            poster={'data:image/jpeg;base64,' + film.poster}
            src={'data:video/webm;base64,' + film.video}
          >
            <track kind="captions" src={'data:text/vtt;charset=utf-8,' + encodeURIComponent(script)} srcLang={lang} label={he ? 'עברית' : 'English'} default />
          </video>
          <div className="space-y-2 p-5">
            <h3 className="font-semibold">{he ? 'לקריאה' : 'Read the opening'}</h3>
            <p className="leading-relaxed">{transcript.slice(0, -1).join(' ')}</p>
            <p className="font-medium">{transcript.at(-1)}</p>
          </div>
        </div>
      </Dialog>
    </>
  );
}
