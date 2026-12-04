import type { Metadata } from "next";

import { StudioClient } from "./StudioClient";

export const metadata: Metadata = {
  title: "Studio | Porchlight",
  description:
    "A live, playable instrument. Pick a mood, move the faders, and hear exactly what the rendered file will contain.",
};

export default function StudioPage() {
  return <StudioClient />;
}
