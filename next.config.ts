
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
  // The bottom-left indicator overlaps the app's sidebar footer
  // (blocking Log out in dev); error overlays still surface.
  devIndicators: false,
};

export default nextConfig;