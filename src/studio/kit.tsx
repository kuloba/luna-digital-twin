import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, Copy, Search } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type TextareaHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { cn } from "@/lib/format";
import { ZONE_BY_ID } from "@/sim/layout";
import { twin, useTwin } from "@/sim/store";
import type { ZoneId } from "@/sim/types";
import { ATLAS_W } from "@/hud/atlas-ui";
import { Pill, StatusMark } from "@/hud/ui";
import { goTo, revealTwin, useStudio } from "@/studio/state";

/*
 * Studio kit: the building blocks every workspace page is made from.
 * Token colours only (bg-panel, text-ink, text-muted, text-ok, ...), so every page works in light and dark.
 * Numbers are font-mono tabular-nums; right-align them in tables; say the unit once, in the header or the column.
 */

/** Tone for numbers, chips and bars: neutral is the default, warn and crit only where something needs a look. */
export type Tone = "neutral" | "ok" | "warn" | "crit";

const TONE_TEXT: Record<Tone, string> = { neutral: "text-ink", ok: "text-ok", warn: "text-warn-ink", crit: "text-crit-ink" };
const TONE_NOTE: Record<Tone, string> = { neutral: "text-muted", ok: "text-muted", warn: "text-warn-ink", crit: "text-crit-ink" };
const TONE_FILL: Record<Tone, string> = { neutral: "bg-ink-2", ok: "bg-ok", warn: "bg-warn", crit: "bg-crit" };

/* ------------------------------------------------------------------ */
/* Frame                                                               */
/* ------------------------------------------------------------------ */

/** Page title row, under the app's top bar: the page's name, a grey line on what it holds, and the page's own actions. Used by Page and by Reports and Compare. The menu, the way back, inbox, theme and profile are the bar's job (src/hud/TopBar.tsx). `<Header title="Crops" meta="…" />` */
export function Header({ title, meta, right }: { icon?: ReactNode; title: string; meta?: string; right?: ReactNode }) {
  return (
    <header data-page-header className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-6">
      <h1 className="studio-serif shrink-0 truncate text-[24px] leading-tight tracking-[-0.01em]">{title}</h1>
      {meta ? <span className="min-w-0 translate-y-[3px] truncate text-[12.5px] text-muted">{meta}</span> : null}
      <div className="ml-auto flex shrink-0 items-center gap-3">{right}</div>
    </header>
  );
}

/** A full page: header, body and optional footer. `flush` lets Split and DataTable scroll themselves. `<Page icon={…} title="Crops" meta="…"><EmptyState … /></Page>` */
export function Page({
  title,
  meta,
  right,
  footer,
  flush,
  children,
}: {
  /** Unused: the menu and the top bar carry the page's icon. */
  icon?: ReactNode;
  title: string;
  meta?: string;
  right?: ReactNode;
  footer?: ReactNode;
  /** Body does not scroll as a whole; Split and DataTable scroll inside. */
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <Header title={title} meta={meta} right={right} />
      {flush ? (
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      ) : (
        <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto">
          {/* Reading width: on a wide screen the content keeps its measure instead of stretching. */}
          <div className="flex w-full max-w-[1320px] flex-1 flex-col">{children}</div>
        </div>
      )}
      {footer ? <footer className="flex h-14 shrink-0 items-center gap-3 border-t border-line bg-panel-2 px-6">{footer}</footer> : null}
    </>
  );
}

/**
 * The list on the left and a scrolling article on the right. The list has one width on every page, the twin's
 * layers panel's, and floats as that panel does in looks where the twin's left panel floats ([data-split] in
 * src/looks.css). It belongs right under the page's header, so it never moves from page to page: anything that
 * sums up the page goes at the head of the article. Use it in a `flush` Page. `<Split side={<SearchField … />}>…</Split>`
 */
export function Split({ side, children }: { side: ReactNode; children: ReactNode }) {
  return (
    <div data-split className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)]" style={{ gridTemplateColumns: `${ATLAS_W}px minmax(0,1fr)` }}>
      <aside data-split-list className="flex min-h-0 flex-col border-r border-line bg-panel-2 [--row-x:8px]">{side}</aside>
      <div data-split-detail className="scroll-thin flex min-h-0 min-w-0 flex-col overflow-y-auto">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Controls                                                            */
/* ------------------------------------------------------------------ */

