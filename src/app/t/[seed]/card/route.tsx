import { ImageResponse } from "next/og";

import { sigilSvg, sigilTint } from "@/components/SeedSigil";
import { PACK_INDEX } from "@/content/pack-index";
import { parseSeed, seedToHex } from "@/engine/rng";
import { trackName } from "@/lib/track-name";
import { worldFor } from "@/worlds";

/**
 * The picture a shared track link previews with.
 *
 * Drawn from the same `sigil` the page draws, through `sigilSvg`, so the image
 * somebody sees in a message is the mark they see when they open it. A static
 * asset would be one picture for four billion tracks, which is the opposite of
 * what this product is.
 *
 * A route rather than the `opengraph-image` file convention, because that
 * convention's generated URL carries the path and drops the query, and the
 * style in the query is what decides the mark's colour. Without it a shared
 * Felt Piano link previewed in Chillhop's tint.
 *
 * The type is the renderer's own face rather than the app's display face. A
 * font for this would have to be a TTF or WOFF committed to the repository and
 * read at request time, because `next/font` self-hosts a WOFF2 under a hashed
 * name this route has no way to ask for. A hundred kilobytes of binary for a
 * preview image is not worth it while the mark and the ground carry the
 * identity.
 *
 * The palette is the day theme's, fixed: the cream of the page's boxes and
 * their dark ink. A card is pasted into somebody else's client and
 * has no idea what theme they are reading in, so it commits to one rather than
 * guessing. The mark sits on a record, in the tint chosen for a dark ground,
 * and the record's edge takes the colour of the world the track plays in.
 */

const WIDTH = 1200;
const HEIGHT = 630;

const PAPER = "#f2f0c9";
const INK = "#1d1a2b";
const INK_SOFT = "#3d3c37";
const POP = "#8f2416";
const DISC = "#15131f";

export async function GET(request: Request, ctx: RouteContext<"/t/[seed]/card">) {
  const { seed: raw } = await ctx.params;
  const seed = parseSeed(raw);
  const style = new URL(request.url).searchParams.get("style");
  const pack = PACK_INDEX.find((entry) => entry.id === style)
    ?? PACK_INDEX.find((entry) => entry.id === "chillhop")!;

  const tint = sigilTint(pack.id, seed);
  const mark = `data:image/svg+xml;utf8,${encodeURIComponent(sigilSvg(seed, tint, 250))}`;
  const { bloom } = worldFor(pack.id).night;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", alignItems: "center",
          gap: 72, padding: "0 88px", color: INK, background: PAPER,
        }}
      >
        <div
          style={{
            width: 380, height: 380, background: DISC,
            border: `10px solid ${bloom}`,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={mark} width={250} height={250} alt="" />
        </div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ fontSize: 26, letterSpacing: 6, color: POP, textTransform: "uppercase" }}>
            Porchlight
          </div>
          <div style={{ fontSize: 88, marginTop: 18, lineHeight: 1.05 }}>{trackName(seed)}</div>
          <div style={{ fontSize: 30, marginTop: 26, color: INK_SOFT }}>
            {`${seedToHex(seed).toUpperCase()} · ${pack.name}`}
          </div>
          <div style={{ fontSize: 26, marginTop: 34, color: INK_SOFT }}>
            Open the link and hear exactly this.
          </div>
        </div>
      </div>
    ),
    { width: WIDTH, height: HEIGHT },
  );
}
