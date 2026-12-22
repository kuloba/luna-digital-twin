import { AnimatePresence, motion } from "motion/react";
import { BookOpenText, Columns2, Map as MapIcon } from "lucide-react";
import { Component, Suspense, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/format";
import { Btn, EmptyState, Header } from "@/studio/kit";
import { PAGE_BY_ID, type PageId } from "@/studio/registry";
import { useStudio, type Panel } from "@/studio/state";
import { Compare } from "@/hud/studio-compare";
import { Reports } from "@/hud/studio-reports";

// The store and navigation live in src/studio/state.ts; these re-exports keep existing imports working.
export { goTo, useStudio, type Panel } from "@/studio/state";
export { Header } from "@/studio/kit";

/**
 * Reports and Compare live in their own files (studio-reports.tsx, studio-compare.tsx).
 * Both open over any look (the nav panel lists them); Studio puts them in the
 * middle of its top bar as Twin · Reports · Compare.
 *
 * Workspace pages (src/studio/pages) open in this same modal, by id from the
 * registry: `useStudio.getState().open("crops", optionalParam)`.
 */

/* ------------------------------------------------------------------ */
/* Top bar tabs (Studio)                                               */
/* ------------------------------------------------------------------ */

export function StudioTabs() {
  const panel = useStudio((s) => s.panel);
  const open = useStudio((s) => s.open);
  const tabs: { id: Panel | null; label: string; icon: ReactNode }[] = [
    { id: null, label: "Twin", icon: <MapIcon className="size-3.5" /> },
    { id: "reports", label: "Reports", icon: <BookOpenText className="size-3.5" /> },
    { id: "compare", label: "Compare", icon: <Columns2 className="size-3.5" /> },
  ];
  return (
    <div data-studio-tabs role="tablist" aria-label="Twin, reports and compare" className="flex items-center gap-0.5 rounded-full bg-panel-3 p-0.5">
      {tabs.map((t) => (
        <button
          key={t.label}
          type="button"
          role="tab"
          aria-selected={panel === t.id}
          onClick={() => open(t.id)}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium transition-colors",
            panel === t.id ? "bg-panel text-ink shadow-[0_1px_2px_rgb(15_18_16/0.08),0_0_0_1px_rgb(17_20_18/0.06)]" : "text-muted hover:text-ink",
          )}
        >
          {t.icon}
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal shell                                                         */
/* ------------------------------------------------------------------ */

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** Visible focusable elements inside a root, in tab order. */
function focusables(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
}

export function StudioModals() {
  const panel = useStudio((s) => s.panel);
  const param = useStudio((s) => s.param);
  const isOpen = panel != null;
  const dialog = useRef<HTMLElement>(null);
  const close = () => useStudio.getState().open(null);
  useEffect(() => {
    if (!panel) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [panel]);
  // Focus moves into the dialog on open and back to what had it on close.
  useEffect(() => {
    if (!isOpen) return;
    const before = document.activeElement as HTMLElement | null;
    const raf = requestAnimationFrame(() => {
      const el = dialog.current;
      // First control in the body, not the header's close button.
      if (el) (focusables(el).find((x) => !x.closest("header")) ?? el).focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      if (before && document.contains(before)) before.focus();
      // The control that opened this may be gone (a menu row): fall back to the navigation button.
      else document.querySelector<HTMLElement>("[data-nav-toggle]")?.focus();
    };
  }, [isOpen]);
  // Tab stays inside the dialog.
  const trapTab = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "Tab") return;
    const els = focusables(e.currentTarget);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !e.currentTarget.contains(a))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (a === last || !e.currentTarget.contains(a))) {
      e.preventDefault();
      first.focus();
    }
  };
  const label = panel == null ? "" : panel === "reports" ? "Reports and plans" : panel === "compare" ? "Compare" : PAGE_BY_ID[panel].label;
  return createPortal(
    <AnimatePresence>
      {panel ? (
        <motion.div key="studio" className="fixed inset-0 z-[60] flex items-center justify-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
          <div className="absolute inset-0 bg-[#0f1a28]/20 backdrop-blur-[2px]" onClick={close} />
          <motion.section
            ref={dialog}
            tabIndex={-1}
            onKeyDown={trapTab}
            data-studio-modal
            role="dialog"
            aria-modal="true"
            aria-label={label}
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.99 }}
            transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
            className="relative flex h-[min(780px,92vh)] w-[min(1180px,96vw)] flex-col overflow-hidden rounded-[var(--radius-panel,16px)] bg-panel text-ink shadow-[0_30px_80px_-20px_rgb(15_18_16/0.35),0_0_0_1px_rgb(17_20_18/0.08)] outline-none"
          >
            {panel === "reports" ? <Reports onClose={close} /> : panel === "compare" ? <Compare onClose={close} /> : <PageHost key={panel} id={panel} param={param} label={label} onClose={close} />}
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

/** A registry page: lazy-loaded, with a quiet skeleton while it loads and a calm message if it fails. */
function PageHost({ id, param, label, onClose }: { id: PageId; param?: string; label: string; onClose: () => void }) {
  const Cmp = PAGE_BY_ID[id].component;
  return (
    <PageBoundary label={label} onClose={onClose}>
      <Suspense fallback={<PageSkeleton label={label} />}>
        <Cmp param={param} onClose={onClose} />
      </Suspense>
    </PageBoundary>
  );
}

function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={`Loading ${label}`} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-[68px] shrink-0 items-center border-b border-line px-6">
        <span className="h-5 w-48 animate-pulse rounded bg-panel-3" />
      </div>
      <div className="flex flex-col gap-3 p-6">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="h-10 animate-pulse rounded-[8px] bg-panel-2" />
        ))}
      </div>
    </div>
  );
}

class PageBoundary extends Component<{ label: string; onClose: () => void; children: ReactNode }, { failed: boolean }> {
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
        <Header icon={<BookOpenText className="size-5" />} title={this.props.label} onClose={this.props.onClose} />
        <div role="alert" className="flex min-h-0 flex-1 flex-col">
          <EmptyState title="This page didn't load" body="Nothing in the twin changed. Close this and open it again." action={<Btn onClick={this.props.onClose}>Close</Btn>} />
        </div>
      </>
    );
  }
}

