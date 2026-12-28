"use client";

import { QRCodeSVG } from "qrcode.react";

export default function QRCode({
  value,
  size = 200,
  level = "M",
  className = "",
}: {
  value: string;
  size?: number;
  level?: "L" | "M" | "Q" | "H";
  className?: string;
}) {
  return (
    <div
      className={`inline-flex items-center justify-center rounded-card border border-ink/10 bg-white p-2 ${className}`}
      title={value}
    >
      <QRCodeSVG value={value} size={size} level={level} />
    </div>
  );
}