/** Segmented control for one choice of several: `<Tabs value={kind} onChange={setKind} options={[{id:"all",label:"All"},{id:"open",label:"Open",count:3}]} />` */
export function Tabs<T extends string>({ value, onChange, options, label, fill }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; count?: number }[]; label?: string; /** Spread over the full width, as in the twin's left panel. */ fill?: boolean }) {
  return (
    <div role="tablist" aria-label={label} className="flex shrink-0 items-center gap-0.5 rounded-[var(--radius-control)] bg-panel-3 p-0.5">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.id)}
            className={cn("flex h-8 items-center gap-1.5 rounded-[calc(var(--radius-control)-2px)] text-[12.5px] font-medium transition-colors", fill ? "flex-1 justify-center px-1.5" : "px-3", on ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.1),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink")}
          >
            {o.label}
            {o.count != null ? <span className="font-mono text-[11px] tabular-nums text-faint">{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Search box for a rail or table: `<SearchField value={q} onChange={setQ} placeholder="Find a batch" />` */
export function SearchField({ value, onChange, placeholder = "Search", label }: { value: string; onChange: (v: string) => void; placeholder?: string; label?: string }) {
  return (
    <label className="flex h-9 items-center gap-2 rounded-[var(--radius-control)] bg-panel px-3 ring-1 ring-line-2 ring-inset focus-within:ring-select-line">
      <Search className="size-4 shrink-0 text-faint" />
      <input
        aria-label={label ?? placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-faint"
      />
    </label>
  );
}

/** Native select in the house style, 36 px high like SearchField and Btn; our chevron replaces the browser arrow. `className` sizes the wrapper: `<Select label="Stage" value={s} onChange={setS} options={[{value:"all",label:"All stages"}]} />` */
export function Select({ value, onChange, options, label, className }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string; className?: string }) {
  return (
    <span className={cn("relative inline-flex min-w-0 max-w-[240px]", className)}>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full min-w-0 appearance-none rounded-[var(--radius-control)] bg-panel py-0 pr-9 pl-3 text-[13px] text-ink ring-1 ring-line-2 ring-inset outline-none focus-visible:ring-select-line"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted" />
    </span>
  );
}

const FIELD = "w-full min-w-0 rounded-[var(--radius-control)] bg-panel px-3 text-[13px] text-ink ring-1 ring-line-2 ring-inset outline-none placeholder:text-faint focus-visible:ring-select-line";

/** One-line input, 36 px like Select and Btn: `<Input aria-label="Title" value={t} onChange={(e) => setT(e.target.value)} />` */
export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cn(FIELD, "h-9", className)} />;
}

/** Several lines: `<Textarea aria-label="Note" rows={3} … />` */
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cn(FIELD, "rounded-[min(var(--radius-control),12px)] py-2 leading-[1.5]", className)} />;
}

/** On/off switch with a text label for screen readers: `<Toggle label="Alert me by text" checked={on} onChange={setOn} />` */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)} className="flex h-8 w-12 shrink-0 items-center justify-center rounded-full">
      <span className={cn("relative h-6 w-10 shrink-0 rounded-full transition-colors", checked ? "bg-solid" : "bg-panel-4 ring-1 ring-line-2 ring-inset")}>
        <span className={cn("absolute top-0.5 size-5 rounded-full bg-panel shadow-sm transition-[left]", checked ? "left-[18px]" : "left-0.5")} />
      </span>
    </button>
  );
}

/** Labelled control: `<Field label="Low tank alert" hint="Percent of full"><Select … /></Field>` */
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-ink-2">{label}</span>
      {children}
      {hint ? <span className="text-[11.5px] text-muted">{hint}</span> : null}
    </label>
  );
}

/** Button: `kind` primary (one per view), quiet (default) or ghost (text only). `<Btn kind="primary" icon={<Truck />} onClick={…}>Book the truck</Btn>` */
export function Btn({ kind = "quiet", icon, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "quiet" | "ghost"; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] px-3.5 text-[13px] font-medium whitespace-nowrap transition-[filter,background-color,color] outline-none focus-visible:ring-2 focus-visible:ring-select-line disabled:pointer-events-none disabled:opacity-40 [&>svg]:size-4",
        kind === "primary" && "bg-solid text-on-solid hover:brightness-110",
        kind === "quiet" && "text-ink-2 ring-1 ring-line-2 ring-inset hover:bg-panel-3",
        kind === "ghost" && "text-select-ink hover:bg-panel-3",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

/** Copies text and says "Copied" on the button for a moment: `<CopyBtn text="LET-1124" label="Copy batch code" />` */
export function CopyBtn({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 1600);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <Btn
      kind="quiet"
      className={className}
      icon={state === "done" ? <Check /> : <Copy />}
      aria-live="polite"
      onClick={async () => setState((await copyText(text)) ? "done" : "failed")}
    >
      {state === "done" ? "Copied" : state === "failed" ? "Copy failed" : label}
    </Btn>
  );
}

