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
  /** Orbit by a drag on the view cube (radians). */
  orbit?: (dAzimuth: number, dPolar: number) => void;
} = {};
