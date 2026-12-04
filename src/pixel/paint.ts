/**
 * Pixel art, painted by arithmetic.
 *
 * Every picture in the product is drawn here, one pixel at a time, onto a
 * small grid that the browser then scales up with hard edges. Nothing is an
 * image file: a station's landscape is worked out from the station's name and
 * its palette, the same way a track is worked out from its seed. Same name in,
 * same picture out.
 *
 * The grid is small on purpose. A landscape is 192 by 128 and a station's
 * postcard is 48 by 32, so painting a whole frame is a few thousand
 * assignments and can be done ten times a second without the audio thread, on
 * the same main thread, ever noticing.
 *
 * No smoothing anywhere. A gradient is two flat colours and a dither pattern
 * between them, a circle is whichever pixels have their centres inside it, and
 * a slope is a staircase. That is the whole of the style.
 */

import { hashString, mulberry32, type Rng } from "@/engine/rng";
import type { Palette, Weather, World } from "@/worlds";

export type RGB = [number, number, number];

export function rgb(hex: string): RGB {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** A picture: width, height, and four bytes a pixel. */
export class Frame {
  readonly data: Uint8ClampedArray;

  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * 4);
  }

  set(x: number, y: number, c: RGB): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = 255;
  }

  /** Tint a pixel toward a colour, keeping some of what is already there. */
  blend(x: number, y: number, c: RGB, amount: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] += (c[0] - this.data[i]) * amount;
    this.data[i + 1] += (c[1] - this.data[i + 1]) * amount;
    this.data[i + 2] += (c[2] - this.data[i + 2]) * amount;
  }

  rect(x: number, y: number, w: number, h: number, c: RGB): void {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.set(xx, yy, c);
  }

  copy(from: Frame): void {
    this.data.set(from.data);
  }
}

/** Ordered dither: which of sixteen thresholds a pixel compares against. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const dither = (x: number, y: number) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

const between = (rng: Rng, lo: number, hi: number) => lo + rng() * (hi - lo);
const whole = (rng: Rng, lo: number, hi: number) => Math.floor(between(rng, lo, hi + 1));

/* ------------------------------------------------------------------ worlds */

interface Colours {
  sky: RGB[];
  orb: RGB; glow: RGB; cloud: RGB;
  far: RGB; mid: RGB; near: RGB; ground: RGB;
  light: RGB; bloom: RGB; star: RGB;
  stars: number;
}

function colours(p: Palette): Colours {
  return {
    sky: p.sky.map(rgb),
    orb: rgb(p.orb), glow: rgb(p.glow), cloud: rgb(p.cloud),
    far: rgb(p.far), mid: rgb(p.mid), near: rgb(p.near), ground: rgb(p.ground),
    light: rgb(p.light), bloom: rgb(p.bloom), star: rgb(p.star),
    stars: p.stars,
  };
}

/** What the painter hands back, for the things that move on top of it. */
export interface Land {
  /** The row the ground starts on. */
  groundY: number;
  /** Where the flowers are, so they can bob to the kick. */
  flowers: [number, number][];
  /** Where the stars are, so a few of them can twinkle. */
  stars: [number, number][];
  colours: Colours;
}

/** Fill a column from a ridge down to the ground. */
function column(frame: Frame, x: number, top: number, bottom: number, c: RGB): void {
  for (let y = Math.max(0, Math.round(top)); y < bottom; y++) frame.set(x, y, c);
}

function ridge(frame: Frame, bottom: number, c: RGB, top: (x: number) => number): void {
  for (let x = 0; x < frame.w; x++) column(frame, x, top(x), bottom, c);
}

/** Rolling ground: three sines, rounded to whole pixels. */
function rolling(rng: Rng, base: number, amp: number, wavelength: number) {
  const [p1, p2] = [rng() * 6.28, rng() * 6.28];
  return (x: number) => base + amp * (0.65 * Math.sin(x / wavelength + p1) + 0.35 * Math.sin(x / (wavelength * 0.37) + p2));
}

/** Peaks: straight lines between random points. */
function peaks(rng: Rng, w: number, base: number, amp: number, gap: [number, number]) {
  const points: [number, number][] = [[-10, base]];
  let x = -10;
  while (x < w + 10) {
    x += between(rng, gap[0], gap[1]) / 2;
    points.push([x, base - between(rng, 0.4, 1) * amp]);
    x += between(rng, gap[0], gap[1]) / 2;
    points.push([x, base - between(rng, 0, 0.2) * amp]);
  }
  return (at: number) => {
    for (let i = 1; i < points.length; i++) {
      if (at <= points[i][0]) {
        const [x0, y0] = points[i - 1];
        const [x1, y1] = points[i];
        return y0 + ((at - x0) / (x1 - x0)) * (y1 - y0);
      }
    }
    return base;
  };
}

