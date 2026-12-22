import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, Check, Play, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { clockNow } from "@/lib/clock";
import { useTwinLoad, useTwinProgress } from "@/lib/twin-load";
import { twin, useTwin } from "@/sim/store";
import { Btn, ObjectTitle } from "@/studio/kit";
import { buildShiftReport } from "@/studio/data/reports";
import { useStudio } from "@/studio/state";
import { ReportBody } from "./studio-reports";
import { LunaMark } from "./ui";

/**
 * What a plain visit opens on: the shift report in a window over the campus, which loads behind it.
 * It also says what this is and starts the guided demo, so one thing greets people, not two.
 * It closes when someone goes on: to the twin, the tour, a page, or anything the report links to.
 * Links to a page, to the tour or straight to the twin (`?twin`) skip it (src/studio/state.ts).
 */
export function OpeningReport() {
  const open = useTwin((s) => s.welcomeOpen);
  // Everything behind is out of reach until it closes, and back in reach the moment it does.
  useEffect(() => {
    if (!open) return;
    const root = document.getElementById("root");
    if (root) root.inert = true;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      if (root) root.inert = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return createPortal(<AnimatePresence>{open ? <ReportWindow key="opening" /> : null}</AnimatePresence>, document.body);
}

const close = () => {
  if (twin().welcomeOpen) useTwin.setState({ welcomeOpen: false });
};

function ReportWindow() {
  // Written once, as the app opens: it does not change under someone who is reading it.
  const doc = useMemo(() => buildShiftReport(twin().live, clockNow()), []);
  const view = useRef<HTMLDivElement>(null);
  const ready = useTwin((s) => s.sceneReady);
  // The tour flies the camera round the campus, so it can only start once that is there. Asked for early, it waits its turn.
  const [tourAsked, setTourAsked] = useState(false);

  useEffect(() => {
    if (!tourAsked || !ready) return;
    close();
    twin().setTour({ active: true, step: 0 });
  }, [tourAsked, ready]);

  // Following a link in the report, or starting anything else, is the answer: step aside.
  useEffect(() => {
    const offPage = useStudio.subscribe((s) => void (s.panel && close()));
    const offTwin = useTwin.subscribe((s, was) => {
      if (s.selectedId !== was.selectedId || s.focus !== was.focus || s.searchOpen || s.tour.active) close();
    });
    return () => {
      offPage();
      offTwin();
    };
  }, []);

  useEffect(() => view.current?.focus(), []);

  return (
    <motion.div data-opening initial={false} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-6" onClick={(e) => e.target === e.currentTarget && close()}>
      <div ref={view} role="dialog" aria-modal="true" aria-label="Shift report" tabIndex={-1} className="flex max-h-[min(780px,100%)] w-full max-w-[800px] flex-col overflow-hidden rounded-[max(var(--radius-panel),12px)] bg-canvas text-ink shadow-[0_32px_80px_-16px_rgb(0_0_0/0.5),0_0_0_1px_var(--color-line-2)] outline-none focus-visible:ring-0">
        <div className="flex min-h-0 flex-1 flex-col bg-panel">
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-8 pt-7 pb-8">
            <div className="flex items-start gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] text-muted">Kent CEA Campus · {doc.asOf}</div>
                <ObjectTitle className="mt-1.5">{doc.title}</ObjectTitle>
              </div>
              <button type="button" onClick={close} aria-label="Close the report" className="-mt-1 -mr-2 grid size-9 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-panel-3 hover:text-ink">
                <X className="size-[18px]" />
              </button>
            </div>
            <p className="mt-2 text-[15px] leading-[1.5] text-ink-2">{doc.lede}</p>
            <Tour asked={tourAsked} onAsk={() => setTourAsked((v) => !v)} />
            <ReportBody doc={doc} />
          </div>
          <Foot ready={ready} />
        </div>
      </div>
    </motion.div>
  );
}

/** What this is, and the button that tells its story, in the colours of the theme. */
function Tour({ asked, onAsk }: { asked: boolean; onAsk: () => void }) {
  return (
    <section aria-label="Guided demo" className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[min(var(--radius-panel),16px)] bg-panel-3 px-5 py-4 ring-1 ring-line ring-inset">
      <LunaMark className="h-[22px] w-[27px] shrink-0" />
      <div className="min-w-[260px] flex-1">
        <div className="text-[14px] font-medium text-ink">A live twin of one grow operation</div>
        <p className="mt-0.5 text-[12.5px] leading-[1.5] text-ink-2">
          {asked ? "The tour starts by itself when the campus is ready. Read on until then." : "A concept demo on a simulated site. The tour takes about two minutes."}
        </p>
      </div>
      <Btn kind={asked ? "quiet" : "primary"} onClick={onAsk} icon={asked ? undefined : <Play className="fill-current" />}>
        {asked ? "Cancel" : "Start the tour"}
      </Btn>
    </section>
  );
}

/** How far the campus is, and the way to it. Going early is fine: it finishes in front of you. */
function Foot({ ready }: { ready: boolean }) {
  const done = useTwinProgress();
  const failed = useTwinLoad((s) => s.failed);
  return (
    <footer data-twin={ready ? "ready" : "loading"} className="relative flex h-16 shrink-0 items-center gap-3 border-t border-line pr-4 pl-8">
      <span aria-hidden className="absolute inset-x-0 -top-px h-0.5 origin-left bg-solid transition-[transform,opacity] duration-500" style={{ transform: `scaleX(${done})`, opacity: ready || failed ? 0 : 1 }} />
      <span role="status" className="flex items-center gap-2 text-[13px] text-ink-2">
        {ready ? <Check className="size-4 text-ok-ink" /> : null}
        {failed ? "The campus didn't load." : ready ? "The campus is ready" : "Loading the campus"}
      </span>
      <div className="ml-auto">
        {failed ? (
          <Btn onClick={() => useTwinLoad.setState({ failed: false })}>Try again</Btn>
        ) : (
          <Btn kind={ready ? "primary" : "quiet"} onClick={close}>
            Explore the twin
            <ArrowRight />
          </Btn>
        )}
      </div>
    </footer>
  );
}
