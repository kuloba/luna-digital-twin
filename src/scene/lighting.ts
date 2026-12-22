import type { LookId } from "@/lib/skins";

/**
 * How each look is lit, as numbers. One soft key (the only shadow caster), a
 * sky and floor fill, a rim from behind, and the studio that shiny things
 * reflect. Directions are where the light comes FROM; the standard camera
 * looks from (+0.35, +0.36, -0.87), so screen left is +x and "behind" is +z.
 */
export interface Rig {
  ambient: [color: string, k: number];
  /** Sky, floor bounce, strength. */
  hemi: [sky: string, ground: string, k: number];
  key: { from: [number, number, number]; color: string; k: number };
  rim?: { from: [number, number, number]; color: string; k: number };
  /** Studio reflections: dome overhead, dome at the horizon, softbox strength, overall strength. */
  studio: { top: string; horizon: string; box: number; k: number };
  /** Penumbra growth: metres of blur per metre of height. 0 casts no shadows. */
  soft: number;
  /** Contact shade: strength, and the colour it goes toward (output space). */
  ao: number;
  aoTint: [number, number, number];
  /** Glow round true emitters. Only where non-emitters are held below the threshold (dark themes, see Focus.tsx). */
  bloom: number;
}

const NIGHT: [number, number, number] = [0.01, 0.012, 0.02];
const DAY: [number, number, number] = [0.3, 0.33, 0.4];
const PAPER: [number, number, number] = [0.36, 0.33, 0.29];

type Pair = { light: Rig; dark: Rig };

const graphite: Pair = {
  // A studio at night: warm-white softbox from the left, cool sky fill, a cold rim along the roofs.
  dark: {
    ambient: ["#eeeff2", 0.22],
    hemi: ["#e0e5ee", "#1c1b1a", 0.72],
    key: { from: [78, 92, -30], color: "#fff2e2", k: 3.4 },
    rim: { from: [-70, 40, 80], color: "#b6cbf2", k: 1.1 },
    studio: { top: "#5f646c", horizon: "#222429", box: 6, k: 0.75 },
    soft: 0.09,
    ao: 0.85,
    aoTint: NIGHT,
    bloom: 0.55,
  },
  light: {
    ambient: ["#ffffff", 0.3],
    hemi: ["#eef4ff", "#b9b4ac", 0.95],
    key: { from: [78, 104, -34], color: "#fff4e6", k: 3.6 },
    rim: { from: [-70, 60, 70], color: "#dbe7ff", k: 0.5 },
    studio: { top: "#eef3fa", horizon: "#c9ced6", box: 3.5, k: 0.5 },
    soft: 0.09,
    ao: 0.7,
    aoTint: DAY,
    bloom: 0,
  },
};

/** Ember: low amber light from the west, a cool rim, late in a glasshouse. */
const ember: Pair = {
  dark: {
    ambient: ["#ffe6d0", 0.3],
    hemi: ["#ffdcc0", "#2c1f16", 0.95],
    key: { from: [104, 62, -28], color: "#ffbd85", k: 3.4 },
    rim: { from: [-70, 40, 80], color: "#8fb8ff", k: 1.3 },
    studio: { top: "#6a4a34", horizon: "#2a1a10", box: 5, k: 0.7 },
    soft: 0.1,
    ao: 0.85,
    aoTint: [0.03, 0.012, 0.004],
    bloom: 0.6,
  },
  light: {
    ambient: ["#ffe9d2", 0.28],
    hemi: ["#fff0dc", "#b99a7c", 0.9],
    key: { from: [104, 72, -30], color: "#ffd0a0", k: 3.4 },
    rim: { from: [-70, 46, 76], color: "#bcd3ff", k: 0.55 },
    studio: { top: "#fff0de", horizon: "#d8c0a6", box: 3.5, k: 0.5 },
    soft: 0.1,
    ao: 0.7,
    aoTint: [0.42, 0.3, 0.2],
    bloom: 0,
  },
};

/** Eleven: late morning. A high, near-white sun, a blue sky and shorter, crisper shadows. */
const eleven: Pair = {
  dark: {
    ...graphite.dark,
    ambient: ["#dcecff", 0.34],
    hemi: ["#bfdcf8", "#1c2a38", 1.1],
    key: { from: [52, 124, -46], color: "#fff8ee", k: 3.4 },
    rim: { from: [-70, 52, 80], color: "#7fbcff", k: 1.2 },
    studio: { top: "#4b6a86", horizon: "#16222e", box: 6, k: 0.75 },
    soft: 0.05,
  },
  light: {
    ...graphite.light,
    ambient: ["#eef6ff", 0.28],
    hemi: ["#d6eaff", "#bcb5a4", 0.95],
    key: { from: [52, 124, -46], color: "#fff7ea", k: 3.6 },
    soft: 0.05,
  },
};

