"use client";

import { useEffect } from "react";

export default function PwaRegister() {
  useEffect(() => {
    // The service worker is production-only so dev/e2e never cache pages.
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .catch(() => {});
  }, []);

  return null;
}
