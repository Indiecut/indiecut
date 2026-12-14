import { useEffect, useState } from "react";
import { defaultCanvasParams } from "../canvas/compileCanvasCode";
import { rasterizeCanvasOverlay } from "../canvas/rasterizeCanvasOverlay";
import type { CanvasClipParams } from "../project/types";

export function CanvasThumb({
  code,
  params,
  durationMs,
}: {
  code: string;
  params: CanvasClipParams["params"];
  durationMs: number;
}) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    const raster = rasterizeCanvasOverlay({
      code,
      params: defaultCanvasParams(params),
      width: 320,
      height: 180,
      tSec: 0.4,
      durSec: Math.max(0.5, durationMs / 1000),
      localTSec: 0.4,
    });
    if (!raster) {
      setSrc(null);
      return;
    }
    void raster.canvas
      .convertToBlob({ type: "image/png" })
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => {
        if (!cancelled) setSrc(null);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [code, params, durationMs]);

  if (!src) {
    return (
      <div className="media-card__placeholder-thumb" aria-hidden>
        ▢
      </div>
    );
  }
  return <img src={src} alt="" draggable={false} />;
}
