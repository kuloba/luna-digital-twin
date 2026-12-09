import { AnimatePresence, motion } from "motion/react";
import { Box, CornerDownLeft, Layers, MapPin, Play, Sprout } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { cropColor, statusColor } from "@/lib/theme";
import { ZONES } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { STAGES } from "@/sim/types";
import { PRESETS } from "@/sim/luna";
import { openLunaPanel } from "./dock";
import { askLuna } from "./luna-chat";
import { Kbd, LunaMark, StatusMark } from "./ui";
import { askBarRect, lastInsight } from "./AskBar";
import { focusComposer, hasComposer } from "./PanelAsk";

/**
 * ⌘K: the one place to type. It finds things (batch IDs, towers, rows,
 * sensors, robots, zones, layers) and it asks Luna. A query that reads like
 * a question puts "Ask Luna" first; anything else lists matches first.
 * Luna's answer opens in the side panel, where the conversation continues.
 */

let seed = "";
/** Open the box, optionally with text already in it (the hero's suggestions). */
export function openAsk(q = "") {
  // Dock looks: the one place to type is the composer at the foot of the info panel.
  if (hasComposer()) return focusComposer(q);
  seed = q;
  twin().setSearchOpen(true);
}

const QUESTION = /^(what|why|how|when|where|which|who|is|are|can|could|should|will|would|do|does|did|show|tell|explain|give|list|compare)\b|\?\s*$/i;
/** True when the text reads like a question for Luna rather than an ID to find. */
export function isQuestion(q: string) {
  const t = q.trim();
  return QUESTION.test(t) || t.split(/\s+/).length >= 4;
}

/** Ask Luna now: the answer opens in the side panel. */
export function askNow(q: string) {
  openLunaPanel();
  askLuna(q);
}
const ask = askNow;

const GROUPS = ["Luna", "Batches", "Assets", "Zones", "Actions"] as const;

export interface Item {
  key: string;
  group: (typeof GROUPS)[number];
  title: string;
  sub: string;
  icon: ReactNode;
  run: () => void;
  score: number;
}

