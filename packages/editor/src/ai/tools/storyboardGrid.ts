/** Evenly spaced sample times over [startMs, endMs], inclusive endpoints when n >= 2. */
export function sampleStoryboardTimes(
  startMs: number,
  endMs: number,
  frames: number,
): number[] {
  const n = Math.max(1, Math.min(9, Math.round(frames)));
  if (n === 1) return [startMs];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = startMs + ((endMs - startMs) * i) / (n - 1);
    out.push(Math.round(t));
  }
  return out;
}

export function clampStoryboardFrameCount(frames: unknown): number {
  if (typeof frames !== "number" || !Number.isFinite(frames)) return 4;
  return Math.max(1, Math.min(9, Math.round(frames)));
}

/** Human-readable timestamp burned into storyboard tiles. */
export function formatStoryboardLabel(ms: number): string {
  const safe = Math.max(0, ms);
  if (safe < 1000) return `${Math.round(safe)}ms`;
  const sec = safe / 1000;
  return `${sec.toFixed(2)}s`;
}

export function storyboardGridLayout(frameCount: number): {
  cols: number;
  rows: number;
} {
  const n = Math.max(1, frameCount);
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  return { cols, rows };
}

export type StoryboardTile = {
  buffer: ArrayBuffer;
  width: number;
  height: number;
  timeMs: number;
};

/**
 * Stitch tiles into one JPEG contact sheet with timestamps in each tile corner.
 * Uses browser Canvas / createImageBitmap (renderer only).
 */
export async function stitchStoryboardGrid(
  tiles: StoryboardTile[],
  opts?: { maxWidth?: number; quality?: number },
): Promise<{
  buffer: ArrayBuffer;
  width: number;
  height: number;
  mimeType: "image/jpeg";
  cols: number;
  rows: number;
}> {
  if (tiles.length === 0) {
    throw new Error("No storyboard tiles to stitch");
  }

  const maxWidth = Math.max(
    64,
    Math.min(1024, Math.round(opts?.maxWidth ?? 640)),
  );
  const quality = Math.min(1, Math.max(0.1, opts?.quality ?? 0.7));
  const { cols, rows } = storyboardGridLayout(tiles.length);

  const bitmaps = await Promise.all(
    tiles.map((tile) =>
      createImageBitmap(
        new Blob([new Uint8Array(tile.buffer)], { type: "image/jpeg" }),
      ),
    ),
  );

  try {
    const tileAspect =
      bitmaps.reduce((sum, b) => sum + b.width / Math.max(1, b.height), 0) /
      bitmaps.length;
    const cellW = Math.floor(maxWidth / cols);
    const cellH = Math.max(1, Math.round(cellW / Math.max(0.01, tileAspect)));
    const width = cellW * cols;
    const height = cellH * rows;

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not create canvas for storyboard");

    ctx.fillStyle = "#0e1012";
    ctx.fillRect(0, 0, width, height);

    const fontPx = Math.max(10, Math.round(cellW * 0.06));
    ctx.font = `600 ${fontPx}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = "top";

    for (let i = 0; i < bitmaps.length; i++) {
      const bmp = bitmaps[i]!;
      const tile = tiles[i]!;
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = col * cellW;
      const y = row * cellH;

      const scale = Math.min(cellW / bmp.width, cellH / bmp.height);
      const dw = Math.round(bmp.width * scale);
      const dh = Math.round(bmp.height * scale);
      const dx = x + Math.floor((cellW - dw) / 2);
      const dy = y + Math.floor((cellH - dh) / 2);
      ctx.drawImage(bmp, dx, dy, dw, dh);

      const label = formatStoryboardLabel(tile.timeMs);
      const pad = Math.max(4, Math.round(fontPx * 0.35));
      const metrics = ctx.measureText(label);
      const boxW = Math.ceil(metrics.width) + pad * 2;
      const boxH = fontPx + pad * 2;
      ctx.fillStyle = "rgba(0,0,0,0.65)";
      ctx.fillRect(x + 4, y + 4, boxW, boxH);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, x + 4 + pad, y + 4 + pad);
    }

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error("JPEG encode failed"))),
        "image/jpeg",
        quality,
      );
    });
    const buffer = await blob.arrayBuffer();
    return { buffer, width, height, mimeType: "image/jpeg", cols, rows };
  } finally {
    for (const bmp of bitmaps) bmp.close();
  }
}