/** A row of domes, for cloud tops and tree lines. */
function domes(rng: Rng, w: number, base: number, radius: [number, number]) {
  const tops = new Float32Array(w).fill(base);
  let x = -4;
  while (x < w + 4) {
    const r = between(rng, radius[0], radius[1]);
    const cx = x + r;
    for (let xx = Math.max(0, Math.floor(x)); xx < Math.min(w, cx + r); xx++) {
      const lift = Math.sqrt(Math.max(0, r * r - (xx - cx) ** 2)) * 0.75;
      tops[xx] = Math.min(tops[xx], base - lift);
    }
    x += r * 1.5;
  }
  return (at: number) => tops[Math.max(0, Math.min(w - 1, Math.round(at)))];
}

/** Buildings, and which of their windows are lit. */
function city(
  frame: Frame, rng: Rng, bottom: number, c: RGB, light: RGB,
  base: number, tall: [number, number], wide: [number, number], lit: number,
): void {
  let x = -2;
  while (x < frame.w) {
    const w = whole(rng, wide[0], wide[1]);
    const top = Math.round(base - between(rng, tall[0], tall[1]));
    frame.rect(x, top, w, bottom - top, c);
    // An aerial on one roof in four.
    if (rng() < 0.25) frame.rect(x + (w >> 1), top - whole(rng, 2, 5), 1, 6, c);
    for (let wy = top + 2; wy < bottom - 1; wy += 3) {
      for (let wx = x + 1; wx < x + w - 1; wx += 2) {
        if (rng() < lit) frame.set(wx, wy, light);
      }
    }
    x += w + whole(rng, 0, 1);
  }
}

function tree(frame: Frame, x: number, y: number, size: number, c: RGB): void {
  frame.rect(x, y - size, 1, size, c);
  for (let row = 0; row < size; row++) {
    const half = Math.round(Math.sin(((row + 0.5) / size) * Math.PI) * size * 0.55);
    frame.rect(x - half, y - size - row + (size >> 1), half * 2 + 1, 1, c);
  }
}

function pine(frame: Frame, x: number, y: number, size: number, c: RGB): void {
  for (let row = 0; row < size; row++) {
    const half = Math.floor(((row % Math.ceil(size / 2)) + 1) * 0.7 + row * 0.2);
    frame.rect(x - half, y - size + row, half * 2 + 1, 1, c);
  }
  frame.rect(x, y, 1, 2, c);
}

function acacia(frame: Frame, x: number, y: number, size: number, c: RGB): void {
  frame.rect(x, y - size, 1, size, c);
  frame.rect(x - size, y - size - 1, size * 2 + 1, 2, c);
  frame.rect(x - size + 2, y - size - 2, size * 2 - 3, 1, c);
  frame.rect(x - (size >> 1), y - size - 3, size, 1, c);
  // Two branches, splaying up into the canopy.
  for (let i = 1; i < size >> 1; i++) {
    frame.set(x - i, y - (size >> 1) - i, c);
    frame.set(x + i, y - (size >> 1) - i, c);
  }
}

function cactus(frame: Frame, x: number, y: number, size: number, c: RGB): void {
  frame.rect(x, y - size, 2, size, c);
  frame.rect(x - 3, y - Math.round(size * 0.6), 3, 1, c);
  frame.rect(x - 3, y - Math.round(size * 0.85), 1, Math.round(size * 0.25) + 1, c);
  frame.rect(x + 2, y - Math.round(size * 0.45), 3, 1, c);
  frame.rect(x + 4, y - Math.round(size * 0.75), 1, Math.round(size * 0.3) + 1, c);
}

function palm(frame: Frame, x: number, y: number, size: number, c: RGB): void {
  for (let i = 0; i < size; i++) frame.set(x + Math.round(i * 0.2), y - i, c);
  const [tx, ty] = [x + Math.round(size * 0.2), y - size];
  for (let i = 0; i < size * 0.6; i++) {
    const droop = Math.round((i * i) / (size * 0.5));
    frame.set(tx - i, ty + droop - 1, c);
    frame.set(tx + i, ty + droop - 1, c);
    frame.set(tx - Math.round(i * 0.6), ty - 2 + Math.round(droop * 0.5), c);
    frame.set(tx + Math.round(i * 0.6), ty - 2 + Math.round(droop * 0.5), c);
  }
}

/**
 * Paint a station's world: sky, whatever is in it, the land, and the ground.
 *
 * Everything here holds still. Clouds, weather and the record player are
 * painted over a copy of this on every frame, so this runs once per station
 * and time of day rather than ten times a second.
 *
 * `orbX` moves the sun or moon sideways, as a fraction of the width: the big
 * picture puts it to one side so the record player does not stand in front
 * of it.
 */
