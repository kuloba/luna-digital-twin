import { AnimatePresence, motion } from "motion/react";
import { Bell, BookOpenText, Box, ClipboardList, Columns2, CornerDownLeft, Layers, ListChecks, Map as MapIcon, MapPin, Moon, Palette as PaletteIcon, Play, Sparkles, Sprout, Sun, Truck, User, Wrench } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { cropColor, statusColor } from "@/lib/theme";
import { PEOPLE } from "@/sim/comments";
import { ZONES } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import { useStructures } from "@/sim/structures";
import { STAGES } from "@/sim/types";
import { PRESETS } from "@/sim/luna";
import { SOPS } from "@/studio/data/sops";
import { PAGES } from "@/studio/registry";
import { revealTwin, useStudio, type Panel } from "@/studio/state";
import { useBarrie } from "@/barrie/store";
import { clockNow } from "@/lib/clock";
import { useViews } from "@/sim/views";
import { incidentsFor, whenLabel as alertWhen } from "@/studio/data/incidents";
import { whenLabel } from "@/studio/data/tasks";
import { ops } from "@/studio/ops";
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
  // On a page that composer is out of sight, so the box opens over the page.
  if (hasComposer() && !useStudio.getState().panel) return focusComposer(q);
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
  revealTwin();
  openLunaPanel();
  askLuna(q);
}
const ask = askNow;

export const GROUPS = ["Luna", "Batches", "Orders", "Assets", "Zones", "Pages", "Work", "Alerts", "People", "Procedures", "Actions"] as const;

/** Words a person would type for each workspace page, beyond its name. */
const PAGE_WORDS: Record<string, string> = {
  crops: "batch batches lot lots crop seed sow seeding tomato lettuce",
  yield: "forecast plan kg actual target tonnes yield",
  ipm: "pest pests spray whitefly botrytis aphids mildew scout scouting biocontrol ipm",
  recipes: "setpoint setpoints climate vpd temperature humidity light recipe",
  irrigation: "water feed tank tanks fertigation ec ph drain irrigation",
  tasks: "task tasks todo crew crews today assign",
  harvest: "pick picking picker rows crew hours harvest plan",
  dispatch: "orders order trucks truck dispatch load reefer customer",
  equipment: "robot robots amr hvac service repair maintenance work order equipment",
  sops: "sop sops procedure procedures steps how to haccp checklist",
  safety: "haccp food safety trace swab recall hold lot",
  incidents: "alert alerts history incident log went wrong",
  planning: "space towers rooms week planning slots bookings",
  energy: "power kwh electricity heat co2 tariff energy",
  systems: "sensors controllers edge connected cameras",
  people: "team staff access roles who people",
  settings: "units thresholds notifications preferences settings",
};

