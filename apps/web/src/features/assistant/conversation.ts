import type { AIChatResponse, AIProposedAction } from "@my-day/types";
import { create } from "zustand";
import { api } from "@/lib/api";

export interface Entry {
  id: number;
  role: "user" | "assistant" | "error";
  text: string;
  /** The server used a fixed sentence, so the app shows its own. */
  notice?: AIChatResponse["notice"];
  /** Has not been on the screen yet: its words appear one after the other. */
  fresh?: boolean;
  action?: AIProposedAction | null;
  status?: "open" | "added" | "refused";
  /** The entry that was made, once the person confirmed. */
  createdId?: string;
}

interface Conversation {
  entries: Entry[];
  waiting: boolean;
  /** What is typed but not sent. */
  draft: string;
  serverId?: string;
  /** Counts conversations, so a late answer cannot land in the next one. */
  run: number;
}

/** Lives in memory only: it survives a look at another page, but not a reload or signing out. */
export const useConversation = create<Conversation>(() => ({ entries: [], waiting: false, draft: "", run: 0 }));
const { getState: get, setState: set } = useConversation;

let lastId = 0;
const push = (entry: Omit<Entry, "id">) => set((s) => ({ entries: [...s.entries, { ...entry, id: ++lastId }] }));

/** Sends a message. The answer finds its way here even when the person has gone to another page. */
export async function say(text: string) {
  const message = text.trim();
  if (!message || get().waiting) return;
  const { run, serverId } = get();
  push({ role: "user", text: message });
  set({ waiting: true });
  try {
    const answer = await api.ai.chat({ message, conversationId: serverId });
    if (get().run !== run) return;
    set({ waiting: false, serverId: answer.conversationId });
    push({ role: "assistant", text: answer.reply, notice: answer.notice, fresh: true, action: answer.proposedAction, status: answer.proposedAction ? "open" : undefined });
  } catch (error) {
    if (get().run !== run) return;
    set({ waiting: false });
    push({ role: "error", text: error instanceof Error ? error.message : String(error) });
  }
}

/** Takes a failed message and its error away and sends it once more. */
export function sayAgain(errorId: number) {
  const { entries, waiting } = get();
  const at = entries.findIndex((entry) => entry.id === errorId);
  const said = entries[at - 1];
  if (waiting || said?.role !== "user") return;
  set({ entries: entries.filter((_, i) => i !== at && i !== at - 1) });
  void say(said.text);
}

export const change = (id: number, patch: Partial<Entry>) => set((s) => ({ entries: s.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) }));
export const setDraft = (draft: string) => set({ draft });
export const newConversation = () => set((s) => ({ entries: [], waiting: false, serverId: undefined, run: s.run + 1 }));
/** For signing out: nothing may be left for the next person. */
export const clearConversation = () => {
  newConversation();
  setDraft("");
};