export function paintWorld(frame: Frame, world: World, night: boolean, orbX = world.orb.x): Land {
  const { w, h } = frame;
  const c = colours(night ? world.night : world.day);
  const rng = mulberry32(hashString(`pixel:${world.id}`));

  const horizon = Math.round(h * 0.5);
  const groundY = Math.round(h * 0.64);

  /* ---- sky: four flat colours, dithered into each other ---- */
  for (let y = 0; y < groundY; y++) {
    const f = Math.min(2.999, (y / (h * 0.6)) * 3);
    const band = Math.floor(f);
    const blend = f - band;
    for (let x = 0; x < w; x++) frame.set(x, y, dither(x, y) < blend ? c.sky[band + 1] : c.sky[band]);
  }

  /* ---- stars ---- */
  const starCount = Math.round(((w * h) / 150) * c.stars);
  const stars: [number, number][] = [];
  for (let i = 0; i < starCount; i++) {
    const at: [number, number] = [whole(rng, 0, w - 1), Math.floor(rng() ** 1.5 * horizon * 0.95)];
    stars.push(at);
    frame.set(at[0], at[1], c.star);
  }

  /* ---- the sun or the moon ---- */
  const { kind } = world.orb;
  if (kind !== "none") {
    const cx = Math.round(orbX * w);
    const cy = Math.round((world.orb.y / 0.66) * horizon);
    const r = Math.max(3, Math.round((world.orb.r / 900) * h * 1.2));
    for (let y = cy - r - 8; y <= cy + r + 8; y++) {
      for (let x = cx - r - 8; x <= cx + r + 8; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= r + 0.3) {
          if (kind === "striped" && y > cy && (y - cy) % 3 === 2) continue;
          if (kind === "crescent" && Math.hypot(x - (cx + r * 0.5), y - (cy - r * 0.15)) <= r * 0.92) continue;
          frame.set(x, y, kind === "striped" && y > cy ? mix(c.orb, c.glow, (y - cy) / r) : c.orb);
        } else if (d <= r + 4 ? (x + y) % 2 === 0 : d <= r + 8 && (x + y * 2) % 4 === 0) {
          frame.set(x, y, mix(c.sky[1], c.glow, 0.55));
        }
      }
    }
  }

  /* ---- the land ---- */
  const far = horizon - h * 0.05;
  const mid = horizon + h * 0.02;
  const near = horizon + h * 0.08;
  const water = mix(c.mid, c.sky[3], 0.34);
  const sunX = Math.round(orbX * w);

  switch (world.horizon) {
    case "city": {
      city(frame, rng, groundY, c.far, mix(c.far, c.light, 0.7), far + 6, [4, h * 0.2], [4, 9], night ? 0.22 : 0.1);
      city(frame, rng, groundY, c.mid, c.light, mid + 6, [3, h * 0.16], [6, 12], night ? 0.3 : 0.12);
      city(frame, rng, groundY, c.near, c.light, near + 5, [1, h * 0.07], [10, 22], night ? 0.1 : 0.04);
      break;
    }
    case "hills": {
      const farTop = rolling(rng, far + 4, h * 0.04, w * 0.16);
      const midTop = rolling(rng, mid + 4, h * 0.04, w * 0.12);
      const nearTop = rolling(rng, near + 3, h * 0.03, w * 0.1);
      ridge(frame, groundY, c.far, farTop);
      ridge(frame, groundY, c.mid, midTop);
      for (let i = 0; i < Math.round(w / 22); i++) {
        const x = whole(rng, 2, w - 3);
        tree(frame, x, Math.round(midTop(x)) + 1, whole(rng, 4, 7), c.mid);
      }
      if (world.id === "soul") {
        // A house with its porch light on. The product's namesake.
        const x = Math.round(w * 0.3);
        const y = Math.round(midTop(x)) + 1;
        frame.rect(x - 5, y - 6, 11, 7, c.mid);
        for (let i = 0; i < 6; i++) frame.rect(x - 6 + i, y - 7 - i, 13 - i * 2, 1, c.mid);
        frame.rect(x - 3, y - 4, 2, 2, c.light);
        frame.rect(x + 2, y - 4, 2, 2, c.light);
        frame.set(x - 7, y - 3, c.light);
      }
      ridge(frame, groundY, c.near, nearTop);
      if (world.id === "haze") {
        // Fog in the valleys: every other pixel of a paler band.
        for (let y = Math.round(mid) + 2; y < Math.round(mid) + 6; y++) {
          for (let x = 0; x < w; x++) if ((x + y) % 2 === 0) frame.set(x, y, c.sky[3]);
        }
      }
      break;
    }
    case "mountains": {
      ridge(frame, groundY, c.far, peaks(rng, w, far + 8, h * 0.22, [w * 0.14, w * 0.26]));
      ridge(frame, groundY, c.mid, peaks(rng, w, mid + 7, h * 0.13, [w * 0.1, w * 0.2]));
      if (world.id === "drone") {
        // A lake holding the sky: still water, with the light lying on it.
        frame.rect(0, Math.round(near) + 1, w, groundY, water);
        for (let i = 0; i < w / 5; i++) {
          frame.rect(whole(rng, 0, w - 6), whole(rng, Math.round(near) + 3, groundY - 2), whole(rng, 2, 7), 1, mix(water, c.bloom, 0.6));
        }
      } else {
        const meadow = rolling(rng, near + 4, h * 0.025, w * 0.11);
        ridge(frame, groundY, c.near, meadow);
        for (let i = 0; i < Math.round(w / 16); i++) {
          const x = whole(rng, 2, w - 3);
          pine(frame, x, Math.round(meadow(x)), whole(rng, 6, 10), c.near);
        }
      }
      break;
    }
    case "pond": {
      ridge(frame, groundY, c.far, domes(rng, w, far + 9, [3, 7]));
      frame.rect(0, Math.round(mid) + 2, w, groundY, water);
      for (let i = 0; i < w / 6; i++) {
        frame.rect(whole(rng, 0, w - 6), whole(rng, Math.round(mid) + 4, groundY - 2), whole(rng, 2, 6), 1, mix(water, c.light, 0.5));
      }
      for (let i = 0; i < w / 9; i++) {
        const [x, y] = [whole(rng, 2, w - 8), whole(rng, Math.round(mid) + 5, groundY - 3)];
        const size = y > near ? 5 : 3;
        frame.rect(x, y, size, 1, c.near);
        frame.rect(x + 1, y - 1, size - 2, 1, c.near);
        if (rng() < 0.45) frame.set(x + (size >> 1), y - 2, c.bloom);
      }
      break;
    }
    case "sea": {
      ridge(frame, groundY, c.far, rolling(rng, far + 9, h * 0.015, w * 0.2));
      city(frame, rng, Math.round(mid) + 2, c.far, c.light, far + 9, [2, h * 0.07], [3, 6], night ? 0.3 : 0.1);
      frame.rect(0, Math.round(mid) + 2, w, groundY, water);
      // The sun's reflection: dashes that widen toward the shore.
      for (let y = Math.round(mid) + 4; y < groundY - 1; y += 2) {
        const half = Math.round(2 + (y - mid) * 0.9 * between(rng, 0.5, 1));
        frame.rect(sunX - half + whole(rng, -1, 1), y, half * 2, 1, c.orb);
      }
      palm(frame, Math.round(w * 0.1), groundY, Math.round(h * 0.26), c.near);
      palm(frame, Math.round(w * 0.2), groundY, Math.round(h * 0.18), c.near);
      palm(frame, Math.round(w * 0.9), groundY, Math.round(h * 0.22), c.near);
      break;
    }
    case "savanna": {
      ridge(frame, groundY, c.far, rolling(rng, far + 9, h * 0.02, w * 0.22));
      ridge(frame, groundY, c.mid, rolling(rng, mid + 6, h * 0.01, w * 0.3));
      acacia(frame, sunX + Math.round(w * 0.05), Math.round(mid) + 7, Math.round(h * 0.13), c.mid);
      acacia(frame, Math.round(w * 0.16), Math.round(mid) + 7, Math.round(h * 0.08), c.mid);
      acacia(frame, Math.round(w * 0.86), Math.round(mid) + 7, Math.round(h * 0.1), c.mid);
      ridge(frame, groundY, c.near, rolling(rng, near + 5, h * 0.015, w * 0.14));
      break;
    }
    case "clouds": {
      ridge(frame, groundY, c.far, domes(rng, w, far + 10, [6, 13]));
      ridge(frame, groundY, c.mid, domes(rng, w, mid + 9, [7, 15]));
      ridge(frame, groundY, c.near, domes(rng, w, near + 8, [8, 17]));
      break;
    }
    case "pixel": {
      const step = (top: (x: number) => number) => (x: number) => Math.round(top(Math.floor(x / 4) * 4) / 3) * 3;
      const farTop = step(rolling(rng, far + 5, h * 0.05, w * 0.15));
      const midTop = step(rolling(rng, mid + 5, h * 0.04, w * 0.11));
      ridge(frame, groundY, c.far, farTop);
      ridge(frame, groundY, c.mid, midTop);
      for (let i = 0; i < Math.round(w / 30); i++) {
        const x = whole(rng, 1, Math.floor(w / 4) - 2) * 4;
        const y = midTop(x);
        frame.rect(x, y - 3, 2, 3, c.mid);
        frame.rect(x - 3, y - 7, 8, 4, c.mid);
        frame.rect(x - 1, y - 9, 4, 2, c.mid);
      }
      ridge(frame, groundY, c.near, step(rolling(rng, near + 4, h * 0.03, w * 0.09)));
      break;
    }
    case "mesa": {
      const table = (base: number, tall: [number, number]) => {
        const tops = new Float32Array(w).fill(base);
        let x = whole(rng, -6, 6);
        while (x < w) {
          const wide = whole(rng, Math.round(w * 0.08), Math.round(w * 0.22));
          const top = base - between(rng, tall[0], tall[1]);
          for (let xx = Math.max(0, x); xx < Math.min(w, x + wide); xx++) {
            const edge = Math.min(xx - x, x + wide - 1 - xx);
            tops[xx] = top + Math.max(0, 2 - edge);
          }
          x += wide + whole(rng, Math.round(w * 0.04), Math.round(w * 0.16));
        }
        return (at: number) => tops[Math.max(0, Math.min(w - 1, Math.round(at)))];
      };
      ridge(frame, groundY, c.far, table(far + 9, [h * 0.06, h * 0.15]));
      ridge(frame, groundY, c.mid, table(mid + 7, [h * 0.03, h * 0.08]));
      const dune = rolling(rng, near + 5, h * 0.012, w * 0.16);
      ridge(frame, groundY, c.near, dune);
      for (const at of [0.12, 0.3, 0.72, 0.9]) {
        const x = Math.round(w * at);
        cactus(frame, x, Math.round(dune(x)) + 1, whole(rng, Math.round(h * 0.06), Math.round(h * 0.1)), c.near);
      }
      break;
    }
  }

  /* ---- the ground, and what grows on it ---- */
  frame.rect(0, groundY, w, h - groundY, c.ground);
  frame.rect(0, groundY, w, 1, mix(c.ground, c.near, 0.6));
  const tuft = mix(c.ground, c.near, 0.55);
  const blade = mix(c.ground, c.light, 0.22);
  for (let i = 0; i < (w * (h - groundY)) / 34; i++) {
    const [x, y] = [whole(rng, 0, w - 1), whole(rng, groundY + 2, h - 2)];
    if (rng() < 0.5) frame.rect(x, y, 1, 2, tuft);
    else frame.set(x, y, blade);
  }
  const flowers: [number, number][] = [];
  for (let i = 0; i < (w * (h - groundY)) / 150; i++) {
    flowers.push([whole(rng, 1, w - 2), whole(rng, groundY + 4, h - 3)]);
  }

  return { groundY, flowers, stars, colours: c };
}

