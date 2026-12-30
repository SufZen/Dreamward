import { create } from 'zustand';
import type { CompanionMode } from '@/features/journey/companion/DreamwardCompanion';

export interface JourneyDraft {
  day: number;
  prompt: string;
  mode: CompanionMode;
}

interface AssistantState {
  open: boolean;
  /** when set, the panel pins to this conversation; null = a fresh chat */
  conversationId: string | null;
  /** wider focus layout for the weekly-review ritual */
  focusMode: boolean;
  /** a message to auto-send once when the session mounts (consumed once) */
  autoSend: string | null;
  journey: JourneyDraft | null;
  openPanel: (opts?: {
    conversationId?: string | null;
    focusMode?: boolean;
    autoSend?: string;
    journey?: JourneyDraft;
  }) => void;
  close: () => void;
  setConversationId: (id: string | null) => void;
  consumeAutoSend: () => string | null;
}

export const useAssistantStore = create<AssistantState>((set, get) => ({
  open: false,
  conversationId: null,
  focusMode: false,
  autoSend: null,
  journey: null,
  openPanel: (opts) =>
    set({
      open: true,
      conversationId: opts?.journey ? null : opts?.conversationId ?? null,
      focusMode: opts?.focusMode ?? false,
      autoSend: opts?.journey ? null : opts?.autoSend ?? null,
      journey: opts?.journey ?? null,
    }),
  close: () => set({ open: false, focusMode: false, autoSend: null, journey: null, conversationId: null }),
  setConversationId: (id) => set({ conversationId: id }),
  consumeAutoSend: () => {
    const v = get().autoSend;
    if (v) set({ autoSend: null });
    return v;
  },
}));