export function CommandSearch() {
  const open = useTwin((s) => s.searchOpen);
  const setOpen = useTwin((s) => s.setSearchOpen);
  return (
    <AnimatePresence>
      {open ? (
        <motion.div key="search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="pointer-events-auto fixed inset-0 z-50 bg-[#0f1b2a]/12 backdrop-blur-[2px]" onMouseDown={() => setOpen(false)}>
          <Anchored>
            <Palette onClose={() => setOpen(false)} />
          </Anchored>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

/**
 * The open box grows out of the Ask Luna bar: same top, same left edge, same corners, its input
 * row the bar's height, so the bar and the box read as one control in two states. With no bar on
 * screen (a narrow window) it falls back to a centred box.
 */
function Anchored({ children }: { children: ReactNode }) {
  const [r] = useState(() => askBarRect());
  const vw = window.innerWidth;
  const width = r ? Math.min(vw - 32, Math.max(r.width, 600)) : Math.min(640, vw * 0.92);
  const left = r ? Math.min(Math.max(16, r.left + r.width / 2 - width / 2), vw - 16 - width) : (vw - width) / 2;
  const style = r ? { top: r.top, left, width, ["--ask-h" as string]: `${r.height}px` } : { top: 84, left, width };
  return (
    <motion.div
      initial={{ opacity: 0, y: r ? 0 : -8, scaleY: r ? 0.96 : 0.98 }}
      animate={{ opacity: 1, y: 0, scaleY: 1 }}
      exit={{ opacity: 0, y: r ? 0 : -8, scaleY: r ? 0.96 : 0.98 }}
      transition={{ duration: 0.16 }}
      data-ask-palette
      data-anchored={r ? "" : undefined}
      style={style}
      className="absolute origin-top overflow-hidden panel"
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </motion.div>
  );
}

function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState(() => {
    const v = seed;
    seed = "";
    return v;
  });
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const items = useMemo(() => search(q, onClose), [q, onClose]);
  useEffect(() => setCursor(0), [q]);
  const ordered = GROUPS.flatMap((g) => items.filter((i) => i.group === g));
  let flat = 0;
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setCursor((c) => Math.min(ordered.length - 1, c + 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          setCursor((c) => Math.max(0, c - 1));
        } else if (e.key === "Enter") {
          e.preventDefault();
          ordered[cursor]?.run();
        } else if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className="flex h-[var(--ask-h,52px)] items-center gap-2.5 border-b border-line pr-3 pl-2">
        <span data-ask-mark className="grid size-8 shrink-0 place-items-center rounded-full">
          <LunaMark className="h-[10px] w-[12px]" />
        </span>
        <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder={lastInsight ? `Ask Luna about ${lastInsight.tag === "Campus" ? "the campus" : lastInsight.tag}, or find a batch, tower, row…` : "Ask Luna, or find a batch, tower, row, sensor…"} aria-label="Ask Luna or find" data-ask-input className="h-full min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint" />
        <Kbd>Esc</Kbd>
      </div>
      {lastInsight && !q.trim() ? (
        <div data-ask-read className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[12px] text-muted">
          <StatusMark mark={lastInsight.tone} size={7} />
          <span className="shrink-0 font-medium text-ink-2">{lastInsight.tag}</span>
          <span className="min-w-0 flex-1 truncate">{lastInsight.text}</span>
          <span className="shrink-0 text-[10.5px] text-faint" title="Composed by rules from the twin's simulated live data, not generated by AI">from twin data</span>
        </div>
      ) : null}
      <div className="scroll-thin max-h-[420px] overflow-y-auto p-1.5">
                {GROUPS.map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="pb-1">
              <div className="px-2.5 pt-2 pb-1 text-[10px] font-medium tracking-[0.08em] text-faint uppercase">{g}</div>
              {list.map((it) => {
                const idx = flat++;
                return (
                  <button
                    key={it.key}
                    type="button"
                    onMouseEnter={() => setCursor(idx)}
                    onClick={it.run}
                    className={cn("flex w-full items-center gap-3 rounded-[7px] px-2.5 py-2 text-left", idx === cursor ? "bg-panel-3" : "")}
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-panel-2 text-ink-2 ring-1 ring-line ring-inset">{it.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{it.title}</span>
                      <span className="block truncate text-[11px] text-muted">{it.sub}</span>
                    </span>
                    {idx === cursor ? <CornerDownLeft className="size-3.5 text-faint" /> : null}
                  </button>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-3 border-t border-line bg-panel-2 px-4 py-2 text-[10.5px] text-faint">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> {ordered[cursor]?.group === "Luna" ? "ask" : "open"}
        </span>
        <span className="ml-auto">Questions go to Luna · names fly the camera there</span>
      </div>
    </div>
  );
}

const KIND_WORDS: Record<string, string> = {
  TOWER: "grow tower vertical",
  ROW: "row glasshouse crop vision camera tomato",
  AMR: "robot amr fleet",
  TANK: "tank fertigation level",
  CAMERA: "camera rail vision",
  EDGE: "edge node inference bandwidth",
  QA: "quality qa grader",
  COLD_ROOM: "cold room storage",
  TRUCK: "truck reefer dispatch",
  HVAC: "hvac climate cooling",
  DOSING: "dosing nutrient ec ph",
  ROOM: "room climate vpd",
  COMPARTMENT: "compartment glasshouse tomato climate",
};

function score(q: string, id: string, text: string) {
  const ql = q.toLowerCase();
  const il = id.toLowerCase();
  if (il === ql) return 100;
  if (il.startsWith(ql)) return 80;
  if (il.includes(ql)) return 60;
  const tl = text.toLowerCase();
  if (tl.includes(ql)) return 40;
  const words = ql.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => tl.includes(w) || il.includes(w))) return 30;
  return 0;
}

export function search(q: string, close: () => void): Item[] {
  const st = twin();
  const s = st.sim;
  const out: Item[] = [];
  const query = q.trim();
  const go = (fn: () => void) => () => {
    fn();
    close();
  };
  if (!query) {
    // The questions the bar offers about what is picked come first, then the standing ones.
    const ctx = lastInsight?.prompts ?? [];
    const asks = [...ctx.map((p) => ({ prompt: p.prompt, sub: lastInsight!.tag === "Campus" ? "Ask Luna" : `Ask Luna · about ${lastInsight!.tag}` })), ...PRESETS.map((p) => ({ prompt: p.prompt, sub: "Ask Luna" }))];
    const seen = new Set<string>();
    for (const p of asks) {
      if (seen.has(p.prompt) || seen.size >= 4) continue;
      seen.add(p.prompt);
      out.push({ key: `ask-${p.prompt}`, group: "Luna", title: p.prompt, sub: p.sub, icon: <LunaMark className="h-[9px] w-[11px]" />, run: go(() => ask(p.prompt)), score: 1 });
    }
    for (const id of ["LET-1124", "TOM-1092"]) {
      const b = s.batches[id];
      out.push({ key: id, group: "Batches", title: `${b.id} · ${b.cropName} ${b.variety}`, sub: STAGES.find((x) => x.key === b.stage)!.label, icon: <Sprout className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />, run: go(() => st.selectBatch(id, { trace: true, fly: true })), score: 1 });
    }
    for (const id of ["V2", "G2-R04", "EDGE-01", "TANK-B", "AMR-08"]) {
      const a = s.assets[id];
      out.push({ key: id, group: "Assets", title: `${a.id} · ${a.name}`, sub: a.activity, icon: <Box className="size-3.5" style={{ color: statusColor[a.status] }} />, run: go(() => st.select(id, { fly: true })), score: 1 });
    }
    out.push({ key: "tour", group: "Actions", title: "Start the guided demo", sub: "Thirteen steps through the twin", icon: <Play className="size-3.5" />, run: go(() => st.setTour({ active: true, step: 0 })), score: 1 });
    out.push({ key: "heat", group: "Actions", title: "Show VPD heat map", sub: "Layer", icon: <Layers className="size-3.5" />, run: go(() => st.setLayer("heat", "vpd")), score: 1 });
    return out;
  }
  for (const b of Object.values(s.batches)) {
    const sc = score(query, b.id, `${b.cropName} ${b.variety} ${b.stage} ${b.order?.customer ?? ""} ${b.order?.id ?? ""}`);
    if (sc) out.push({ key: b.id, group: "Batches", title: `${b.id} · ${b.cropName} ${b.variety}`, sub: `${STAGES.find((x) => x.key === b.stage)!.label}${b.order ? ` · ${b.order.customer}` : ""}`, icon: <Sprout className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />, run: go(() => st.selectBatch(b.id, { trace: true, fly: true })), score: sc + 5 });
  }
  for (const a of Object.values(s.assets)) {
    const sc = score(query, a.id, `${a.name} ${a.activity} ${KIND_WORDS[a.kind] ?? a.kind.toLowerCase()} ${a.batchId ?? ""}`);
    if (sc) out.push({ key: a.id, group: "Assets", title: `${a.id} · ${a.name}`, sub: a.activity, icon: <Box className="size-3.5" style={{ color: statusColor[a.status] }} />, run: go(() => st.select(a.id, { fly: true })), score: sc });
  }
  const plant = query.toUpperCase().match(/^(G[1-3]-R\d{2})-P\d{2}$/);
  if (plant) {
    const comp = s.cv[plant[1].slice(0, 2)];
    if (comp?.plants[query.toUpperCase()]) out.push({ key: query, group: "Assets", title: `${query.toUpperCase()} · plant`, sub: "Computer-vision plant record", icon: <Sprout className="size-3.5" />, run: go(() => (st.selectPlant(query.toUpperCase(), plant[1]), st.flyToAsset(plant[1]))), score: 99 });
  }
  for (const z of ZONES) {
    const sc = score(query, z.short, `${z.name} ${z.id}`);
    if (sc) out.push({ key: z.id, group: "Zones", title: z.short, sub: z.name, icon: <MapPin className="size-3.5" />, run: go(() => st.flyToZone(z.id)), score: sc });
  }
  const sorted = out.sort((x, y) => y.score - x.score);
  const capped: Item[] = [];
  const counts: Record<string, number> = {};
  for (const it of sorted) {
    counts[it.group] = (counts[it.group] ?? 0) + 1;
    if (counts[it.group] <= (it.group === "Assets" ? 7 : 4)) capped.push(it);
  }
  const askItem: Item = { key: "ask", group: "Luna", title: `Ask Luna: “${query}”`, sub: "Answers from the live twin, in the side panel", icon: <LunaMark className="h-[9px] w-[11px]" />, run: go(() => ask(query)), score: 0 };
  // A question goes to Luna first; an ID or a name finds things first and Luna waits at the bottom.
  if (isQuestion(query) || !capped.length) return [askItem, ...capped];
  return [...capped, { ...askItem, group: "Actions" }];
}