/* ------------------------------------------------------- things that move */

/** Where the clouds start, by station. Fixed, so they do not jump on a redraw. */
function cloudSeeds(world: World, w: number, h: number) {
  const rng = mulberry32(hashString(`clouds:${world.id}`));
  return Array.from({ length: Math.max(2, Math.round(w / 48)) }, () => ({
    x: rng() * w, y: Math.round(between(rng, h * 0.05, h * 0.3)), size: whole(rng, 3, 6),
  }));
}

/** Clouds, drifting. `offset` is in pixels and wraps. */
export function paintClouds(frame: Frame, world: World, land: Land, offset: number): void {
  if (world.horizon === "clouds" || world.id === "drone") return;
  const pale = mix(land.colours.sky[1], land.colours.cloud, world.weather.night === "rain" ? 0.5 : 0.8);
  for (const cloud of cloudSeeds(world, frame.w, frame.h)) {
    const x = Math.round((((cloud.x - offset) % (frame.w + 30)) + frame.w + 30) % (frame.w + 30)) - 15;
    const s = cloud.size;
    if (world.horizon === "pixel") {
      frame.rect(x, cloud.y, s * 3, 2, pale);
      frame.rect(x + 2, cloud.y - 2, s * 2, 2, pale);
      continue;
    }
    frame.rect(x, cloud.y, s * 3, 2, pale);
    frame.rect(x + 1, cloud.y - 1, s * 3 - 2, 1, pale);
    frame.rect(x + s - 1, cloud.y - 2, s + 2, 1, pale);
    frame.rect(x + s, cloud.y - 3, s, 1, pale);
  }
}