/** Copies text to the clipboard; resolves true when it worked: `const ok = await copyText("G2-R04")` */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Downloads rows as CSV; the first row is the header: `downloadCsv("orders", [["Customer","Cases"],["Greenleaf",40]])` */
export function downloadCsv(name: string, rows: (string | number | boolean | null | undefined)[][]) {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = rows.map((r) => r.map(esc).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF" + body + "\r\n"], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name.endsWith(".csv") ? name : `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* Text and facts                                                      */
/* ------------------------------------------------------------------ */

/** The name of the thing in front of you (a row, a robot, a person, a report): the same voice as the name at the head of the twin's info panel. One per pane. `<ObjectTitle>Robot 08</ObjectTitle>` */
export function ObjectTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("studio-serif text-[24px] leading-tight tracking-[-0.01em] text-ink", className)}>{children}</h2>;
}

/** Section heading inside a page or pane, as in the twin's info panel, with an optional control on the right: `<SectionTitle right={<Btn kind="ghost">Export</Btn>}>Tanks</SectionTitle>` */
export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex min-h-6 items-center justify-between gap-3 pb-3">
      <h3 className="text-[15px] leading-[1.3] font-semibold tracking-[-0.01em] text-ink">{children}</h3>
      {right}
    </div>
  );
}

/** The one card surface: the look's own corners and a hairline. `<Card className="p-4">…</Card>` */
export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cn("overflow-hidden rounded-[min(var(--radius-panel),16px)] bg-panel ring-1 ring-line", className)} />;
}

/** Text link inside a page. For things use Entity, BatchLink or PersonLink. `<LinkBtn onClick={…}>Open the harvest plan</LinkBtn>` */
export function LinkBtn({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...rest} className={cn("rounded-[4px] text-left text-select-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line", className)} />;
}

/** A batch code, opening the batch's own page: `<BatchLink id={batch.id} />` (also takes its code). */
export function BatchLink({ id, className }: { id: string; className?: string }) {
  const b = useTwin((s) => s.live.batches[id] ?? Object.values(s.live.batches).find((x) => x.code === id));
  if (!b) return <span className={cn("font-mono text-[13px]", className)}>{id}</span>;
  return (
    <LinkBtn title={`Open ${b.code}`} className={cn("font-mono text-[13px]", className)} onClick={(e) => (e.stopPropagation(), useStudio.getState().open("crops", b.id))}>
      {b.code}
    </LinkBtn>
  );
}

/** A person's name, opening their page: `<PersonLink who="luis">Luis Ortega</PersonLink>` */
export function PersonLink({ who, children, className }: { who: string; children: ReactNode; className?: string }) {
  return (
    <LinkBtn className={cn("text-inherit hover:text-select-ink", className)} onClick={(e) => (e.stopPropagation(), useStudio.getState().open("people", who))}>
      {children}
    </LinkBtn>
  );
}

