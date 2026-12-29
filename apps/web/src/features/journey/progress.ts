import type { CompanionMode } from './companion/DreamwardCompanion';

export type Pace = 'daily' | 'flexible';
export interface Progress {
  pace: Pace;
  mode: CompanionMode;
  current: number;
  done: number[];
  started: boolean;
  summary: boolean;
}

export const initial: Progress = {
  pace: 'daily', mode: 'animated', current: 1, done: [], started: false, summary: false,
};

function validDay(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 21;
}

// Never restore free text, even if a previous version left extra fields behind.
export function parseProgress(raw: string | null): Progress {
  if (!raw) return initial;
  try {
    const saved = JSON.parse(raw);
    return {
      pace: saved.pace === 'flexible' ? 'flexible' : 'daily',
      mode: saved.mode === 'hidden' || saved.mode === 'static' ? saved.mode : 'animated',
      current: validDay(saved.current) ? saved.current : 1,
      done: Array.isArray(saved.done) ? Array.from(new Set<number>(saved.done.filter(validDay))) : [],
      started: saved.started === true,
      summary: saved.summary === true && saved.started === true,
    };
  } catch {
    return initial;
  }
}

export function toggleDay(progress: Progress, day: number): Progress {
  const done = progress.done.includes(day) ? progress.done.filter(n => n !== day) : [...progress.done, day];
  return { ...progress, done };
}