/** Rain, snow, petals, fireflies, and the northern lights. */
export function paintWeather(frame: Frame, kind: Weather, land: Land, tick: number): void {
  const { w } = frame;
  const c = land.colours;
  const top = land.groundY;

  if (kind === "rain") {
    const drop = mix(c.sky[2], [255, 255, 255], 0.45);
    for (let i = 0; i < w / 3; i++) {
      const x = ((i * 37 - tick * 2) % w + w) % w;
      const y = (i * 53 + tick * 5) % (top + 8);
      frame.set(x, y, drop);
      frame.set(x + 1, y - 1, drop);
      frame.set(x + 1, y - 2, drop);
    }
  } else if (kind === "snow") {
    for (let i = 0; i < w / 4; i++) {
      const y = (i * 41 + tick) % (top + 10);
      const x = (i * 29 + Math.round(Math.sin((tick + i * 7) / 9) * 2) + w) % w;
      frame.set(x, y, [255, 255, 255]);
    }
  } else if (kind === "petals") {
    for (let i = 0; i < w / 14; i++) {
      const y = (i * 47 + Math.floor(tick * 0.7)) % (top + 30);
      const x = ((i * 61 - Math.floor(tick * 0.5) + Math.round(Math.sin((tick + i * 9) / 7) * 2)) % w + w) % w;
      frame.set(x, y, c.bloom);
      frame.set(x + 1, y, c.bloom);
    }
  } else if (kind === "fireflies") {
    for (let i = 0; i < w / 10; i++) {
      if ((tick + i * 13) % 34 > 20) continue;
      const x = (i * 43 + Math.round(Math.sin((tick + i * 11) / 12) * 3) + w) % w;
      const y = top - 14 + ((i * 23) % 26) + Math.round(Math.cos((tick + i * 5) / 10) * 2);
      frame.set(x, y, c.light);
    }
  } else if (kind === "aurora") {
    // Two curtains: a wavering line across the sky with a dithered veil
    // hanging off it, slowly sliding sideways.
    for (const [ribbon, colour] of [[0, c.bloom], [1, c.light]] as const) {
      for (let x = 0; x < w; x++) {
        const crest = top * (0.16 + ribbon * 0.12)
          + Math.sin((x + tick * 0.6) / (14 + ribbon * 6)) * 5
          + Math.sin((x - tick * 0.3) / 31) * 4;
        const length = 9 + Math.sin((x + tick * 0.4 + ribbon * 20) / 9) * 5;
        for (let y = 0; y < length; y++) {
          if (dither(x, Math.round(crest) + y) > y / length) frame.set(x, crest + y, mix(c.sky[1], colour, 0.75));
        }
      }
    }
  } else if (kind === "shooting") {
    const phase = tick % 90;
    if (phase < 12) {
      for (let i = 0; i < 6; i++) frame.set(w * 0.7 - phase * 4 + i, top * 0.15 + phase * 1.6 - i * 0.4, c.star);
    }
  }
}

