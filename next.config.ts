
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Only this site may supply scripts, styles, images and connections.
 * 'unsafe-inline' stays because Next.js puts small inline scripts in every
 * page; removing it needs a nonce, which would stop all static rendering.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws:" : ""}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  // tesseract.js spawns its worker from paths resolved inside its own package;
  // bundling it into .next/server breaks those paths (worker never starts).
  serverExternalPackages: ["tesseract.js"],
  images: {
    // Only the site's own pictures are resized; no other address can be proxied.
    localPatterns: [
      { pathname: "/images/**", search: "" },
      { pathname: "/screenshots/**", search: "" },
    ],
  },
  // The bottom-left indicator overlaps the app's sidebar footer
  // (blocking Log out in dev); error overlays still surface.
  devIndicators: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          // Browsers ignore this over plain http, so local development is unaffected.
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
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