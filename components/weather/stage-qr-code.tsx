"use client";

import { useMemo } from "react";
import QRCode from "qrcode";

interface StageQrCodeProps {
  url: string;
  size?: number;
}

export function StageQrCode({ url, size = 148 }: StageQrCodeProps) {
  const { modulesCount, pathD } = useMemo(() => {
    const qr = QRCode.create(url, { errorCorrectionLevel: "M" });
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

  const quietZone = 2;
  const viewBoxSize = modulesCount + quietZone * 2;
  const displayHost = url.replace(/^https?:\/\//, "");

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div
        className="border border-[#ffe29b]/80 bg-[#ffd275] p-1.5 shadow-[0_0_32px_rgba(255,184,68,0.36)]"
        style={{ width: size + 12, height: size + 12 }}
      >
        <svg
          width={size}
          height={size}
          viewBox={`-${quietZone} -${quietZone} ${viewBoxSize} ${viewBoxSize}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`Scan to join London weather battle at ${url}`}
        >
          <rect
            x={-quietZone}
            y={-quietZone}
            width={viewBoxSize}
            height={viewBoxSize}
            fill="#ffd275"
          />
          <path d={pathD} fill="#060402" />
        </svg>
      </div>
      <p className="font-mono-label text-[10px] uppercase tracking-[0.16em] text-[#ffe19c] drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)]">
        SCAN TO CAST · STAGE SYNC
      </p>
      <p className="font-mono-label text-[9px] tracking-[0.06em] text-[#ffcf70]/70 drop-shadow-[0_1px_6px_rgba(0,0,0,0.95)]">
        {displayHost}
      </p>
    </div>
  );
}
