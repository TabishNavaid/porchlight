"use client";

/**
 * The landing page's first viewport: the engine, drawing itself.
 *
 * The mark on screen is the seed's sigil at large scale, and its rings are
 * driven by six bands of the track being generated behind it. The same seed
 * gives the same mark and the same music.
 *
 * Drawing happens on a canvas from an animation frame that writes pixels, never
 * through React. The only things that reach state are the status changes a
 * screen reader needs announced.
 */

import { useCallback, useEffect, useRef } from "react";

import { sigil, sigilTint, sigilTintLight } from "@/components/SeedSigil";
import { usePrefersReducedMotion } from "@/studio/useStudioEngine";

import { useHeroAudio, BAND_COUNT } from "./useHeroAudio";

/**
 * The two colours the canvas needs, read from the stylesheet rather than fixed.
 *
 * The mark is drawn in the seed's tint and the shade below it is the page
 * ground, and both of those change with the theme. Hard-coding them leaves the
 * light page with a grey smear where the shade should be and near-black text
 * over it at 1.0:1. Reading the custom properties keeps one source for the
 * palette and costs one `getComputedStyle` per resize.
 */
function readPalette(): { tint: string; ground: string } {
  if (typeof window === "undefined") {
    return { tint: sigilTint("late-library"), ground: "13, 10, 18" };
  }
  const style = getComputedStyle(document.documentElement);
  const paper = style.getPropertyValue("--paper").trim() || "#0d0a12";
  const base = sigilTint("late-library");
  const dark = document.documentElement.dataset.theme === "dark"
    || (!document.documentElement.dataset.theme
      && window.matchMedia("(prefers-color-scheme: dark)").matches);
  return {
    tint: dark ? base : sigilTintLight(base),
    ground: [1, 3, 5].map((i) => parseInt(paper.slice(i, i + 2), 16)).join(", "),
  };
}

/** Resting band levels, used to compose the still frame under reduced motion. */
const RESTING = new Float32Array([0.42, 0.34, 0.3, 0.24, 0.18, 0.12]);

function draw(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  /** Top of the text block, in canvas pixels. The mark lives above this. */
  contentTop: number,
  seed: number,
  bands: Float32Array,
  rotation: number,
  palette: { tint: string; ground: string },
) {
  ctx.clearRect(0, 0, width, height);
  const shape = sigil(seed);

  /*
   * The mark takes the room above the words, and its size comes from how much
   * room that is rather than from a fraction of the viewport.
   *
   * A viewport fraction does not survive a resize: bone text over lit gold
   * strokes measures 2.7:1, and at 1440 the headline is 726 pixels of Fraunces
   * reaching into where the outer ring would be. Deriving the placement from
   * the text's own box holds at every width and degrades the right way: on a
   * narrow screen the words take more height and the mark gets smaller.
   */
  const room = Math.max(80, contentTop);
  // Nodes sit outside the outer ring, so the ring cannot be as large as the
  // space. Sizing to the ring alone clips the top of the mark under the nav,
  // which reads as an overflow bug rather than as a deliberate bleed.
  const CLEARANCE = 1.28;
  const radius = Math.min(width * 0.3, room * 0.46) / CLEARANCE;
  const scale = radius / 50;
  const cx = width * (width < 900 ? 0.5 : 0.7);
  const cy = room * 0.5;

  let energy = 0;
  for (let b = 0; b < BAND_COUNT; b++) energy += bands[b];
  energy /= BAND_COUNT;

  // The lamp behind the mark, breathing with the whole mix.
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 62 * scale * (1.4 + energy));
  glow.addColorStop(0, `rgba(242, 206, 126, ${(0.1 + energy * 0.22).toFixed(3)})`);
  glow.addColorStop(0.45, `rgba(242, 206, 126, ${(0.03 + energy * 0.06).toFixed(3)})`);
  glow.addColorStop(1, "rgba(242, 206, 126, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.strokeStyle = palette.tint;
  ctx.fillStyle = palette.tint;
  ctx.lineCap = "round";

  shape.arcs.forEach((arc, i) => {
    // Outer rings take the low bands: the kick moves the biggest thing on the
    // page, which is what makes it read as one object rather than six meters.
    const band = bands[Math.min(BAND_COUNT - 1, i)];
    const r = (arc.r + band * 5.5) * scale;
    ctx.globalAlpha = Math.min(1, 0.34 + i * 0.1 + band * 0.5);
    ctx.lineWidth = arc.weight * scale * (1 + band * 0.7);
    ctx.beginPath();
    ctx.arc(0, 0, r, (arc.from * Math.PI) / 180, ((arc.from + arc.sweep) * Math.PI) / 180);
    ctx.stroke();

    if (arc.node) {
      const angle = ((arc.from + arc.sweep) * Math.PI) / 180;
      ctx.globalAlpha = Math.min(1, 0.55 + band * 0.45);
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * r, Math.sin(angle) * r, arc.weight * 0.9 * scale * (1 + band), 0, Math.PI * 2);
      ctx.fill();
    }
  });

  if (shape.spoke) {
    ctx.globalAlpha = 0.22 + bands[3] * 0.3;
    ctx.lineWidth = 1.6 * scale;
    ctx.beginPath();
    ctx.moveTo((shape.spoke.from[0] - 50) * scale, (shape.spoke.from[1] - 50) * scale);
    ctx.lineTo((shape.spoke.to[0] - 50) * scale, (shape.spoke.to[1] - 50) * scale);
    ctx.stroke();
  }

  // The centre takes the kick on its own, so there is one thing on the page
  // moving at the tempo.
  ctx.globalAlpha = 0.75 + bands[0] * 0.25;
  ctx.beginPath();
  ctx.arc(0, 0, shape.centre * scale * (1 + bands[0] * 1.1), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;

  // The room falls away from the lamp. On a narrow screen the mark and the
  // headline cannot avoid each other, and this is what keeps the text legible
  // when they meet, using the same light model rather than a panel behind the
  // words.
  const shade = ctx.createLinearGradient(0, height, width * 0.85, height * 0.2);
  shade.addColorStop(0, `rgba(${palette.ground}, 0.92)`);
  shade.addColorStop(0.45, `rgba(${palette.ground}, 0.55)`);
  shade.addColorStop(1, `rgba(${palette.ground}, 0)`);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, width, height);
}

