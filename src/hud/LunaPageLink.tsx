import { ArrowUpRight } from "lucide-react";
import type { PageLink } from "@/sim/luna";
import { useStudio } from "@/studio/state";
import { textLength } from "./RichText";

/** The workspace page a finished answer points to, as the chat keeps it. Threads saved before pages existed have none. */
export function pageOf(m: object): PageLink | undefined {
  return (m as { page?: PageLink }).page;
}

/**
 * One quiet button under a finished answer: "Open Water and feed". It opens the page in the Studio modal
 * at the thing the answer named. It appears once the words have all been written out, like the card does.
 */
export function AnswerPage({ m }: { m: { text: string; shown?: number } & object }) {
  const page = pageOf(m);
  if (!page || !m.text || (m.shown ?? Infinity) < textLength(m.text)) return null;
  return (
    <div className="mt-2.5">
      <button
        type="button"
        onClick={() => useStudio.getState().open(page.id, page.param)}
        className="inline-flex h-8 items-center gap-1.5 rounded-[8px] bg-panel-2 px-3 text-[12px] font-medium text-ink ring-1 ring-line ring-inset transition hover:bg-panel hover:ring-line-2"
      >
        Open {page.label}
        <ArrowUpRight className="size-3.5 text-muted" />
      </button>
    </div>
  );
}
