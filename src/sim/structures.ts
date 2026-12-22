import { create } from "zustand";

/**
 * What stands around the plants and can be taken out of the twin to see them:
 * the glasshouse (glass, roof, posts, lamps, fans and pipes) and the grow
 * towers' hardware (racks, light bars, plumbing). The plants, what they
 * stand in and their readings stay, and rows and towers can still be picked.
 * Saved views keep it (views.ts); a fresh visit starts with everything shown.
 */
export type Structure = "house" | "towers";
export type Hidden = Record<Structure, boolean>;

export const STRUCTURES: { key: Structure; label: string; sub: string }[] = [
  { key: "house", label: "Glasshouse", sub: "Glass, roof, posts, lamps" },
  { key: "towers", label: "Tower racks and lights", sub: "Frames, light bars, pipes" },
];

interface StructuresState {
  hidden: Hidden;
  toggle(k: Structure): void;
  /** Everything out, or everything back if anything is out already. */
  toggleAll(): void;
}

export const useStructures = create<StructuresState>((set) => ({
  hidden: { house: false, towers: false },
  toggle: (k) => set(({ hidden }) => ({ hidden: { ...hidden, [k]: !hidden[k] } })),
  toggleAll: () =>
    set(({ hidden }) => {
      const out = !(hidden.house || hidden.towers);
      return { hidden: { house: out, towers: out } };
    }),
}));
