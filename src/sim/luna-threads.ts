import { create } from "zustand";
import { clockNow } from "@/lib/clock";
import type { PageLink } from "./luna";

/**
 * Luna threads: every answer Luna gives about a place or a thing becomes a
 * thread pinned on that place or thing in the twin, like a team note. Follow-
 * ups land in the same thread. A thread is resolved by the viewer (the check
 * on the pin or in the panel) or by Luna herself, once there is nothing left
 * to do: the alert it was about has cleared, or it was a one-shot answer and
 * nobody came back to it. Resolved threads leave the twin and stay in the
 * inbox. Kept in this browser, like the viewer's own notes.
 */

export interface ThreadMessage {
  id: string;
  role: "user" | "luna";
  text: string;
  at: number;
  /** A recommendation card attached to Luna's reply. */
  alertId?: string;
  /** The workspace page Luna's reply points to (optional: threads saved before it existed have none). */
  page?: PageLink;
  /** Luna's own note when she closes or reopens the thread. */
  system?: boolean;
}

export interface LunaThread {
  id: string;
  /** Asset, row, zone or "SITE" the thread is about. */
  target: string;
  /** The plant it was asked about, so the pin sits on that plant. */
  spot?: string;
  /** The batch it was asked about (the pin sits where the batch is). */
  batch?: string;
  /** The first question, as asked. */
  title: string;
  messages: ThreadMessage[];
  at: number;
  updatedAt: number;
  /** The last recommendation Luna attached; when it clears, Luna closes the thread. */
  alertId?: string;
  resolved?: { by: "you" | "luna"; at: number; why?: string };
  /** The viewer has opened it since Luna last answered. */
  seen?: boolean;
}

const KEY = "luna.luna-threads.v1";
const MIN = 60_000;
let n = 0;
export const msgId = () => `m${Date.now().toString(36)}${(n++).toString(36)}`;

function seed(): LunaThread[] {
  const now = clockNow();
  const m = (role: "user" | "luna", text: string, ago: number, system?: boolean): ThreadMessage => ({ id: `seed-${role}-${ago}`, role, text, at: now - ago * MIN, ...(system ? { system } : {}) });
  return [
    {
      id: "lt-seed-tank-b",
      target: "TANK-B",
      title: "When does Stock B run out?",
      at: now - 48 * MIN,
      updatedAt: now - 47 * MIN,
      seen: true,
      messages: [
        m("user", "When does Stock B run out?", 48),
        m("luna", "[[TANK-B]] is the one tank to watch: at today's draw it runs dry in under two days. Priya has the delivery confirmed for tomorrow 07:30, so there is no need to cut EC.\n\nMix a new batch this afternoon to bridge the gap. I'll keep this open until the delivery lands.", 47),
      ],
    },
    {
      id: "lt-seed-amr-08",
      target: "AMR-08",
      title: "Why did AMR-08 head back to dock early?",
      at: now - 3 * 60 * MIN,
      updatedAt: now - 2 * 60 * MIN,
      seen: true,
      resolved: { by: "luna", at: now - 2 * 60 * MIN, why: "Battery back above 80 % and the mission finished." },
      messages: [
        m("user", "Why did AMR-08 head back to dock early?", 180),
        m("luna", "[[AMR-08]] hit its 25 % reserve 40 minutes into the run: the pack is ageing and drains about a third faster than the fleet. It is charging now and will pick up the rest of the route at 80 %.", 179),
        m("luna", "**Resolved.** Battery back above 80 % and the mission finished. Closing this thread.", 120, true),
      ],
    },
  ];
}

interface Saved {
  threads: LunaThread[];
}
function load(): Saved | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Saved) : undefined;
  } catch {
    return undefined;
  }
}
function save(threads: LunaThread[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ threads } satisfies Saved));
  } catch {
    /* private mode: threads last for the session */
  }
}

interface ThreadsState {
  threads: LunaThread[];
  /** The thread open in the Ask Luna panel. */
  activeId?: string;
  setActive(id: string | undefined): void;
  start(t: Omit<LunaThread, "id" | "at" | "updatedAt" | "messages">, first: ThreadMessage): string;
  append(id: string, m: ThreadMessage): void;
  resolve(id: string, by: "you" | "luna", why?: string): void;
  reopen(id: string): void;
  markSeen(id: string): void;
}

function initial(): LunaThread[] {
  const saved = load();
  if (!saved) return seed();
  return saved.threads;
}

export const useThreads = create<ThreadsState>((set, get) => ({
  threads: initial(),
  activeId: undefined,
  setActive(id) {
    set({ activeId: id });
    if (id) get().markSeen(id);
  },
  start(t, first) {
    const id = `lt${Date.now().toString(36)}${(n++).toString(36)}`;
    const now = clockNow();
    const thread: LunaThread = { ...t, id, at: now, updatedAt: now, messages: [first], seen: true };
    set({ threads: [...get().threads, thread], activeId: id });
    save(get().threads);
    return id;
  },
  append(id, m) {
    set({
      threads: get().threads.map((t) =>
        t.id === id
          ? {
              ...t,
              messages: [...t.messages, m],
              updatedAt: m.at,
              ...(m.alertId ? { alertId: m.alertId } : {}),
              // A question on a closed thread opens it again.
              ...(m.role === "user" && t.resolved ? { resolved: undefined } : {}),
              seen: get().activeId === id,
            }
          : t,
      ),
    });
    save(get().threads);
  },
  resolve(id, by, why) {
    set({ threads: get().threads.map((t) => (t.id === id && !t.resolved ? { ...t, resolved: { by, at: clockNow(), ...(why ? { why } : {}) } } : t)) });
    save(get().threads);
  },
  reopen(id) {
    set({ threads: get().threads.map((t) => (t.id === id ? { ...t, resolved: undefined, updatedAt: clockNow() } : t)) });
    save(get().threads);
  },
  markSeen(id) {
    if (get().threads.find((t) => t.id === id)?.seen) return;
    set({ threads: get().threads.map((t) => (t.id === id ? { ...t, seen: true } : t)) });
    save(get().threads);
  },
}));

export const threads = () => useThreads.getState();

/** Luna's reply count, shown on the pin like a note's reply count. */
export const answers = (t: LunaThread) => t.messages.filter((m) => m.role === "luna" && !m.system).length;
/** The last thing Luna said in the thread. */
export const lastAnswer = (t: LunaThread) => [...t.messages].reverse().find((m) => m.role === "luna");
/** One line of plain text from Luna's markdown-ish answer. */
export const plainText = (text: string) => text.replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\*\*|(?<!\w)\*(?!\s)|(?<!\s)\*(?!\w)/g, "").replace(/\s*\n+\s*/g, " ").trim();
