import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RepLab — Training tracker",
    short_name: "RepLab",
    description:
      "Track strength training sessions and explore optional context like sleep, energy and caffeine with descriptive comparisons.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0c100f",
    theme_color: "#0c100f",
    categories: ["fitness", "health", "productivity"],
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