/** Flowers on the ground. `lift` raises them a pixel, on the kick. */
export function paintFlowers(frame: Frame, land: Land, lift: boolean): void {
  const stem = mix(land.colours.ground, land.colours.near, 0.7);
  land.flowers.forEach(([x, y], i) => {
    const up = lift && i % 2 === 0 ? 1 : 0;
    frame.set(x, y, stem);
    frame.set(x, y - 1 - up, land.colours.bloom);
    if (i % 3 === 0) {
      frame.set(x - 1, y - 1 - up, land.colours.bloom);
      frame.set(x + 1, y - 1 - up, land.colours.bloom);
      frame.set(x, y - 2 - up, land.colours.bloom);
      frame.set(x, y - 1 - up, land.colours.light);
    }
  });
}

/* ----------------------------------------------------------- record player */

const DECK = {
  wood: rgb("#b5653a"), woodDark: rgb("#8a4526"), woodLight: rgb("#cf8050"),
  rim: rgb("#2a2740"), disc: rgb("#15131f"), groove: rgb("#34304a"), shine: rgb("#5a557a"),
  cream: rgb("#f2f0c9"), ink: rgb("#1d1a2b"), slot: rgb("#6e3a20"), lamp: rgb("#7fe3c4"),
};

/** The deck is designed on a grid this size and painted at any scale. */
export const DECK_W = 58;
export const DECK_H = 44;

function inRounded(x: number, y: number, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x;
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y;
  return Math.hypot(x - cx, y - cy) <= r + 0.3;
}

/**
 * A record player seen from above.
 *
 * `turn` is how far round the record is, in sixteenths: nothing rotates, the
 * two streaks of light on the record are simply painted somewhere else each
 * frame, which is how a pixel-art record has always turned. `arm` runs from 0,
 * resting off to the side, to 1, on the record.
 */
