/*
 * The camera's handles, kept apart from the 3D code so the pages and the menu can use them
 * without loading it. The scene's camera rig fills them in once the twin is up.
 */

export interface Navigator {
  /** Zoom by a factor about a client-space point (defaults to the given centre). */
  zoomBy(factor: number, clientX: number, clientY: number, animate: boolean): void;
  pan(dxPx: number, dyPx: number): void;
  /** Stop any flight where it is, so user input continues from what is on screen. */
  takeOver(): void;
  dispose(): void;
}

/** A side view as it stands: the heading, how far in the campus is cut (0 = whole), and what is on screen across it (m). */
export interface SliceView {
  azimuth: number;
  d: number;
  left: number;
  right: number;
}

export interface SliceNav {
  /** Where the slice is, or undefined when the camera isn't level with the campus. */
  read(): SliceView | undefined;
  /** Cut `d` metres in and centre the view `u` metres across (axes in src/sim/section.ts). */
  to(at: { d?: number; u?: number }, glide: boolean): void;
  /** Move the cut by hand; false when this isn't a side view. */
  nudge(metres: number): boolean;
}

/** Set by the scene's camera rig; the HUD's zoom buttons and keys call it. */
export const cameraNav: {
  current?: Navigator;
  zoomStep?: (dir: 1 | -1) => void;
  rotateStep?: (dir: 1 | -1) => void;
  /** Where the camera is resting (or heading), for saving a view. */
  pose?: () => import("@/sim/store").CameraPose;
  /** A small JPEG of the twin as drawn (no HUD), for a saved view's card. */
  thumbnail?: (w?: number, h?: number) => string | undefined;
  /** The camera's world-to-view matrix (column-major), read each frame by the view cube. */
  viewMatrix?: () => ArrayLike<number>;
  /** Heading and tilt the camera is at (radians). */
  angle?: () => { azimuth: number; polar: number };
  /** Slicing through the campus in a side view. */
  slice?: SliceNav;
  /** Orbit by a drag on the view cube (radians). */
  orbit?: (dAzimuth: number, dPolar: number) => void;
} = {};
