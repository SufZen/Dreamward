import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

export interface JournalEntry {
  id: string;
  entryDate: number;
  sourceDate?: string | null;
  title: string | null;
  bodyRichtext: string;
  mood: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Count the same calendar days that the journal displays, including on
 * short and long days at daylight-saving transitions. */
export function journalStreak(dates: number[], now = Date.now()): number {
  const day = (ms: number) => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60_000) / 86_400_000);
  const days = new Set(dates.map(day));
  const today = day(now);
  let cursor = days.has(today) ? today : today - 1;
  let streak = 0;
  while (days.has(cursor--)) streak++;
  return streak;
}

// A date-only source keeps the same day in the journal, streak and search
// even if the viewer changes time zones. Ordinary timestamps stay local.
function localJournalDay(entry: JournalEntry): JournalEntry {
  return entry.sourceDate
    ? { ...entry, entryDate: new Date(entry.sourceDate + 'T12:00:00').getTime() }
    : entry;
}

export const useJournal = (q?: string) =>
  useQuery({
    queryKey: ['journal', q ?? ''],
    queryFn: () => api.get<JournalEntry[]>(`/journal${q ? `?q=${encodeURIComponent(q)}` : ''}`),
    select: (rows) => rows.map(localJournalDay).sort((a, b) => b.entryDate - a.entryDate),
  });

export const useJournalEntry = (id: string | undefined) =>
  useQuery({
    queryKey: ['journal-entry', id],
    queryFn: () => api.get<JournalEntry>(`/journal/${id}`),
    select: localJournalDay,
    enabled: !!id,
  });

export function useCreateJournal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<JournalEntry>('/journal', { bodyRichtext: '' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['journal'] }),
  });
}

export function useUpdateJournal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { id: string; title?: string | null; bodyRichtext?: string }) =>
      api.put(`/journal/${vars.id}`, { title: vars.title, bodyRichtext: vars.bodyRichtext }),
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['journal'] });
      qc.invalidateQueries({ queryKey: ['journal-entry', vars.id] });
    },
  });
}

export function useDeleteJournal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/journal/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['journal'] }),
  });
}
