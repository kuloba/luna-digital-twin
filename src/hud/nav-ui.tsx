import { Menu, X } from "lucide-react";
import { create } from "zustand";
import { cn } from "@/lib/format";
import { useStudio } from "@/studio/state";
import { LunaMark } from "./ui";

/*
 * Whether the menu is open. On a page it is open unless you shut it, so the next page is always one
 * click away; over the twin it stays shut until you open it, and then stays while you move around.
 */

const KEY = "luna.nav.page";
/** Below this width the menu and a page don't fit side by side: it starts shut and shuts again on a pick. */
const ROOMY = 1100;
export const navFits = () => typeof window === "undefined" || window.innerWidth >= ROOMY;

function savedOnPage() {
  try {
    return window.localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
}

interface NavState {
  twin: boolean;
  page: boolean;
  /** Open or shut the menu where you are now (the hamburger, its X). */
  set(open: boolean): void;
  /** Something was picked in the menu: it stays open wherever that leads. */
  keep(): void;
}

export const useNav = create<NavState>((set) => ({
  twin: false,
  page: navFits() && savedOnPage(),
  set(open) {
    if (!useStudio.getState().panel) return set({ twin: open });
    set({ page: open });
    if (!navFits()) return;
    try {
      window.localStorage.setItem(KEY, open ? "1" : "0");
    } catch {
      /* private mode: lasts for this visit */
    }
  },
  keep() {
    set(navFits() ? { twin: true, page: true } : { twin: false, page: false });
  },
}));

/** True while the menu is open where you are now. */
export function useNavIsOpen() {
  const onPage = useStudio((s) => s.panel !== null);
  return useNav((s) => (onPage ? s.page : s.twin));
}

/** The mark and name, drawn once: in the bar while the menu is shut, at the head of the menu while it is open (Granite: always in the bar). */
export function Wordmark(props: { "data-bar-wordmark"?: boolean }) {
  return (
    <span {...props} className="flex shrink-0 items-center gap-2.5 pr-1">
      <LunaMark className="h-[22px] w-[27px]" />
      <span data-wordmark-name className="text-[14px] font-semibold tracking-[0.12em] text-ink">LUNA</span>
    </span>
  );
}

/** The hamburger. While the menu is open its own header closes it, so in the bar this steps aside (src/index.css);
    in Granite it stays put and turns into the X. */
export function NavToggle({ className }: { className?: string }) {
  const open = useNavIsOpen();
  return (
    <button
      type="button"
      onClick={() => useNav.getState().set(!open)}
      aria-label={open ? "Close menu" : "Open menu"}
      aria-expanded={open}
      data-nav-toggle
      className={cn("flex size-9 shrink-0 items-center justify-center rounded-[7px] text-ink transition-colors hover:bg-panel-3", className)}
    >
      {open ? <X className="size-[19px]" strokeWidth={1.9} /> : <Menu className="size-[19px]" strokeWidth={1.9} />}
    </button>
  );
}