export function HeroStage() {
  const reduced = usePrefersReducedMotion();
  const { bands, read, status, seed, unmute, mute, nextSeed } = useHeroAudio(!reduced);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const rotation = useRef(0);
  const velocity = useRef(0);
  const playing = status === "playing";
  const playingRef = useRef(playing);
  // Read once and kept, because the drawing loop runs sixty times a second and
  // `getComputedStyle` forces style resolution every time it is called.
  const palette = useRef({ tint: sigilTint("late-library"), ground: "13, 10, 18" });
  // The drawing loop reads this every frame and must not be a dependency of it,
  // or the loop would be torn down and rebuilt on every status change.
  useEffect(() => { playingRef.current = playing; }, [playing]);

  /**
   * Follow the theme, from both directions it can change.
   *
   * The toggle writes `data-theme` on the root element, and a visitor who has
   * made no choice follows the operating system, which can change under a
   * running tab. Watching only one of the two leaves the canvas painting the
   * previous theme's ground until the next resize.
   */
  useEffect(() => {
    const refresh = () => { palette.current = readPalette(); };
    refresh();
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      query.removeEventListener("change", refresh);
      observer.disconnect();
    };
  }, []);

  const resize = useCallback((canvas: HTMLCanvasElement) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: rect.width, height: rect.height };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let size = resize(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const onResize = () => { size = resize(canvas); };
    window.addEventListener("resize", onResize);

    const contentTop = () => {
      const content = contentRef.current;
      if (!content) return size.height * 0.6;
      return content.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
    };

    // Reduced motion gets a still frame of the mark at rest, drawn by the same
    // function from fixed band levels rather than the animation stopped at an
    // arbitrary point.
    if (reduced) {
      draw(ctx, size.width, size.height, contentTop(), seed, RESTING, 0, palette.current);
      return () => window.removeEventListener("resize", onResize);
    }

    let frame = 0;
    const loop = (now: number) => {
      read(now);
      // Eases toward a drift when the track is sounding and coasts down when it
      // is not, so the object has mass.
      const target = playingRef.current ? 0.00055 : 0.00018;
      velocity.current += (target - velocity.current) * 0.03;
      rotation.current += velocity.current;
      draw(ctx, size.width, size.height, contentTop(), seed, bands.current, rotation.current, palette.current);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [reduced, resize, read, bands, seed]);

  const label =
    status === "loading" ? "Working out a track…"
      : status === "playing" ? "Sounding"
        : "Generating, muted";

  return (
    <section className="relative isolate flex min-h-[86svh] flex-col justify-end overflow-hidden">
      <canvas
        ref={canvasRef}
        aria-hidden
        className="absolute inset-0 -z-10 h-full w-full"
      />

      <div ref={contentRef} className="mx-auto w-full max-w-6xl px-5 pb-10">
        <p className="font-mono text-xs uppercase tracking-[0.22em] text-lamp">
          Generative lofi · renders to disk
        </p>
        <h1 className="mt-5 max-w-[8ch] font-display text-display text-bone">
          Lofi you can keep.
        </h1>

        <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
          <button
            type="button"
            onClick={() => (playing ? mute() : void unmute())}
            aria-pressed={playing}
            className="flex min-h-[44px] min-w-[44px] items-center gap-3 rounded-full border border-edge-bright px-5 text-sm text-bone hover:border-lamp"
          >
            <span
              aria-hidden
              className={[
                "h-2.5 w-2.5 rounded-full",
                playing ? "bg-sage" : "bg-dim",
              ].join(" ")}
            />
            {playing ? "Sound on" : "Hear it"}
          </button>

          <button
            type="button"
            onClick={nextSeed}
            className="min-h-[44px] text-sm text-dim underline decoration-dotted underline-offset-4 hover:text-bone"
          >
            A different one
          </button>

          <p className="font-mono text-xs text-dim">
            <span aria-hidden>{label}</span>
            <span className="sr-only" role="status">
              {label}. This is a track being generated now, not a recording.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
}