export function paintDeck(
  frame: Frame, left: number, top: number, scale: number,
  turn: number, arm: number, label: RGB, playing: boolean,
): void {
  const angle = (turn / 16) * Math.PI * 2;
  // The arm's tip swings between its rest and the record.
  const tipX = 47 + (33 - 47) * arm;
  const tipY = 29 + (27 - 29) * arm;

  for (let py = 0; py < DECK_H * scale; py++) {
    for (let px = 0; px < DECK_W * scale; px++) {
      const x = (px + 0.5) / scale;
      const y = (py + 0.5) / scale;
      const d = Math.hypot(x - 23, y - 22);
      let c: RGB | null = null;

      const pivot = Math.hypot(x - 46, y - 9);
      const along = ((x - 46) * (tipX - 46) + (y - 9) * (tipY - 9)) / ((tipX - 46) ** 2 + (tipY - 9) ** 2);
      const off = Math.abs((x - 46) * (tipY - 9) - (y - 9) * (tipX - 46)) / Math.hypot(tipX - 46, tipY - 9);

      if (pivot <= 1.2) c = DECK.ink;
      else if (pivot <= 3.3) c = DECK.cream;
      else if (pivot <= 4) c = DECK.ink;
      else if (along > 0 && along < 1 && off < 0.75) c = DECK.cream;
      else if (inRounded(x, y, tipX - 2, tipY - 2, tipX + 2, tipY + 2, 1)) c = DECK.ink;
      else if (d <= 1) c = DECK.cream;
      else if (d <= 5) {
        // One dot on the label, going round, so the label turns too.
        c = Math.hypot(x - 23 - Math.cos(angle) * 3, y - 22 - Math.sin(angle) * 3) < 1 ? DECK.ink : label;
      } else if (d <= 15) {
        const a = Math.atan2(y - 22, x - 23) - angle;
        const streak = Math.cos(a * 2) > 0.93;
        c = streak ? (Math.round(d) % 3 === 0 ? DECK.shine : DECK.groove)
          : [8, 11, 14].includes(Math.round(d)) ? DECK.groove : DECK.disc;
      } else if (d <= 16.5) c = DECK.rim;
      else if (Math.hypot(x - 46, y - 36) <= 2.3 || Math.hypot(x - 39, y - 36) <= 2.3) c = DECK.cream;
      else if (Math.hypot(x - 7, y - 36) <= 1.4) c = playing ? DECK.lamp : DECK.woodDark;
      else if (x >= 49.2 && x <= 50.8 && y >= 18 && y <= 30) c = DECK.slot;
      else if (x >= 48 && x <= 52 && y >= 22 && y <= 24.4) c = DECK.cream;
      else if (inRounded(x, y, 3, 2, 55, 38, 3)) c = y < 3.2 ? DECK.woodLight : DECK.wood;
      else if (inRounded(x, y, 3, 5, 55, 41, 3)) c = DECK.woodDark;

      if (c) frame.set(left + px, top + py, c);
    }
  }
}

/** The deck's shadow on the ground, painted before the deck. */
export function paintShadow(frame: Frame, left: number, top: number, scale: number, land: Land): void {
  const shade = mix(land.colours.ground, [0, 0, 0], 0.35);
  for (let py = 0; py < DECK_H * scale; py++) {
    for (let px = 0; px < DECK_W * scale; px++) {
      const x = (px + 0.5) / scale;
      const y = (py + 0.5) / scale;
      if (inRounded(x, y, 5, 7, 57, 43, 3) && top + py >= land.groundY) frame.set(left + px, top + py, shade);
    }
  }
}

/** A quaver, five pixels wide. */
const NOTE = ["..##.", "..#.#", "..#..", "..#..", ".##..", "###..", ".#..."];

export function paintNote(frame: Frame, x: number, y: number, c: RGB): void {
  NOTE.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) if (row[dx] === "#") frame.set(x + dx, y + dy, c);
  });
}

/** The colours the notes come in. */
export const NOTE_COLOURS: RGB[] = ["#ff9ec4", "#f2c84b", "#7fe3c4", "#f2f0c9", "#b9a4ff"].map(rgb);

/* -------------------------------------------------------------------- cat */

/**
 * A cat, loafing. `f` is fur, `s` a stripe, `e` an eye, `n` the nose.
 * Drawn as rows of characters, the way a sprite is.
 */
const CAT = [
  ".f...f.........",
  "fff.fff........",
  "fffffff........",
  "fefffef..sfsf..",
  "fffnffffffffff.",
  ".ffffffsfffsfff",
  ".fffffffffffffff",
  "..ff.ff...ff.ff",
];

const FUR = { f: rgb("#e8a04a"), s: rgb("#b5653a"), e: rgb("#1d1a2b"), n: rgb("#ff9ec4") };

/**
 * The cat that lives next to the record player.
 *
 * With nothing playing it is asleep: eyes shut, and a small z drifting up
 * every so often. When the music starts it wakes, and from then on `nod`
 * drops its head a pixel on the kick and `wag` lifts the end of its tail.
 */
export function paintCat(
  frame: Frame, left: number, top: number,
  awake: boolean, nod: boolean, wag: boolean, tick: number,
): void {
  CAT.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const key = row[x] as keyof typeof FUR | ".";
      if (key === ".") continue;
      // The head is the left seven columns of the top five rows.
      const head = x < 7 && y < 5;
      // Asleep, the eyes are a stripe of darker fur rather than two dots.
      const colour = key === "e" && !awake ? FUR.s : FUR[key];
      frame.set(left + x, top + y + (head && nod ? 1 : 0), colour);
    }
  });
  // The tail: two pixels off the back, up or down.
  frame.set(left + 16, top + (wag ? 4 : 6), FUR.f);
  frame.set(left + 17, top + (wag ? 3 : 6), FUR.s);

  if (!awake) {
    // Two letters, one behind the other, rising and starting again.
    const pale: RGB = [242, 240, 201];
    for (const delay of [0, 12]) {
      const age = (tick + delay) % 24;
      const [zx, zy] = [left + 6 + Math.round(age / 5), top - 3 - Math.round(age / 2)];
      frame.rect(zx, zy, 3, 1, pale);
      frame.set(zx + 1, zy + 1, pale);
      frame.rect(zx, zy + 2, 3, 1, pale);
    }
  }
}

