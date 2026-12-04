/**
 * The fourteen worlds.
 *
 * A style pack decides what a track sounds like. A world is where its record
 * player is standing while you hear it: Chillhop is a rooftop at dusk, Bossa
 * is a lily pond, Chiptune is a meadow in four shades of handheld green. Each
 * one is painted in pixels by `src/pixel/paint.ts` from the palette and the
 * few facts here, and it changes when the station does.
 *
 * Every world has two palettes, because the theme toggle is the time of day.
 * Night is the same place after dark, not the day palette inverted: the sky
 * goes deep, the windows come on, and the stars are allowed out.
 *
 * No imports. The landing page reads this before any audio code has loaded,
 * and it should stay that way.
 */

export type Horizon =
  | "city" | "hills" | "mountains" | "pond" | "sea"
  | "savanna" | "clouds" | "pixel" | "mesa";

export type Weather =
  | "none" | "rain" | "petals" | "fireflies" | "snow" | "aurora" | "shooting";

export type OrbKind = "disc" | "crescent" | "striped" | "none";

export interface Palette {
  /** Top of the sky to the horizon. */
  sky: [string, string, string, string];
  /** The sun or the moon, and the light around it. */
  orb: string;
  glow: string;
  cloud: string;
  /** Three silhouettes, far to near, and the ground in front of them. */
  far: string;
  mid: string;
  near: string;
  ground: string;
  /** Windows, fireflies, lanterns: whatever is lit. */
  light: string;
  /** The one colour that is allowed to be loud: petals, lilies, the label. */
  bloom: string;
  star: string;
  /** How visible the stars are, 0 to 1. */
  stars: number;
}

export interface World {
  id: string;
  /** Where this is, in the words somebody would write on a postcard. */
  place: string;
  /** And when, which depends on the theme: the same place at two hours. */
  when: { night: string; day: string };
  horizon: Horizon;
  /** Where it is, as fractions of the picture, and its radius out of 900. */
  orb: { kind: OrbKind; x: number; y: number; r: number };
  weather: { night: Weather; day: Weather };
  night: Palette;
  day: Palette;
}

const WHITE = "#ffffff";

