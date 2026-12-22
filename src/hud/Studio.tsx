import { BookOpenText, Columns2, Map as MapIcon } from "lucide-react";
import { Component, Suspense, useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/format";
import { Btn, EmptyState, Header } from "@/studio/kit";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { revealTwin, useStudio, viewName, type Panel, type Stop } from "@/studio/state";
import { useTwin } from "@/sim/store";
import { Compare } from "@/hud/studio-compare";
import { Reports } from "@/hud/studio-reports";

// The store and navigation live in src/studio/state.ts; these re-exports keep existing imports working.
export { goTo, useStudio, type Panel } from "@/studio/state";
export { Header } from "@/studio/kit";

/**
 * Reports and Compare live in their own files (studio-reports.tsx, studio-compare.tsx).
 * The menu lists them, and some looks put them in the middle of the twin's
 * top bar as Twin · Reports · Compare.
 *
 * They and the workspace pages (src/studio/pages) each fill the view beside the
 * menu: `useStudio.getState().open("crops", optionalParam)`.
 */

/* ------------------------------------------------------------------ */
/* Where you are, in the middle of the top bar                          */
/* ------------------------------------------------------------------ */

/**
 * Twin · Reports · Compare, plus the page you're on when it is another one, so the bar always marks
 * where you are. With the menu open the menu does that, and these step aside (src/index.css).
 */
export function ViewTabs() {
  const panel = useStudio((s) => s.panel);
  const param = useStudio((s) => s.param);
  const go = useStudio((s) => s.go);
  const Icon = panel && panel !== "reports" && panel !== "compare" ? PAGE_BY_ID[panel].icon : null;
  const tabs: { id: Panel | null; label: string; icon: ReactNode }[] = [
    { id: null, label: "Twin", icon: <MapIcon /> },
    { id: "reports", label: "Reports", icon: <BookOpenText /> },
    { id: "compare", label: "Compare", icon: <Columns2 /> },
    ...(Icon ? [{ id: panel, label: viewName({ panel, param }), icon: <Icon /> }] : []),
  ];
  return (
    <nav data-studio-tabs aria-label="Views" className="flex shrink-0 items-center gap-0.5 rounded-full bg-panel-3 p-0.5">
      {tabs.map((t) => {
        const on = panel === t.id;
        return (
          <button
            key={t.label}
            type="button"
            aria-current={on ? "page" : undefined}
            onClick={() => (on ? undefined : go(t.id))}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap transition-colors [&>svg]:size-3.5",
              on ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.08),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink",
            )}
          >
            {t.icon}
            {t.label}
          </button>
        );
      })}
    </nav>
  );
}

/* ------------------------------------------------------------------ */
/* The view beside the menu                                            */
/* ------------------------------------------------------------------ */

/**
 * The page on screen, filling everything beside the menu. The twin waits underneath, paused.
 * The page a link was followed from stays mounted out of sight, so the way back returns to it
 * exactly as it was left: same row open, same scroll, same half-written note.
 */
export function PageView() {
  const panel = useStudio((s) => s.panel);
  const param = useStudio((s) => s.param);
  const key = useStudio((s) => s.key);
  const from = useStudio((s) => s.trail.at(-1));
  const view = useRef<HTMLElement>(null);
  const label = viewName({ panel, param });
  const stops: Stop[] = [...(from?.panel ? [from] : []), ...(panel ? [{ panel, param, key }] : [])];

  useEffect(() => {
    document.documentElement.toggleAttribute("data-page", panel !== null);
    document.title = panel ? `${label} · LUNA` : homeTitle;
  }, [panel, label]);

  // The guided demo is told on the twin, wherever it was started from.
  useEffect(() => useTwin.subscribe((s, was) => void (s.tour.active && !was.tour.active && revealTwin())), []);

  // Focus follows a link into the page. A pick in the menu keeps it in the menu, ready for the next.
  useEffect(() => {
    const a = document.activeElement;
    if (panel && (!a || a === document.body || a.closest("[inert]"))) view.current?.focus();
  }, [panel, key]);

  return (
    <main
      ref={view}
      tabIndex={-1}
      data-page-view
      aria-label={label}
      aria-hidden={panel ? undefined : true}
      className={cn("@container absolute inset-x-0 top-14 bottom-0 z-20 bg-canvas text-ink outline-none transition-[opacity,visibility] duration-150", panel ? "visible opacity-100" : "pointer-events-none invisible opacity-0")}
    >
      {stops.map((s) => (
        <div key={s.key} className={cn("absolute inset-0 flex-col bg-panel", panel && s.key === key ? "flex" : "hidden")}>
          {s.panel === "reports" ? <Reports /> : s.panel === "compare" ? <Compare /> : <PageHost id={s.panel as PageId} param={s.param} />}
        </div>
      ))}
    </main>
  );
}

const homeTitle = typeof document === "undefined" ? "" : document.title;

/** A registry page: lazy-loaded, with a quiet skeleton while it loads and a calm message if it fails. */
function PageHost({ id, param }: { id: PageId; param?: string }) {
  const Cmp = PAGE_BY_ID[id].component;
  const label = PAGE_BY_ID[id].label;
  return (
    <PageBoundary label={label}>
      <Suspense fallback={<PageSkeleton label={label} />}>
        <Cmp param={param} />
      </Suspense>
    </PageBoundary>
  );
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={`Loading ${label}`} className="flex min-h-0 flex-1 flex-col">
      <Header icon={null} title={label} />
      <div className="flex flex-col gap-3 p-6">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-10 animate-pulse rounded-[8px] bg-panel-2" />
        ))}
      </div>
    </div>
  );
}

class PageBoundary extends Component<{ label: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[studio] page failed to load", error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <>
        <Header icon={<BookOpenText className="size-5" />} title={this.props.label} />
        <div role="alert" className="flex min-h-0 flex-1 flex-col">
          <EmptyState title="This page didn't load" body="Nothing in the twin changed." action={<Btn onClick={() => window.location.reload()}>Try again</Btn>} />
        </div>
      </>
    );
  }
}

