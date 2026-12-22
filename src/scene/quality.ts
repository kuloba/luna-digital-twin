/**
 * How much the picture costs, stepped to what the machine can hold.
 *
 *   4  everything, every device pixel
 *   3  the scene drawn at 86% resolution, which on a sharp screen is hard to tell from all of it
 *   2  75% resolution
 *   1  no contact shade or glow
 *   0  60% resolution as well
 *
 * It opens at 3, and goes to 4 where frames keep up with room to spare.
 *
 * `?q=low|mid|high` pins it. Only the offscreen picture changes size, never
 * the canvas, and effects fade, so a step is not seen as a flash.
 */
export interface Level {
  scale: number;
  ao: number;
  bloom: boolean;
}
const LEVELS: Level[] = [
  { scale: 0.6, ao: 0, bloom: false },
  { scale: 0.75, ao: 0, bloom: false },
  { scale: 0.75, ao: 8, bloom: true },
  { scale: 0.86, ao: 8, bloom: true },
  { scale: 1, ao: 12, bloom: true },
];
const TOP = LEVELS.length - 1;
/** A coarse screen has no pixels to spare, so it opens with all of them. */
const START = window.devicePixelRatio >= 1.5 ? TOP - 1 : TOP;

/** Slower than this (about 54 fps, so a 60 Hz screen is missing refreshes) is slow; faster than this holds the frame rate. */
const SLOW = 18.6;
const FAST = 17.6;
const WINDOW = 60;

function pinned() {
  const q = new URLSearchParams(window.location.search).get("q");
  if (q === "low") return 0;
  if (q === "mid") return 2;
  if (q === "high") return TOP;
  // Automated browsers render in software: keep their pictures repeatable.
  return navigator.webdriver ? TOP : undefined;
}

const pin = pinned();
let level = pin ?? START;
let last = 0;
let settle = 5000;
const win = new Float32Array(WINDOW);
let n = 0;
let slowRuns = 0;
/** While on the way down: the frame time and level we started from, to check that it helps. */
let before = 0;
let from = START;
/** Time held at full speed, how long to wait before trying a step up, and whether we are trying one. */
let good = 0;
let patience = 20000;
let trying = false;
/** How long to leave the picture alone after a trip down that did not help. */
let rest = 15000;

export const quality = {
  get level() {
    return level;
  },
  get now() {
    return LEVELS[level];
  },
  /** Call once per drawn frame. Gaps (hidden tab, paused loop) are not slow frames: they start the count again. */
  tick(now: number) {
    if (pin !== undefined) return;
    const dt = now - last;
    last = now;
    if (dt > 250 || dt <= 0) {
      n = 0;
      settle = Math.max(settle, 1500);
      return;
    }
    if (settle > 0) {
      settle -= dt;
      return;
    }
    win[n++] = dt;
    if (n < WINDOW) return;
    n = 0;
    win.sort();
    const mid = win[WINDOW >> 1];
    // A step up has to hold the frame rate outright, not just come close.
    if (mid > (trying ? FAST : SLOW)) {
      good = 0;
      if (++slowRuns < (before ? 1 : 2)) return;
      slowRuns = 0;
      if (trying) {
        // The last step up did not hold: go back and wait much longer before the next try.
        trying = false;
        patience = Math.min(patience * 3, 1e7);
        step(-1);
        return;
      }
      if (!before) {
        before = mid;
        from = level;
      }
      // Frames land on whole screen refreshes, so one step can look like it did nothing: go all the way down before judging.
      if (level > 0) return step(-1);
      if (mid > before * 0.93) {
        // Nothing helped, so the picture was not the reason (a capped frame rate, a busy page): put it back and look again later, a little
        // later each time. The view may well have changed by then: a close-up asks far more than the campus.
        step(from - level);
        settle = rest;
        rest = Math.min(rest * 2, 3e5);
      }
      before = 0;
      return;
    }
    before = 0;
    slowRuns = 0;
    if (mid > FAST) {
      good = 0;
      return;
    }
    good += mid * WINDOW;
    if (trying && good > 10000) trying = false;
    if (good > patience && level < TOP) {
      good = 0;
      trying = true;
      step(1);
    }
  },
};

function step(by: number) {
  level = Math.max(0, Math.min(TOP, level + by));
  settle = 1200;
}