/** Label and value pairs in two columns: `<Facts items={[["Variety", "Gourmet"], ["Sown", "3 Nov"]]} />` */
export function Facts({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[max-content_minmax(0,1fr)] gap-x-6 gap-y-2.5 text-[13px]">
      {items.map(([l, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{l}</dt>
          <dd className="min-w-0 text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Nothing to show, with one next step. `compact` is a quiet line for a list or a card; without it, it fills a pane. `<EmptyState title="No orders today" body="Orders appear here when booked." action={<Btn>…</Btn>} />` */
export function EmptyState({ title, body, action, compact }: { title: string; body?: string; action?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn("mx-auto flex max-w-[420px] flex-col items-center gap-1.5 px-6 text-center", compact ? "py-6" : "py-16")}>
      <p className={compact ? "text-[13px] text-muted" : "text-[16px] font-semibold tracking-[-0.01em] text-ink"}>{title}</p>
      {body ? <p className="text-[13px] leading-[1.6] text-muted">{body}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Status pill, the twin's own: a shape as well as a colour. `<Chip tone="warn">Low</Chip>`. Use sparingly; a number with a colour is often enough. */
export function Chip({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <Pill tone={tone} dot={tone !== "neutral"} className="h-[22px] text-[11.5px]">{children}</Pill>;
}

/** Asset, zone or batch id that opens it in the twin: `<Entity id="TANK-B" />` or `<Entity id="LET-1124" label="Lettuce batch" />` (batches also take their code). */
export function Entity({ id, label }: { id: string; label?: string }) {
  // A code is set in mono so its digits read apart; a name ("Compartment G1") is plain text.
  const face = (label ?? id).includes(" ") ? "" : "font-mono";
  const known = useTwin((s) => !!(s.live.assets[id] || s.live.batches[id] || Object.values(s.live.batches).some((b) => b.code === id) || id in ZONE_BY_ID));
  if (!known) return <span className={cn(face, "text-[13px] text-ink")}>{label ?? id}</span>;
  return (
    <button type="button" title="Show in the twin" onClick={(e) => { e.stopPropagation(); openEntity(id); }} className={cn(face, "rounded-[4px] text-left text-[13px] text-select-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-select-line")}>
      {label ?? id}
    </button>
  );
}

/** Goes to a batch, zone or asset in the twin with a way back to this page. Used by Entity; call it directly for custom buttons. */
export function openEntity(id: string) {
  const sim = twin().live;
  const batch = sim.batches[id] ?? Object.values(sim.batches).find((b) => b.code === id);
  if (batch) {
    revealTwin();
    twin().selectBatch(batch.id, { trace: true, fly: true });
    return;
  }
  if (id in ZONE_BY_ID) return goTo({ zone: id as ZoneId });
  goTo({ asset: id });
}

/* ------------------------------------------------------------------ */
/* Lists and tables                                                    */
/* ------------------------------------------------------------------ */

/** Group heading for a list, with the group's figure on the right: `<GroupHead label="Tanks" figure="3 of 4 low" />` */
export function GroupHead({ label, figure }: { label: ReactNode; figure?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-[var(--row-x,12px)] pt-4 pb-1.5 text-[12px]">
      <span className="font-medium text-ink">{label}</span>
      {figure != null ? <span className="whitespace-nowrap text-muted tabular">{figure}</span> : null}
    </div>
  );
}

/** The face of any row you can pick, hand-built ones included: corners, hover, selected and focus, as in the twin's lists. */
export const rowCls = ({ selected, clickable = true }: { selected?: boolean; clickable?: boolean } = {}) =>
  cn("rounded-[min(var(--radius-control),10px)] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-select-line focus-visible:ring-inset", selected ? "bg-select-soft" : clickable && "hover:bg-panel-3");

/** One row: a name and one number, with an optional neutral bar and a second line only when something is wrong. `<ListRow title="Tank B" value="32 %" meter={0.32} tone="warn" note="Order before Thursday" onClick={…} />` */
export function ListRow({
  title,
  value,
  meter,
  note,
  tone = "neutral",
  selected,
  onClick,
  leading,
  sub,
  valueMin = 88,
}: {
  /** A quiet second line that is always there (who, where). `note` is for something wrong. */
  sub?: ReactNode;
  title: ReactNode;
  value?: ReactNode;
  /** 0 to 1, drawn as a neutral bar (tone colours it). */
  meter?: number;
  /** Second line, shown in warn or crit tone; only when something needs doing. */
  note?: ReactNode;
  tone?: Tone;
  selected?: boolean;
  onClick?: () => void;
  leading?: ReactNode;
  /** Width in px reserved for the number, right-aligned, so bars in a group share one left edge. On by default (88); false turns it off. */
  valueMin?: number | false;
}) {
  const body = (
    <>
      {leading ? <span className="flex size-7 shrink-0 items-center justify-center text-muted [&>svg]:size-4">{leading}</span> : null}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-[13.5px] text-ink">{title}</span>
          {meter != null ? <Bar value={meter} tone={tone} /> : null}
          {value != null ? (
            <span className={cn("shrink-0 text-right text-[13px] tabular", TONE_TEXT[tone])} style={valueMin ? { minWidth: valueMin } : undefined}>
              {value}
            </span>
          ) : null}
        </span>
        {sub ? <span className="mt-0.5 block truncate text-[12px] text-muted">{sub}</span> : null}
        {note ? (
          <span className={cn("mt-0.5 flex items-center gap-1.5 text-[11.5px]", TONE_NOTE[tone])}>
            {tone === "warn" || tone === "crit" ? <StatusMark mark={tone} size={7} /> : null}
            <span className="truncate">{note}</span>
          </span>
        ) : null}
      </span>
    </>
  );
  const cls = cn(
    rowCls({ selected, clickable: !!onClick }), "flex min-h-10 w-full items-center gap-3 px-[var(--row-x,12px)] py-2 text-left",
  );
  return onClick ? (
    <button type="button" onClick={onClick} aria-current={selected || undefined} className={cls}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Thin progress bar, 0 to 1: `<Bar value={0.6} />`. Neutral unless a tone is given. */
export function Bar({ value, tone = "neutral", className }: { value: number; tone?: Tone; className?: string }) {
  const v = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return (
    <span role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={v} className={cn("relative block h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-panel-3", className)}>
      <span className={cn("absolute inset-y-0 left-0 rounded-full", TONE_FILL[tone])} style={{ width: `${v * 100}%` }} />
    </span>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  align?: "left" | "right";
  width?: number | string;
  /** Makes the column sortable by click; return a number or string for the row. */
  sort?: (row: T) => number | string;
  render: (row: T) => ReactNode;
}

/**
 * Table with a sticky header, click-to-sort columns (aria-sort), and rows that are focusable: Enter runs onRow.
 * `<DataTable columns={[{key:"id",header:"Batch",render:(r)=>r.code,sort:(r)=>r.code}]} rows={batches} rowKey={(r)=>r.id} onRow={open} />`
 * Put it in a flex column; it scrolls itself. Use Page with flush.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRow,
  selectedKey,
  empty,
  groupBy,
  flush = false,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRow?: (row: T) => void;
  selectedKey?: string;
  empty?: ReactNode;
  /** Returns a group name; a heading row is drawn where it changes. */
  groupBy?: (row: T) => string;
  /** Sits flush on the page, not in a card: the first and last cells use the page's 24 px padding so text lines up with headings. Default false keeps 12 px cell padding, which suits a table inside a card. */
  flush?: boolean;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    const col = columns.find((c) => c.key === sort?.key);
    if (!col?.sort || !sort) return rows;
    const f = col.sort;
    const d = sort.dir;
    return [...rows].sort((a, b) => {
      const x = f(a), y = f(b);
      return (x < y ? -1 : x > y ? 1 : 0) * d;
    });
  }, [rows, columns, sort]);
  const toggle = (key: string) => setSort((s) => (s?.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const onKey = (row: T) => (e: ReactKeyboardEvent<HTMLTableRowElement>) => {
    // Enter on a link inside the row follows that link.
    if (e.key === "Enter" && onRow && e.target === e.currentTarget) {
      e.preventDefault();
      onRow(row);
    }
  };
  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-[13px]">
        <thead>
          <tr>
            {columns.map((c, i) => {
              const active = sort?.key === c.key;
              const Arrow = !active ? ArrowUpDown : sort!.dir === 1 ? ArrowUp : ArrowDown;
              return (
                <th
                  key={c.key}
                  scope="col"
                  style={{ width: c.width }}
                  aria-sort={c.sort ? (active ? (sort!.dir === 1 ? "ascending" : "descending") : "none") : undefined}
                  className={cn("group sticky top-0 z-10 border-b border-line bg-panel py-2 text-[11.5px] font-medium whitespace-nowrap text-muted", edgePad(i, columns.length, flush), c.align === "right" ? "text-right" : "text-left")}
                >
                  {c.sort ? (
                    <button type="button" onClick={() => toggle(c.key)} className={cn("inline-flex items-center gap-1 outline-none hover:text-ink focus-visible:text-ink", active && "text-ink")}>
                      {c.header}
                      <Arrow className={cn("size-3", active ? "text-select-ink" : "text-faint opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100")} aria-hidden="true" />
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {!sorted.length ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-12 text-center text-[13px] text-muted">
                {empty ?? "Nothing to show."}
              </td>
            </tr>
          ) : null}
          {sorted.map((row, i) => {
            const k = rowKey(row);
            const g = groupBy?.(row);
            const showGroup = g !== undefined && (i === 0 || groupBy?.(sorted[i - 1]) !== g);
            const on = selectedKey != null && k === selectedKey;
            return (
              <FragmentRow key={k} group={showGroup ? g : undefined} span={columns.length} flush={flush}>
                <tr
                  tabIndex={onRow ? 0 : undefined}
                  onClick={onRow ? () => onRow(row) : undefined}
                  onKeyDown={onRow ? onKey(row) : undefined}
                  aria-current={on || undefined}
                  className={cn("transition-colors", onRow && "cursor-pointer outline-none hover:bg-panel-3 focus-visible:bg-panel-3 focus-visible:ring-2 focus-visible:ring-select-line focus-visible:ring-inset", on && "bg-select-soft")}
                >
                  {columns.map((c, ci) => (
                    <td key={c.key} className={cn("h-10 border-b border-line py-0 align-middle text-ink", edgePad(ci, columns.length, flush), c.align === "right" && "text-right font-mono tabular-nums")}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              </FragmentRow>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Cell padding: 12 px between cells; the outer cells take the page's 24 px when the table is flush. */
function edgePad(i: number, count: number, flush: boolean) {
  const left = flush && i === 0 ? "pl-6" : "pl-3";
  const right = flush && i === count - 1 ? "pr-6" : "pr-3";
  return cn(left, right);
}

/** Internal: draws a group heading row before a data row when the group changes. */
function FragmentRow({ group, span, flush, children }: { group?: string; span: number; flush: boolean; children: ReactNode }) {
  return (
    <>
      {group !== undefined ? (
        <tr>
          <td colSpan={span} className={cn("pt-4 pb-1.5 text-[12px] font-medium text-ink", flush ? "pl-6" : "pl-3")}>
            {group}
          </td>
        </tr>
      ) : null}
      {children}
    </>
  );
}

/** Four-to-six cell figure strip, as on the Reports page: `<StatStrip items={[{label:"Yield today",value:"812",unit:"kg",tone:"ok"}]} />` */
export function StatStrip({ items }: { items: { label: string; value: ReactNode; unit?: string; tone?: Tone; hint?: string }[] }) {
  return (
    <div className="grid gap-px overflow-hidden rounded-[min(var(--radius-panel),16px)] bg-line ring-1 ring-line" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
      {items.map((s) => (
        <div key={s.label} className="min-w-0 bg-panel px-4 py-3">
          <div className="truncate text-[11.5px] text-muted">{s.label}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className={cn("text-[21px] leading-[1.15] font-light tracking-[-0.03em] tabular", TONE_TEXT[s.tone ?? "neutral"])}>{s.value}</span>
            {s.unit ? <span className="text-[11.5px] text-muted">{s.unit}</span> : null}
          </div>
          {s.hint ? <div className="mt-0.5 truncate text-[11px] text-faint">{s.hint}</div> : null}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */

/** Width of an element, kept current with ResizeObserver. */
function useWidth(ref: RefObject<HTMLDivElement | null>) {
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

const SERIES_TEXT = ["text-ink", "text-select-ink", "text-ok", "text-warn-ink", "text-crit"];

/** A round step (1, 2, 2.5, 5 or 10 times a power of ten) that gives about four ticks across span. */
function niceStep(span: number, ticks = 4) {
  const raw = span / (ticks - 1);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const f = raw / mag;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * mag;
}

/** Decimal places a step needs, so every tick label is distinct and has the same count (0.25 needs two). */
function decimalsFor(step: number) {
  for (let d = 0; d <= 6; d++) if (Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) < 1e-9) return d;
  return 6;
}

export interface Series {
  id: string;
  label: string;
  values: (number | null)[];
  /** Dashed line, e.g. a plan or forecast. */
  dashed?: boolean;
  /** Grey and thin: context, not the story. */
  muted?: boolean;
}

/**
 * Responsive line chart: hover crosshair and tooltip, direct labels for one or two series, a legend for more.
 * `<LineChart labels={days} series={[{id:"a",label:"Yield",values:[…]},{id:"p",label:"Plan",values:[…],dashed:true,muted:true}]} unit="kg" band={[60,80]} nowIndex={3} />`
 * The axis never goes below zero when every value is zero or more. `min` and `max` fix the ends (e.g. `min={0} max={100}` for a percent).
 */
export function LineChart({ series, labels, band, height = 180, unit = "", nowIndex, min, max }: { series: Series[]; labels: string[]; band?: [number, number]; height?: number; unit?: string; nowIndex?: number; min?: number; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  const padL = 44, padR = 14, padT = 14, padB = 26;
  const all = [...series.flatMap((s) => s.values).filter((v): v is number => v != null), ...(band ?? [])];
  const dataLo = all.length ? Math.min(...all) : 0;
  const dataHi = all.length ? Math.max(...all) : 1;
  const span = dataHi - dataLo || 1;
  let a = dataLo - span * 0.08;
  let b = dataHi + span * 0.08;
  if (dataLo >= 0) a = Math.max(0, a);
  if (min != null) a = min;
  if (max != null) b = max;
  if (b <= a) b = a + 1;
  const tick = niceStep(b - a);
  const lo = min ?? Math.floor(a / tick) * tick;
  const hi = max ?? Math.ceil(b / tick) * tick;
  const iw = Math.max(0, W - padL - padR);
  const ih = Math.max(0, height - padT - padB);
  const x = (i: number) => padL + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * ih;
  const digits = decimalsFor(tick);
  const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const grid: number[] = [];
  for (let k = Math.ceil(lo / tick - 1e-9); k * tick <= hi + 1e-9; k++) grid.push(Number((k * tick).toFixed(digits)));
  const coloured = series.filter((s) => !s.muted);
  const colour = (s: Series) => (s.muted ? "text-faint" : SERIES_TEXT[coloured.indexOf(s) % SERIES_TEXT.length]);
  const path = (vals: (number | null)[]) =>
    vals.reduce<string>((d, v, i) => (v == null ? d : `${d}${d && vals[i - 1] != null ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`), "");
  const step = Math.max(1, Math.ceil(n / 7));
  const onMove = (e: ReactPointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = n <= 1 ? 0 : Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hx = hover != null ? x(hover) : 0;
  return (
    <div>
      {series.length > 2 ? (
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
          {series.map((s) => (
            <span key={s.id} className="flex items-center gap-1.5">
              <span className={cn("h-0.5 w-4 rounded-full bg-current", colour(s))} />
              {s.label}
            </span>
          ))}
        </div>
      ) : null}
      <div ref={ref} className="relative w-full" style={{ height }}>
        {W > 0 ? (
          <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${series.map((s) => s.label).join(" and ")}, ${n} points`}>
            {band ? <rect x={padL} width={iw} y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} className="fill-select-soft" /> : null}
            {grid.map((g) => (
              <g key={g}>
                <line x1={padL} x2={padL + iw} y1={y(g)} y2={y(g)} className="stroke-line" />
                <text x={padL - 8} y={y(g) + 4} textAnchor="end" className="fill-faint font-mono text-[11px] tabular-nums">
                  {fmt(g)}
                </text>
              </g>
            ))}
            {labels.map((l, i) =>
              i % step === 0 ? (
                <text key={i} x={x(i)} y={height - 7} textAnchor="middle" className="fill-muted text-[11px]">
                  {l}
                </text>
              ) : null,
            )}
            {nowIndex != null && nowIndex >= 0 && nowIndex < n ? (
              <g>
                <line x1={x(nowIndex)} x2={x(nowIndex)} y1={padT} y2={padT + ih} className="stroke-muted" strokeDasharray="3 3" />
                <text x={x(nowIndex)} y={padT - 3} textAnchor="middle" className="fill-muted text-[11px]">
                  Now
                </text>
              </g>
            ) : null}
            {series.map((s) => (
              <path
                key={s.id}
                d={path(s.values)}
                fill="none"
                stroke="currentColor"
                strokeWidth={s.muted ? 1.5 : 2}
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={s.dashed ? "5 4" : undefined}
                className={colour(s)}
              />
            ))}
            {series.length <= 2
              ? series.map((s) => {
                  const last = s.values.reduce<number>((acc, v, i) => (v == null ? acc : i), -1);
                  if (last < 0) return null;
                  return (
                    <text key={s.id} x={x(last)} y={y(s.values[last]!) - 9} textAnchor="end" fill="currentColor" className={cn(colour(s), "text-[12px] font-medium")}>
                      {s.label}
                    </text>
                  );
                })
              : null}
            {hover != null ? (
              <g>
                <line x1={hx} x2={hx} y1={padT} y2={padT + ih} className="stroke-muted" />
                {series.map((s) => {
                  const v = s.values[hover];
                  return v == null ? null : <circle key={s.id} cx={hx} cy={y(v)} r={3.5} strokeWidth={2} stroke="currentColor" className={cn(colour(s), "fill-panel")} />;
                })}
              </g>
            ) : null}
            <rect x={padL} y={0} width={iw} height={height} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
          </svg>
        ) : null}
        {hover != null && W > 0 ? (
          <div className="panel pointer-events-none absolute top-0 z-10 min-w-[160px] px-3 py-2 text-[12px]" style={{ left: Math.min(Math.max(0, hx + 12), Math.max(0, W - 170)) }}>
            <div className="mb-1 font-medium text-ink">{labels[hover]}</div>
            {series.map((s) => {
              const v = s.values[hover];
              return (
                <div key={s.id} className="flex items-center gap-2">
                  <span className={cn("size-2 rounded-full bg-current", colour(s))} />
                  <span className="flex-1 text-muted">{s.label}</span>
                  <span className="font-mono tabular-nums text-ink">{v == null ? "—" : `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`}</span>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  /** A tick across the bar: the plan, last week, the target. Shown in the tooltip as "Plan". */
  compare?: number;
  muted?: boolean;
}

/** Bar fill for the strong bar: neutral is ink, the others are the tone colour. The other bars are a soft grey. */
const BAR_STRONG: Record<Tone, string> = { neutral: "fill-ink-2", ok: "fill-ok", warn: "fill-warn", crit: "fill-crit" };

/**
 * Responsive bar chart: values above the bars (when there are ten or fewer), a plan tick across each bar, and a tooltip with value and plan on hover or focus.
 * The last bar is drawn strong, the others soft; `highlight` picks another bar by index (null draws them all soft); `tone` colours the strong bar.
 * `<BarChart bars={[{label:"Mon",value:812,compare:900},{label:"Tue",value:640}]} unit="kg" highlight={1} tone="warn" />`
 */
export function BarChart({ bars, unit = "", height = 180, tone = "neutral", highlight }: { bars: BarDatum[]; unit?: string; height?: number; tone?: Tone; highlight?: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const W = useWidth(ref);
  const [hover, setHover] = useState<number | null>(null);
  const n = bars.length;
  const strong = highlight === undefined ? n - 1 : highlight;
  const padT = 24, padB = 26;
  const ih = Math.max(0, height - padT - padB);
  const scaleMax = Math.max(1, ...bars.flatMap((b) => [b.value, b.compare ?? 0])) * 1.12;
  const slot = n ? W / n : 0;
  const bw = Math.min(40, slot * 0.56);
  const y = (v: number) => padT + ih - (Math.max(0, v) / scaleMax) * ih;
  const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const unitStr = unit ? ` ${unit}` : "";
  const maxChars = Math.max(3, Math.floor(slot / 6.5));
  const short = (s: string) => (s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s);
  const showValues = n <= 10;
  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {W > 0 ? (
        <svg width={W} height={height} viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`${n} bars`}>
          <line x1={0} x2={W} y1={padT + ih} y2={padT + ih} className="stroke-line" />
          {bars.map((b, i) => {
            const cx = slot * (i + 0.5);
            const topY = y(b.value);
            const planY = b.compare != null ? y(b.compare) : null;
            // The value sits clear above the higher of the bar top and the plan tick.
            const labelY = Math.min(topY, planY ?? topY) - 10;
            const fill = b.muted ? "fill-line-2" : i === strong ? BAR_STRONG[tone] : "fill-faint";
            return (
              <g key={`${b.label}-${i}`} className={cn(hover != null && hover !== i && "opacity-70")}>
                <rect x={cx - bw / 2} y={topY} width={bw} height={Math.max(0, padT + ih - topY)} rx={3} className={fill} />
                {planY != null ? <line x1={cx - bw / 2 - 4} x2={cx + bw / 2 + 4} y1={planY} y2={planY} strokeWidth={2} className="stroke-ink" /> : null}
                {showValues ? (
                  <text x={cx} y={labelY} textAnchor="middle" className="fill-ink-2 font-mono text-[11px] tabular-nums">
                    {fmt(b.value)}
                  </text>
                ) : null}
                <text x={cx} y={height - 7} textAnchor="middle" className="fill-muted text-[11px]">
                  {short(b.label)}
                </text>
              </g>
            );
          })}
          {bars.map((b, i) => (
            <rect
              key={`hit-${i}`}
              x={slot * i}
              y={0}
              width={slot}
              height={height}
              fill="transparent"
              tabIndex={0}
              role="img"
              aria-label={`${b.label}: ${fmt(b.value)}${unitStr}${b.compare != null ? `, plan ${fmt(b.compare)}${unitStr}` : ""}`}
              className="outline-none focus-visible:fill-select-soft"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            />
          ))}
        </svg>
      ) : null}
      {hover != null && W > 0 ? (
        <div className="panel pointer-events-none absolute top-0 z-10 min-w-[150px] px-3 py-2 text-[12px]" style={{ left: Math.min(Math.max(0, slot * (hover + 0.5) - 75), Math.max(0, W - 160)) }}>
          <div className="font-medium text-ink">{bars[hover].label}</div>
          <div className="mt-1 flex items-baseline justify-between gap-4">
            <span className="text-muted">Value</span>
            <span className="font-mono tabular-nums text-ink">{`${fmt(bars[hover].value)}${unitStr}`}</span>
          </div>
          {bars[hover].compare != null ? (
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-muted">Plan</span>
              <span className="font-mono tabular-nums text-ink-2">{`${fmt(bars[hover].compare!)}${unitStr}`}</span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
