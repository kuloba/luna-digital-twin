/**
 * The seam between the sites view (its own WebGL context) and the 3D twin.
 *
 * The sky never paints its own copy of Kent: it asks the twin to photograph
 * itself straight down, with the twin's own camera pipeline (lights, shadows,
 * tone mapping, focus field), and lays those pictures on the ground under the
 * weather. Landing then hands over to the twin's Today plan view, which is the
 * same picture from the same place, so the campus never changes on the way
 * down, and the crane into the cockpit starts from that same campus.
 */

/** One square picture of the twin, looking straight down. */
export interface TwinTier {
  /** RGBA rows, bottom (north) first, premultiplied over a transparent clear. */
  px: Uint8Array;
  /** Pixels per side. */
  n: number;
  /** World centre (m, x east, z south) and side length (m). */
  cx: number;
  cz: number;
  extent: number;
}

export interface TwinSnapshot {
  tiers: TwinTier[];
  theme: string;
  at: number;
}

/** Where the twin's Today plan view puts the campus: the ground point under the canvas centre, and metres per CSS pixel. */
export interface Landing {
  cx: number;
  cz: number;
  mPerPx: number;
}

export const skyBridge: {
  /** Set by the twin once its scene is mounted. Resolves undefined if the twin can't draw yet. */
  snapshot?: () => Promise<TwinSnapshot | undefined>;
  /** Set by the twin's camera rig. */
  landing?: () => Landing | undefined;
} = {};