/** Halo: cool studio light on black, a thin blue rim that picks out the roofs. */
const halo: Pair = {
  dark: {
    ...graphite.dark,
    ambient: ["#e6ecff", 0.36],
    hemi: ["#d8e0f6", "#1e2028", 1.1],
    key: { from: [70, 104, -40], color: "#f6f8ff", k: 3.4 },
    rim: { from: [-80, 44, 84], color: "#4d7cff", k: 1.8 },
    studio: { top: "#556078", horizon: "#12141c", box: 6, k: 0.8 },
  },
  light: { ...graphite.light, rim: { from: [-80, 44, 84], color: "#4d7cff", k: 0.4 } },
};

/** Pulse: violet night air, a soft moonlit key and a faint lime rim. */
const pulse: Pair = {
  dark: {
    ...graphite.dark,
    ambient: ["#dcd8ff", 0.36],
    hemi: ["#c8c0ff", "#201e3c", 1.1],
    key: { from: [70, 100, -36], color: "#ece8ff", k: 3.2 },
    rim: { from: [-76, 40, 84], color: "#d4f25a", k: 0.9 },
    studio: { top: "#5a5490", horizon: "#1a1836", box: 5, k: 0.75 },
    aoTint: [0.015, 0.012, 0.05],
  },
  light: { ...graphite.light, hemi: ["#f2efff", "#c4bfe0", 0.95], rim: { from: [-76, 40, 84], color: "#d4f25a", k: 0.2 } },
};

/** Studio and Atlas: a model on paper by a tall north window. Airy fill, a warm soft key. */
const paper: Pair = {
  dark: { ...graphite.dark, hemi: ["#cfdcd8", "#33352f", 1.15], key: { from: [76, 98, -32], color: "#fff2df", k: 3.3 } },
  light: {
    ambient: ["#fffaf0", 0.3],
    hemi: ["#f6f8fb", "#c4b9a6", 0.95],
    key: { from: [72, 108, -38], color: "#fff3e2", k: 3.6 },
    rim: { from: [-70, 60, 70], color: "#e2ebff", k: 0.45 },
    studio: { top: "#f6f4ee", horizon: "#d2cabd", box: 3.5, k: 0.5 },
    soft: 0.1,
    ao: 0.75,
    aoTint: PAPER,
    bloom: 0,
  },
};

/** Classic, Dune and drafted skins: soft daylight. */
const plain: Pair = {
  dark: { ...graphite.dark, hemi: ["#c9d6e6", "#26323e", 1.1], key: { from: [70, 100, -36], color: "#fffaf2", k: 3 }, bloom: 0.45 },
  light: { ...graphite.light, hemi: ["#f0f5fb", "#c2c8b6", 0.95] },
};

/** Field: bright and even so every label and colour reads true. No effects. */
const field: Pair = {
  dark: { ...plain.dark, ambient: ["#ffffff", 1], hemi: ["#d6dde6", "#2a3444", 1.6], key: { from: [40, 120, -40], color: "#ffffff", k: 2.4 }, rim: undefined, soft: 0.05, ao: 0, bloom: 0 },
  light: { ...plain.light, ambient: ["#ffffff", 0.6], key: { from: [40, 120, -40], color: "#ffffff", k: 1.8 }, rim: undefined, soft: 0.05, ao: 0, bloom: 0 },
};

/** Scan: flat light and no shadows, the way a scan has no sun in it. */
const scan: Pair = {
  dark: { ...plain.dark, ambient: ["#ffffff", 0.9], hemi: ["#ffffff", "#808080", 0.9], key: { from: [40, 90, -60], color: "#ffffff", k: 0.6 }, rim: undefined, soft: 0, ao: 0, bloom: 0 },
  light: { ...plain.light, ambient: ["#ffffff", 1.1], hemi: ["#ffffff", "#808080", 0.7], key: { from: [40, 90, -60], color: "#ffffff", k: 0.5 }, rim: undefined, soft: 0, ao: 0, bloom: 0 },
};

const BY_SKIN: Record<string, Pair> = { graphite, graphite2: graphite, eleven, studio: paper, atlas: paper };
const BY_LOOK: Partial<Record<LookId, Pair>> = { ember, halo, pulse, field, scan };

export const rigFor = (look: LookId, skin: string, dark: boolean): Rig => (BY_SKIN[skin] ?? BY_LOOK[look] ?? plain)[dark ? "dark" : "light"];