/* -------------------------------------------------- the rest of the garden */

const POST = rgb("#2a2740");
const GLASS_DAY = rgb("#f2f0c9");
const GLASS_NIGHT = rgb("#ffd27a");

/**
 * A porch lamp, which is what the thing is named after.
 *
 * By day it is a post with a pale lantern on it. At night the lantern is lit
 * and the air around it is too: a round patch of every other pixel, tinted
 * warm, breathing in and out by a pixel.
 */
export function paintLamp(frame: Frame, x: number, base: number, night: boolean, tick: number): void {
  const top = base - 26;
  if (night) {
    const reach = 11 + (Math.floor(tick / 8) % 2);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > reach) continue;
        if (d < reach * 0.55 || (dx + dy) % 2 === 0) frame.blend(x + dx, top + 3 + dy, GLASS_NIGHT, d < reach * 0.55 ? 0.34 : 0.22);
      }
    }
  }
  frame.rect(x, top + 6, 1, base - top - 6, POST);
  frame.rect(x - 1, base - 1, 3, 1, POST);
  // The lantern: a cap, the glass, and a foot.
  frame.rect(x - 3, top - 1, 7, 1, POST);
  frame.rect(x - 1, top - 2, 3, 1, POST);
  frame.rect(x - 2, top, 5, 5, night ? GLASS_NIGHT : GLASS_DAY);
  frame.rect(x - 2, top + 5, 5, 1, POST);
  frame.rect(x - 3, top, 1, 5, POST);
  frame.rect(x + 3, top, 1, 5, POST);
  if (night) frame.rect(x - 1, top + 1, 3, 3, [255, 244, 200]);
}

/** A mug, with steam coming off it in two alternating wisps. */
export function paintMug(frame: Frame, x: number, y: number, tick: number): void {
  const [cup, coffee, edge] = [rgb("#f2f0c9"), rgb("#6e3a20"), rgb("#1d1a2b")];
  frame.rect(x, y, 6, 6, cup);
  frame.rect(x, y, 6, 1, coffee);
  frame.rect(x, y + 6, 6, 1, edge);
  frame.rect(x + 6, y + 1, 2, 1, cup);
  frame.set(x + 7, y + 2, cup);
  frame.rect(x + 6, y + 3, 2, 1, cup);
  const pale: RGB = [242, 240, 201];
  const phase = Math.floor(tick / 4) % 4;
  frame.blend(x + 1 + (phase % 2), y - 2 - phase, pale, 0.8);
  frame.blend(x + 4 - (phase % 2), y - 3 - ((phase + 2) % 4), pale, 0.6);
}

/** Butterflies: a body and two wings that are up one frame and out the next. */
export function paintButterflies(frame: Frame, land: Land, tick: number): void {
  for (let i = 0; i < 3; i++) {
    const x = Math.round(frame.w * (0.12 + i * 0.13) + Math.sin(tick / (17 + i * 4) + i * 2) * 14);
    const y = Math.round(land.groundY + 8 + i * 6 + Math.cos(tick / (11 + i * 3) + i) * 5);
    const wing = NOTE_COLOURS[(i * 2) % NOTE_COLOURS.length];
    const up = (tick + i * 2) % 4 < 2;
    frame.set(x, y, [29, 26, 43]);
    frame.set(x - 1, up ? y - 1 : y, wing);
    frame.set(x + 1, up ? y - 1 : y, wing);
  }
}

/** Two birds, crossing the sky every so often, and gone again. */
export function paintBirds(frame: Frame, land: Land, tick: number): void {
  const span = frame.w + 260;
  const lead = ((tick * 0.9) % span) - 20;
  const dark = mix(land.colours.sky[0], [29, 26, 43], 0.6);
  for (const [dx, dy] of [[0, 0], [-9, 4]]) {
    const x = Math.round(lead + dx);
    const y = Math.round(land.groundY * 0.2 + dy + Math.sin(tick / 9) * 1.5);
    const down = Math.floor(tick / 3) % 2 === 0;
    frame.set(x, down ? y + 1 : y, dark);
    frame.set(x + 1, down ? y : y + 1, dark);
    frame.set(x + 2, down ? y + 1 : y, dark);
  }
}

/** A few stars at a time grow four points, and then are single pixels again. */
export function paintTwinkle(frame: Frame, land: Land, tick: number): void {
  const beat = Math.floor(tick / 4);
  land.stars.forEach(([x, y], i) => {
    if ((i * 7 + beat) % 17 !== 0) return;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) frame.blend(x + dx, y + dy, land.colours.star, 0.55);
  });
}
