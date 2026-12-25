"use client";

import { useMemo } from "react";
import QRCode from "qrcode";

interface StageQrCodeProps {
  url: string;
  /** Always visible when true (e.g. explicit Stage mode) */
  visible: boolean;
  /** Visible on desktop/projector screens (md+) by default */
  desktopDefault?: boolean;
  /** Optional custom caption beneath the QR code */
  caption?: string;
}

export function StageQrCode({
  url,
  visible,
  desktopDefault = false,
  caption = "Scan · Pick weather · Tap sky",
}: StageQrCodeProps) {
  const { modulesCount, pathD } = useMemo(() => {
    const qr = QRCode.create(url, { errorCorrectionLevel: "L" });
    const count = qr.modules.size;
    const data = qr.modules.data;
    const parts: string[] = [];

    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (data[y * count + x]) {
          parts.push(`M${x},${y}h1v1h-1z`);
        }
      }
    }

    return {
      modulesCount: count,
      pathD: parts.join(""),
    };
  }, [url]);

  // 4-module quiet zone, warm cream-amber #ffebc0 background, deep black #070300 modules
  const quietZone = 4;
  const viewBoxSize = modulesCount + quietZone * 2;

  const visibilityClass = visible
    ? "flex opacity-100 pointer-events-auto translate-y-0"
    : desktopDefault
      ? "hidden md:flex opacity-100 pointer-events-auto translate-y-0"
      : "hidden opacity-0 pointer-events-none translate-y-2.5";

  return (
    <div
      className={`fixed right-6 bottom-16 sm:right-9 sm:bottom-16 flex-col items-end gap-1.5 z-20 transition-all duration-350 ${visibilityClass}`}
    >
      <div className="rounded-sm bg-[#ffebc0] shadow-[0_0_40px_rgba(255,166,32,0.42)] ring-1 ring-[#ffb838]/60 overflow-hidden">
        <svg
          width="156"
          height="156"
          viewBox={`-${quietZone} -${quietZone} ${viewBoxSize} ${viewBoxSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`Scan to join London Weather at ${url}`}
        >
          <rect
            x={-quietZone}
            y={-quietZone}
            width={viewBoxSize}
            height={viewBoxSize}
            fill="#ffebc0"
          />
          <path d={pathD} fill="#070300" />
        </svg>
      </div>
      <div className="mono-bulletin text-[10px] uppercase tracking-[0.2em] text-[#ffe4ab]/90 amber-subtle text-right">
        {caption}
      </div>
    </div>
  );
}
