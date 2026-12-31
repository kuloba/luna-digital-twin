import { ArrowUp, Command, CornerDownLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/format";
import { twin, useTwin } from "@/sim/store";
import { useInsight } from "./AskBar";
import { isQuestion, search, type Item } from "./CommandSearch";
import { askLuna } from "./luna-chat";
import { LunaMove } from "./LunaMove";
import { lunaPlace, useLunaPlace } from "./luna-stage";
import { useChatPage } from "./LunaShortcut";
import { Kbd, LunaMark } from "./ui";

/**
 * Ask Luna, folded into the info panel (dock looks). The panel already says
 * what you're looking at, so the composer at its foot needs no place chip or
 * summary: one suggested question as a chip, and the input. Luna's answer
 * shows in the panel above it, in place of the selection's page, until you
 * close it or pick something else. Typing an ID or a name lists matches
 * above the input instead (the old ⌘K find), so there is one place to type.
 */

type Focuser = (seed: string) => void;
const focusers = new Set<Focuser>();

/** A look's own Luna input (Atlas's card on the canvas) takes ⌘K ahead of the panel's composer. */
let primary: Focuser | null = null;
export function setPrimaryComposer(f: Focuser | null) {
  primary = f;
}

/** True in the dock looks, where the composer in the info panel takes ⌘K, and wherever a look has its own Luna input. */
export function hasComposer() {
  return primary !== null || lunaPlace() === "side" || (typeof document !== "undefined" && document.documentElement.hasAttribute("data-dock"));
}

/** ⌘K, /, the hero and the nav's "Ask Luna": open the panel if it is folded and put the caret in its composer. */
export function focusComposer(seed = "") {
  const t = twin();
  if (t.searchOpen) t.setSearchOpen(false);
  if (primary) return primary(seed);
  // the folded card carries a composer too; only the pills-only fold needs to open back up
  if (t.rpMode === "bar") t.setRpMode("card");
  if (t.panelCollapsed) t.setPanelCollapsed(false);
  if (t.sheet === "peek") t.setSheet("half");
  // the composer may mount with the panel: hand it the seed once it is there
  let tries = 0;
  const go = () => {
    const f = [...focusers].pop();
    if (f) return f(seed);
    if (tries++ < 20) requestAnimationFrame(go);
  };
  go();
}

/** Close Luna's answer and give the panel back to what is selected. */
export function closeConversation() {
  const t = twin();
  t.setRightPanel(t.selectedId ? "inspector" : "brief");
}

export function PanelAsk({ compact = false }: { compact?: boolean }) {
  const ins = useInsight();
  const panel = useTwin((s) => s.rightPanel);
  const chat = useTwin((s) => s.chat);
  const talking = panel === "luna" && chat.length > 0;
  // Atlas with Luna in the side panel: the way back to the canvas sits where the way here was.
  const side = useLunaPlace() === "side";
  const chatPage = useChatPage((s) => s.open);
  const selectedId = useTwin((s) => s.selectedId);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const f: Focuser = (seed) => {
      setQ(seed);
      requestAnimationFrame(() => {
        const el = input.current;
        if (!el) return;
        // the panel may still be sliding in from the right: don't let the page scroll to it
        el.focus({ preventScroll: true });
        el.setSelectionRange(el.value.length, el.value.length);
      });
    };
    focusers.add(f);
    return () => {
      focusers.delete(f);
    };
  }, []);

  const query = q.trim();
  // An ID or a name finds things; a question goes to Luna. Matches list above the input as you type.
  const finds: Item[] = useMemo(() => {
    if (!query || isQuestion(query)) return [];
    return search(query, () => setQ("")).filter((i) => i.group !== "Luna" && i.key !== "ask").slice(0, compact ? 3 : 5);
  }, [query, compact]);
  useEffect(() => setCursor(0), [query]);

  const send = (text: string) => {
    const t = text.trim();
    if (!t) return;
    // the answer needs the full panel to read
    const st = twin();
    if (st.rpMode !== "full") st.setRpMode("full");
    askLuna(t, { followUp: talking, about: side ? selectedId : undefined });
    setQ("");
  };
  const about = ins.tag === "Campus" ? "the campus" : ins.tag;
  const chip = ins.prompts[0];

  return (
    <div data-panel-ask data-compact={compact || undefined} className={cn("shrink-0", compact ? "px-2 pt-1.5 pb-2" : "px-3 pt-2 pb-3")}>
      {finds.length ? (
        <div data-ask-finds className="mb-1.5 flex flex-col gap-0.5" role="listbox" aria-label="Matches">
          {finds.map((it, i) => (
            <button key={it.key} type="button" role="option" aria-selected={i === cursor} onMouseEnter={() => setCursor(i)} onMouseDown={(e) => e.preventDefault()} onClick={it.run} className={cn("flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left", i === cursor && "bg-panel-3")}>
              <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-panel-2 text-ink-2 ring-1 ring-line ring-inset">{it.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-ink">{it.title}</span>
                <span className="block truncate text-[11px] text-muted">{it.sub}</span>
              </span>
              {i === cursor ? <CornerDownLeft className="size-3.5 shrink-0 text-faint" /> : null}
            </button>
          ))}
        </div>
      ) : chip && !query && !talking && !((side || chatPage) && panel === "luna") ? (
        <div className="mb-2 flex items-center">
          <button type="button" data-ask-chip onClick={() => send(chip.prompt)} title={`Ask Luna: ${chip.prompt}`} className="h-7 max-w-full truncate rounded-full px-3 text-[12px] font-medium">
            {chip.label}
          </button>
        </div>
      ) : null}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (finds.length) finds[cursor]?.run();
          else send(q);
        }}
        data-ask-composer
        data-luna-glow
        className="flex h-11 items-center gap-2.5 pr-1.5 pl-3"
      >
        {/* Luna's icon. When the panel folds away it stays on screen as her shortcut (LunaShortcut). */}
        <span data-luna-slot aria-hidden onClick={() => input.current?.focus()} className="grid size-5 shrink-0 cursor-text place-items-center">
          <LunaMark className="h-[17px] w-5" />
        </span>
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              if (q) setQ("");
              else input.current?.blur();
              return;
            }
            if (!finds.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setCursor((c) => Math.min(finds.length - 1, c + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            }
          }}
          placeholder={talking ? "Ask a follow-up…" : side ? `Ask Luna${ins.noun ? ` about ${ins.noun}` : ""}…` : `Ask Luna about ${about}…`}
          aria-label={side ? `Ask Luna about ${about}, or find a batch, row, tower…` : "Ask Luna, or find a batch, row, tower…"}
          data-luna-input
          data-ask-input
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
        />
        {side ? <LunaMove to="canvas" /> : !query && !focused ? (
          <span className="hidden shrink-0 items-center gap-0.5 min-[1280px]:flex" aria-hidden>
            <Kbd>
              <Command className="size-2.5" />
            </Kbd>
            <Kbd>K</Kbd>
          </span>
        ) : null}
        <button type="submit" disabled={!query} aria-label={finds.length ? "Open" : "Ask Luna"} data-ask-send className="grid size-8 shrink-0 place-items-center rounded-full transition disabled:opacity-40">
          <ArrowUp className="size-4" />
        </button>
      </form>
    </div>
  );
}