/** Group order: the best match's group first; Luna first for a question; Actions last. */
export function orderGroups(items: Item[]): (typeof GROUPS)[number][] {
  const best = (g: (typeof GROUPS)[number]) => Math.max(0, ...items.filter((i) => i.group === g).map((i) => i.score));
  const rest = GROUPS.filter((g) => g !== "Luna" && g !== "Actions" && items.some((i) => i.group === g)).sort((a, b) => best(b) - best(a));
  const luna = items[0]?.group === "Luna" ? ["Luna" as const] : [];
  const actions = items.some((i) => i.group === "Actions") ? ["Actions" as const] : [];
  return [...luna, ...rest, ...actions];
}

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
        <motion.div key="search" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }} className="pointer-events-auto fixed inset-0 z-50 bg-ink/10 backdrop-blur-[2px]" onMouseDown={() => setOpen(false)}>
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
  const [r] = useState(() => (useStudio.getState().panel ? undefined : askBarRect()));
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
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Only the keyboard scrolls the list: scrolling under a moving mouse would pick another row.
  const keyed = useRef(false);
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    const el = input.current;
    const box = root.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // Closing puts focus back where it was, unless the picked result has already moved it somewhere else.
    return () => {
      const now = document.activeElement;
      if (before?.isConnected && (!now || now === document.body || box?.contains(now))) before.focus({ preventScroll: true });
    };
  }, [before]);
  useEffect(() => {
    if (!keyed.current) return;
    keyed.current = false;
    if (cursor === 0) list.current?.scrollTo({ top: 0 });
    else list.current?.querySelector("[data-on]")?.scrollIntoView({ block: "nearest" });
  }, [cursor]);
  const items = useMemo(() => search(q, onClose), [q, onClose]);
  useEffect(() => {
    setCursor(0);
    list.current?.scrollTo({ top: 0 });
  }, [q]);
  const ordered = orderGroups(items).flatMap((g) => items.filter((i) => i.group === g));
  let flat = 0;
  return (
    <div
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          keyed.current = true;
          e.preventDefault();
          setCursor((c) => Math.min(ordered.length - 1, c + 1));
        } else if (e.key === "ArrowUp") {
          keyed.current = true;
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
          <span className="shrink-0 text-[11px] text-faint" title="Composed by rules from the twin's simulated live data, not generated by AI">from twin data</span>
        </div>
      ) : null}
      <div ref={list} className="scroll-thin max-h-[420px] overflow-y-auto p-1.5">
        {orderGroups(items).map((g) => {
          const list = items.filter((i) => i.group === g);
          if (!list.length) return null;
          return (
            <div key={g} className="pb-1">
              <div className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-muted">{g}</div>
              {list.map((it) => {
                const idx = flat++;
                return (
                  <button
                    key={it.key}
                    type="button"
                    data-on={idx === cursor || undefined}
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
      <div className="flex items-center gap-3 border-t border-line bg-panel-2 px-4 py-2 text-[11px] text-faint">
        <span className="flex items-center gap-1">
          <Kbd>↑</Kbd>
          <Kbd>↓</Kbd> move
        </span>
        <span className="flex items-center gap-1">
          <Kbd>↵</Kbd> {ordered[cursor]?.group === "Luna" ? "ask" : "open"}
        </span>
        <span className="ml-auto">Questions go to Luna · names open a page or show it in the twin</span>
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
  const panel = useStudio.getState().panel;
  // A page shows the live site, so what is found from one is read from live too.
  const s = panel ? st.live : st.sim;
  const out: Item[] = [];
  const query = q.trim();
  // Most results are things in the twin: from a page, they bring it up first, with a way back.
  const go = (fn: () => void) => () => {
    revealTwin();
    fn();
    close();
  };
  const goPage = (id: Panel, param?: string) => () => {
    useStudio.getState().open(id, param);
    close();
  };
  const sprout = (b: (typeof s.batches)[string]) => <Sprout className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />;
  // A batch is two places: its page and its place in the twin. The page leads when you are on a page, the twin when you are on the twin.
  const batchItems = (b: (typeof s.batches)[string], sub: string, sc: number): Item[] => {
    const name = `${b.id} · ${b.cropName} ${b.variety}`;
    const page: Item = { key: `${b.id}-page`, group: "Batches", title: name, sub: `Batch page · ${sub}`, icon: sprout(b), run: goPage("crops", b.id), score: sc };
    const show: Item = { key: b.id, group: "Batches", title: name, sub: `Show in the twin · ${sub}`, icon: <MapPin className="size-3.5" style={{ color: cropColor[b.cropType].leaf }} />, run: go(() => st.selectBatch(b.id, { trace: true, fly: true })), score: sc };
    return panel ? [page, show] : [show, page];
  };

  // The places the menu lists, plus the two actions it keeps at its foot.
  const today = () => {
    if (useBarrie.getState().site === "barrie") useBarrie.getState().setSite("kent");
    twin().setExec(true);
    useStudio.getState().open(null);
    close();
  };
  const toTwin = () => {
    if (twin().exec) twin().land("SITE");
    useStudio.getState().open(null);
    close();
  };
  const nextTheme = st.theme === "dark" ? "light" : "dark";
  const shown = !(useStructures.getState().hidden.house || useStructures.getState().hidden.towers);
  const views: (Item & { words: string })[] = [
    { key: "page-today", group: "Pages", title: "Today", sub: "Kent · brief and today's decisions", icon: <Sparkles className="size-3.5" />, run: today, score: 1, words: "home brief decisions morning" },
    { key: "page-twin", group: "Pages", title: "Digital twin", sub: "The live campus", icon: <MapIcon className="size-3.5" />, run: toTwin, score: 1, words: "3d map campus site live" },
    ...PAGES.map((pg): Item & { words: string } => ({ key: `page-${pg.id}`, group: "Pages", title: pg.label, sub: pg.sub, icon: <pg.icon className="size-3.5" />, run: goPage(pg.id), score: 1, words: `${pg.id} ${PAGE_WORDS[pg.id] ?? ""}` })),
    { key: "page-reports", group: "Pages", title: "Reports and plans", sub: "Shift, week, climate, pick plan", icon: <BookOpenText className="size-3.5" />, run: goPage("reports"), score: 1, words: "report export print shift week" },
    { key: "page-compare", group: "Pages", title: "Compare", sub: "Benchmark rooms, compartments, batches", icon: <Columns2 className="size-3.5" />, run: goPage("compare"), score: 1, words: "benchmark side by side" },
  ];
  const actions: (Item & { words: string })[] = [
    { key: "theme", group: "Actions", title: `Switch to ${nextTheme} mode`, sub: "Look", icon: nextTheme === "dark" ? <Moon className="size-3.5" /> : <Sun className="size-3.5" />, run: () => (twin().setTheme(nextTheme), close()), score: 1, words: "theme dark light appearance night day" },
    { key: "views", group: "Actions", title: "Views and theme", sub: "Looks and saved views", icon: <PaletteIcon className="size-3.5" />, run: () => (useViews.getState().setOpen(true), close()), score: 1, words: "look theme appearance saved view cockpit settings" },
    { key: "tour", group: "Actions", title: "Start the guided demo", sub: "Thirteen steps through the twin", icon: <Play className="size-3.5" />, run: go(() => st.setTour({ active: true, step: 0 })), score: 1, words: "tour walkthrough" },
    { key: "structures", group: "Actions", title: shown ? "Show only the plants" : "Show the glasshouse and tower racks", sub: "Structures", icon: <Sprout className="size-3.5" />, run: go(() => useStructures.getState().toggleAll()), score: 1, words: "hide show structures glass glasshouse greenhouse roof tower racks lights lamps bare crop" },
    { key: "heat", group: "Actions", title: "Show VPD heat map", sub: "Layer", icon: <Layers className="size-3.5" />, run: go(() => st.setLayer("heat", "vpd")), score: 1, words: "climate colour layer" },
  ];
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
    // On a page, a few places to go next; they rank above the twin's picks.
    if (panel) {
      const next = ["page-today", "page-twin", "page-tasks", "page-incidents", "page-crops", "page-dispatch"];
      for (const v of views) if (next.includes(v.key) && v.key !== `page-${panel}`) out.push({ ...v, score: 2 });
    }
    for (const id of ["LET-1124", "TOM-1092"]) {
      const b = s.batches[id];
      if (b) out.push(...batchItems(b, STAGES.find((x) => x.key === b.stage)!.label, 1));
    }
    for (const id of ["V2", "G2-R04", "EDGE-01", "TANK-B", "AMR-08"]) {
      const a = s.assets[id];
      out.push({ key: id, group: "Assets", title: `${a.id} · ${a.name}`, sub: a.activity, icon: <Box className="size-3.5" style={{ color: statusColor[a.status] }} />, run: go(() => st.select(id, { fly: true })), score: 1 });
    }
    out.push(...actions);
    return out;
  }
  for (const b of Object.values(s.batches)) {
    const sc = score(query, b.id, `${b.code} ${b.cropName} ${b.variety} ${b.stage} ${b.order?.customer ?? ""} ${b.order?.id ?? ""}`);
    if (sc) out.push(...batchItems(b, `${STAGES.find((x) => x.key === b.stage)!.label}${b.order ? ` · ${b.order.customer}` : ""}`, sc + 5));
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
  for (const v of [...views, ...actions]) {
    // The page's own id still counts as a name ("ipm", "sops").
    const sc = Math.max(score(query, v.title, `${v.sub} ${v.words}`), v.group === "Pages" ? score(query, v.key.slice("page-".length), "") : 0);
    if (sc) out.push({ ...v, score: sc });
  }
  // Work and alerts are found by their words; their internal ids are not something a person types.
  const now = clockNow();
  const byTitle = (title: string, text: string) => score(query, "", `${title} ${text}`) + (title.toLowerCase().startsWith(query.toLowerCase()) ? 5 : 0);
  for (const t of ops().tasks) {
    const sc = byTitle(t.title, `${t.target ?? ""} ${t.batchId ?? ""} ${t.kind} task`);
    if (sc) out.push({ key: t.id, group: "Work", title: t.title, sub: `Task · ${t.status === "done" ? "Done" : `${t.status === "doing" ? "In progress" : "To do"} · due ${whenLabel(t.dueAt, now)}`}`, icon: <ClipboardList className="size-3.5" />, run: goPage("tasks", t.id), score: t.status === "done" ? sc - 1 : sc });
  }
  for (const w of ops().workOrders) {
    if (w.status === "done") continue;
    const sc = byTitle(w.title, `${w.assetId} ${w.type} work order`);
    if (sc) out.push({ key: w.id, group: "Work", title: w.title, sub: `Work order · ${w.assetId} · due ${whenLabel(w.dueAt, now)}`, icon: <Wrench className="size-3.5" />, run: goPage("equipment", w.assetId), score: sc });
  }
  // The same list the Alerts page shows, so every result opens on its own record.
  for (const i of incidentsFor(st.live, now)) {
    const sc = byTitle(i.title, `${i.assetId} ${i.place} alert incident`);
    if (sc) out.push({ key: `alert-${i.key}`, group: "Alerts", title: i.title, sub: `${i.status === "open" ? "Open" : i.status === "recovering" ? "Recovering" : "Back in band"} · ${i.place} · ${alertWhen(i.noticedAt, now)}`, icon: <Bell className="size-3.5" />, run: goPage("incidents", i.key), score: sc });
  }
  for (const person of Object.values(PEOPLE)) {
    const sc = score(query, person.key, `${person.name} ${person.title}`);
    if (sc) out.push({ key: `person-${person.key}`, group: "People", title: person.name, sub: person.title, icon: <User className="size-3.5" />, run: goPage("people", person.key), score: sc });
  }
  for (const sop of SOPS) {
    const sc = score(query, sop.id, `${sop.title} ${sop.purpose ?? ""} ${sop.area ?? ""}`);
    if (sc) out.push({ key: sop.id, group: "Procedures", title: sop.title, sub: `${sop.area ?? "Procedure"}${sop.minutes ? ` · ${sop.minutes} min` : ""}`, icon: <ListChecks className="size-3.5" />, run: goPage("sops", sop.id), score: sc });
  }
  const seenOrders = new Set<string>();
  for (const b of Object.values(s.batches)) {
    if (!b.order || seenOrders.has(b.order.id)) continue;
    seenOrders.add(b.order.id);
    const lots = Object.values(s.batches).filter((x) => x.order?.id === b.order!.id);
    const sc = score(query, b.order.id, `${b.order.customer} ${b.order.truckId} ${lots.map((x) => `${x.id} ${x.code} ${x.cropName}`).join(" ")}`);
    if (sc) out.push({ key: `order-${b.order.id}`, group: "Orders", title: `${b.order.id} · ${b.order.customer.split(" · ")[0]}`, sub: `${lots.map((x) => x.id).join(", ")} on ${b.order.truckId}`, icon: <Truck className="size-3.5" />, run: goPage("dispatch", lots[0].id), score: sc });
  }
  const sorted = out.sort((x, y) => y.score - x.score);
  const capped: Item[] = [];
  const counts: Record<string, number> = {};
  for (const it of sorted) {
    counts[it.group] = (counts[it.group] ?? 0) + 1;
    const cap = it.group === "Assets" ? 7 : it.group === "People" ? 3 : it.group === "Batches" || it.group === "Pages" ? 6 : 4;
    if (counts[it.group] <= cap) capped.push(it);
  }
  const askItem: Item = { key: "ask", group: "Luna", title: `Ask Luna: “${query}”`, sub: "Answers from the live twin, in the side panel", icon: <LunaMark className="h-[9px] w-[11px]" />, run: go(() => ask(query)), score: 0 };
  // A question goes to Luna first; an ID or a name finds things first and Luna waits at the bottom.
  // Typing the start of a place or an action ("switch to dark mode") finds it, however many words it has.
  const named = capped.some((i) => i.title.toLowerCase().startsWith(query.toLowerCase()));
  if ((isQuestion(query) && !named) || !capped.length) return [askItem, ...capped];
  return [...capped, { ...askItem, group: "Actions" }];
}
