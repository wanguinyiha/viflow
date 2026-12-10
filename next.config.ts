
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // tesseract.js spawns its worker from paths resolved inside its own package;
  // bundling it into .next/server breaks those paths (worker never starts).
  serverExternalPackages: ["tesseract.js"],
  images: {
    remotePatterns: [{ protocol: "https", hostname: "**" }],
  },
  // The bottom-left indicator overlaps the app's sidebar footer
  // (blocking Log out in dev); error overlays still surface.
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;