export const WORLDS: Record<string, World> = {
  "chillhop": {
    id: "chillhop",
    place: "Rooftop",
    when: { night: "dusk", day: "cherry season" },
    horizon: "city",
    orb: { kind: "disc", x: 0.5, y: 0.68, r: 96 },
    weather: { night: "none", day: "petals" },
    night: {
      sky: ["#1b1340", "#40226b", "#a2407f", "#f58a6c"],
      orb: "#ffd08a", glow: "#ff9a6b", cloud: "#c85a94",
      far: "#5a2f72", mid: "#2f1b52", near: "#1a1036", ground: "#120b28",
      light: "#ffd27a", bloom: "#ff8fb3", star: WHITE, stars: 0.6,
    },
    day: {
      sky: ["#3fb6e8", "#6fd0f0", "#a8e6f5", "#ffe3ef"],
      orb: "#fff6c9", glow: "#ffffff", cloud: WHITE,
      far: "#9fc3ee", mid: "#6f7fd8", near: "#4a4fb0", ground: "#35357f",
      light: "#ffe58a", bloom: "#ff9ec4", star: WHITE, stars: 0,
    },
  },

  "bossa": {
    id: "bossa",
    place: "Lily pond",
    when: { night: "fireflies out", day: "midday" },
    horizon: "pond",
    orb: { kind: "disc", x: 0.52, y: 0.2, r: 44 },
    weather: { night: "fireflies", day: "none" },
    night: {
      sky: ["#0b2030", "#123a43", "#1d5a57", "#3f8a6a"],
      orb: "#f3f7d9", glow: "#9fe0b5", cloud: "#1f5a5a",
      far: "#17473f", mid: "#11403a", near: "#236650", ground: "#08201f",
      light: "#e9ff9a", bloom: "#ffd6e8", star: WHITE, stars: 0.6,
    },
    day: {
      sky: ["#8fd6c9", "#b5e6cf", "#dff3d0", "#f6f9d7"],
      orb: "#fffbe0", glow: "#ffffff", cloud: WHITE,
      far: "#7cc59a", mid: "#58b39a", near: "#2f8a62", ground: "#1f6e52",
      light: "#fff3a3", bloom: "#ffb6cf", star: WHITE, stars: 0,
    },
  },

  "lofi-house": {
    id: "lofi-house",
    place: "Neon street",
    when: { night: "after hours", day: "golden hour" },
    horizon: "city",
    orb: { kind: "striped", x: 0.5, y: 0.6, r: 104 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#0d0b2e", "#2a1266", "#6f1d96", "#ff4fa3"],
      orb: "#ffd166", glow: "#ff5fa2", cloud: "#7a3bd0",
      far: "#3a1a78", mid: "#1f1050", near: "#120a36", ground: "#0b0626",
      light: "#5ff4ff", bloom: "#ff5fd1", star: WHITE, stars: 0.7,
    },
    day: {
      sky: ["#ff9ebb", "#ffb8a8", "#ffd6a0", "#fff0c2"],
      orb: "#ffffff", glow: "#fff6d6", cloud: "#fff5f0",
      far: "#f28fb0", mid: "#c9659f", near: "#8f3f8f", ground: "#6a2f7a",
      light: "#fff2a8", bloom: "#7ae8ff", star: WHITE, stars: 0,
    },
  },

  "atmospheric-dnb": {
    id: "atmospheric-dnb",
    place: "High pass",
    when: { night: "midnight", day: "first light" },
    horizon: "mountains",
    orb: { kind: "none", x: 0.62, y: 0.2, r: 0 },
    weather: { night: "shooting", day: "none" },
    night: {
      sky: ["#060b24", "#0f1d4a", "#233a7a", "#5a6fb5"],
      orb: "#e6eeff", glow: "#7f9cff", cloud: "#2a3f80",
      far: "#3a4f95", mid: "#1e2d66", near: "#141f4c", ground: "#0a102e",
      light: "#bfe3ff", bloom: "#c8a8ff", star: WHITE, stars: 1,
    },
    day: {
      sky: ["#7fb4e6", "#a9cff0", "#d3e6f7", "#f4f1ea"],
      orb: "#fff8d6", glow: "#ffffff", cloud: WHITE,
      far: "#b9cfe8", mid: "#8faed6", near: "#5f9a6a", ground: "#3f7f55",
      light: "#fff3a3", bloom: "#ffd0f0", star: WHITE, stars: 0,
    },
  },

  "felt-piano": {
    id: "felt-piano",
    place: "Rain on the window",
    when: { night: "evening", day: "afternoon" },
    horizon: "city",
    orb: { kind: "none", x: 0.6, y: 0.3, r: 0 },
    weather: { night: "rain", day: "rain" },
    night: {
      sky: ["#141a2a", "#212c42", "#34455f", "#55687f"],
      orb: "#dfe8f5", glow: "#7f93b0", cloud: "#2a374f",
      far: "#3a4a66", mid: "#263349", near: "#182233", ground: "#101824",
      light: "#ffcf8a", bloom: "#9fc7d8", star: WHITE, stars: 0,
    },
    day: {
      sky: ["#9fb9bd", "#b4cacb", "#c9d9d6", "#dfe8e2"],
      orb: "#ffffff", glow: "#ffffff", cloud: "#eef3f0",
      far: "#8fa9b0", mid: "#6f8d98", near: "#4f6f7d", ground: "#3a5866",
      light: "#ffe6a8", bloom: "#f2b8a0", star: WHITE, stars: 0,
    },
  },

  "drone": {
    id: "drone",
    place: "The far north",
    when: { night: "aurora", day: "snowfall" },
    horizon: "mountains",
    orb: { kind: "none", x: 0.6, y: 0.2, r: 0 },
    weather: { night: "aurora", day: "snow" },
    night: {
      sky: ["#050a1a", "#0a1a2e", "#0f3040", "#1a5050"],
      orb: "#e6fff0", glow: "#6dffb0", cloud: "#12303a",
      far: "#12303a", mid: "#0c2029", near: "#08161d", ground: "#050f14",
      light: "#b08cff", bloom: "#6dffb0", star: WHITE, stars: 0.9,
    },
    day: {
      sky: ["#b7c9e8", "#d5d6f0", "#f3dfe8", "#ffe9d6"],
      orb: "#ffffff", glow: "#ffffff", cloud: WHITE,
      far: "#c9d3ea", mid: "#a6b6d8", near: "#8196bf", ground: "#6079a6",
      light: "#ffffff", bloom: "#a8f0d0", star: WHITE, stars: 0,
    },
  },

  "cafe-jazz": {
    id: "cafe-jazz",
    place: "Corner café",
    when: { night: "late", day: "opening time" },
    horizon: "city",
    orb: { kind: "crescent", x: 0.52, y: 0.2, r: 40 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#1a0f14", "#3a1a1c", "#6a2f1f", "#b85a2a"],
      orb: "#ffe2b0", glow: "#ffb86b", cloud: "#5a2a22",
      far: "#4a2420", mid: "#2e1614", near: "#1d0e0e", ground: "#140909",
      light: "#ffc46b", bloom: "#ff7a5a", star: "#ffe9c9", stars: 0.4,
    },
    day: {
      sky: ["#ffd9a8", "#ffe4bd", "#fff0d6", "#fff8ea"],
      orb: "#ffffff", glow: "#ffffff", cloud: WHITE,
      far: "#e9b98a", mid: "#c98a5a", near: "#9a5a3a", ground: "#6e3d2a",
      light: "#fff2c0", bloom: "#e0523f", star: WHITE, stars: 0,
    },
  },

  "city-pop": {
    id: "city-pop",
    place: "Seaside",
    when: { night: "sundown", day: "high summer" },
    horizon: "sea",
    orb: { kind: "striped", x: 0.5, y: 0.6, r: 112 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#1a1050", "#451d85", "#c2409a", "#ff9a6a"],
      orb: "#ffe07a", glow: "#ff6f91", cloud: "#ff7ab8",
      far: "#6a2f9a", mid: "#2a1a6a", near: "#1a1048", ground: "#110a34",
      light: "#ff9ad5", bloom: "#5ff0e0", star: WHITE, stars: 0.5,
    },
    day: {
      sky: ["#39c5e0", "#7fdcec", "#c2f0f0", "#fff3d0"],
      orb: "#fff9c9", glow: "#ffffff", cloud: "#fff0f5",
      far: "#7fa8e8", mid: "#2f9fd0", near: "#1f7fb8", ground: "#166592",
      light: "#ffffff", bloom: "#ff7fae", star: WHITE, stars: 0,
    },
  },

  "soul": {
    id: "soul",
    place: "The porch",
    when: { night: "light on", day: "golden hour" },
    horizon: "hills",
    orb: { kind: "disc", x: 0.5, y: 0.64, r: 70 },
    weather: { night: "fireflies", day: "none" },
    night: {
      sky: ["#1f0d2a", "#4a1535", "#8a2a3a", "#e0703a"],
      orb: "#ffb85a", glow: "#ff8a4a", cloud: "#b8455a",
      far: "#5a1f3a", mid: "#3a1428", near: "#260d1c", ground: "#1a0914",
      light: "#ffd27a", bloom: "#ff9a6a", star: "#ffe9d6", stars: 0.45,
    },
    day: {
      sky: ["#ffc88a", "#ffd9a0", "#ffe9bd", "#fff6dc"],
      orb: "#fffbe6", glow: "#ffffff", cloud: WHITE,
      far: "#e8c070", mid: "#c9a04a", near: "#9a7f35", ground: "#6f5f2a",
      light: "#fff2c0", bloom: "#e0523f", star: WHITE, stars: 0,
    },
  },

  "chiptune": {
    id: "chiptune",
    place: "Handheld meadow",
    when: { night: "night level", day: "day level" },
    horizon: "pixel",
    orb: { kind: "disc", x: 0.52, y: 0.24, r: 48 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#0f380f", "#0f380f", "#174417", "#245524"],
      orb: "#9bbc0f", glow: "#306230", cloud: "#245524",
      far: "#306230", mid: "#1f4f1f", near: "#163f16", ground: "#0f300f",
      light: "#9bbc0f", bloom: "#8bac0f", star: "#9bbc0f", stars: 0.9,
    },
    day: {
      sky: ["#9bbc0f", "#9bbc0f", "#a8c820", "#b8d430"],
      orb: "#e0f8a0", glow: "#c4e04a", cloud: "#d3ec6c",
      far: "#8bac0f", mid: "#306230", near: "#1f4f1f", ground: "#0f380f",
      light: "#e0f8a0", bloom: "#e0f8a0", star: WHITE, stars: 0,
    },
  },

  "afro-lofi": {
    id: "afro-lofi",
    place: "Savanna",
    when: { night: "last light", day: "noon" },
    horizon: "savanna",
    orb: { kind: "disc", x: 0.5, y: 0.62, r: 128 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#1a0f2e", "#4a1a3a", "#b03a2a", "#ff9a3a"],
      orb: "#ffd07a", glow: "#ff8a3a", cloud: "#c8503a",
      far: "#6a2030", mid: "#3a1220", near: "#240b16", ground: "#18070f",
      light: "#ffe0a0", bloom: "#ffb84a", star: "#ffe9d6", stars: 0.5,
    },
    day: {
      sky: ["#ffb85a", "#ffcf7a", "#ffe3a0", "#fff3cf"],
      orb: "#fffbe6", glow: "#ffffff", cloud: "#fff3d6",
      far: "#e8a05a", mid: "#c9783a", near: "#9a5228", ground: "#6e3a1e",
      light: "#fff2c0", bloom: "#3f7f4a", star: WHITE, stars: 0,
    },
  },

  "haze": {
    id: "haze",
    place: "Lavender fog",
    when: { night: "moonrise", day: "morning" },
    horizon: "hills",
    orb: { kind: "disc", x: 0.52, y: 0.24, r: 54 },
    weather: { night: "none", day: "petals" },
    night: {
      sky: ["#1a1433", "#33285a", "#5a4a8a", "#9a86c0"],
      orb: "#efe6ff", glow: "#b9a4ff", cloud: "#6a5a9a",
      far: "#6a5a9a", mid: "#45386e", near: "#2c2350", ground: "#1d1738",
      light: "#ffd9f2", bloom: "#d0b0ff", star: WHITE, stars: 0.5,
    },
    day: {
      sky: ["#c9b8f0", "#dccdf5", "#eee3f8", "#fbf3f7"],
      orb: "#ffffff", glow: "#ffffff", cloud: WHITE,
      far: "#cdbdea", mid: "#a996d8", near: "#8572bd", ground: "#65549c",
      light: "#ffffff", bloom: "#ff9ed0", star: WHITE, stars: 0,
    },
  },

  "drift": {
    id: "drift",
    place: "Above the clouds",
    when: { night: "starlight", day: "dawn" },
    horizon: "clouds",
    orb: { kind: "crescent", x: 0.52, y: 0.22, r: 52 },
    weather: { night: "shooting", day: "none" },
    night: {
      sky: ["#070a24", "#101a4a", "#24357a", "#5a66b0"],
      orb: "#fff3c4", glow: "#9fb0ff", cloud: "#4a5ab0",
      far: "#3a4a9a", mid: "#2a3880", near: "#1c2864", ground: "#141d4e",
      light: "#ffeaa8", bloom: "#a8c0ff", star: WHITE, stars: 1,
    },
    day: {
      sky: ["#8fb8f0", "#c0cdf5", "#f5d0e0", "#ffe6c9"],
      orb: "#ffffff", glow: "#ffffff", cloud: WHITE,
      far: "#ffeef2", mid: "#ffd9e6", near: "#f7bcd3", ground: "#e8a0c0",
      light: "#ffffff", bloom: "#ffb6cf", star: WHITE, stars: 0,
    },
  },

  "halftime": {
    id: "halftime",
    place: "Desert road",
    when: { night: "3 a.m.", day: "noon" },
    horizon: "mesa",
    orb: { kind: "disc", x: 0.52, y: 0.3, r: 84 },
    weather: { night: "none", day: "none" },
    night: {
      sky: ["#061418", "#0c2a30", "#14474a", "#2a6a62"],
      orb: "#e6fff0", glow: "#7fe0c0", cloud: "#1a5050",
      far: "#124044", mid: "#0c2c30", near: "#081e22", ground: "#051518",
      light: "#9af0d0", bloom: "#6fe0c0", star: WHITE, stars: 0.8,
    },
    day: {
      sky: ["#f0d9b0", "#f5e3c4", "#f9edd8", "#fdf6ea"],
      orb: "#ffffff", glow: "#ffffff", cloud: WHITE,
      far: "#e3b98a", mid: "#c9925f", near: "#a06a45", ground: "#7a4f35",
      light: "#fff2c0", bloom: "#5f9a8a", star: WHITE, stars: 0,
    },
  },
};

export const DEFAULT_WORLD_ID = "chillhop";

/** The world for a pack, or the rooftop for anything that belongs to none. */
export function worldFor(id?: string | null): World {
  return (id && WORLDS[id]) || WORLDS[DEFAULT_WORLD_ID];
}

const KEYS: (keyof Palette)[] = [
  "orb", "glow", "cloud", "far", "mid", "near", "ground", "light", "bloom", "star", "stars",
];

/**
 * Both palettes, as custom properties for the scene's root element.
 *
 * The stylesheet picks between `--n-*` and `--d-*` on that same element, so the
 * time of day changes without JavaScript and the server's render cannot
 * disagree with the client's about which one it is.
 */
export function worldVars(world: World): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [prefix, palette] of [["n", world.night], ["d", world.day]] as const) {
    palette.sky.forEach((stop, i) => { vars[`--${prefix}-sky${i}`] = stop; });
    for (const key of KEYS) vars[`--${prefix}-${key}`] = String(palette[key]);
  }
  return vars;
}
