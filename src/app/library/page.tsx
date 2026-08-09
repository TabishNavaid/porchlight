import type { Metadata } from "next";

import { LibraryClient } from "./LibraryClient";

export const metadata: Metadata = {
  title: "Library — Porchlight",
  description:
    "Every track you have rendered, with its measured loudness, and a way to render it again at a different length.",
};

export default function LibraryPage() {
  return <LibraryClient />;
}
