import type { Metadata } from "next";

import { RenderClient } from "./RenderClient";

export const metadata: Metadata = {
  title: "Render queue | Porchlight",
  description:
    "Queue up tracks and let them render to your output folder in the background, faster than realtime.",
};

export default function RenderPage() {
  return <RenderClient />;
}
