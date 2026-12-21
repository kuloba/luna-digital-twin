import { PanelRight, SquareDashedMousePointer } from "lucide-react";
import { moveLuna, type LunaPlace } from "./luna-stage";

/** The one switch between Luna's two modes. It sits beside the send button in both, and says where it takes her. */
export function LunaMove({ to }: { to: LunaPlace }) {
  const label = to === "side" ? "Move Luna to the side panel" : "Bring Luna onto the canvas";
  return (
    <button type="button" data-luna-move={to} onClick={() => moveLuna(to)} aria-label={label} title={label} className="grid size-8 shrink-0 place-items-center rounded-[9px] text-muted transition-colors hover:bg-panel-3 hover:text-ink">
      {to === "side" ? <PanelRight className="size-4" /> : <SquareDashedMousePointer className="size-4" />}
    </button>
  );
}
