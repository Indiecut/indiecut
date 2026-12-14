import {
  applyChoke,
  applyKeyedSpill,
  colorKeyDistance,
  keyAlphaFromDistance,
  resolveRemoveBgColor,
} from "../../compositor/removeBgColor";
import { DEFAULT_REMOVE_BG_COLOR } from "../../project/removeBgDefaults";
import { toUint8Array } from "../../media/bytes";

/** Key an RGBA buffer of known size; optionally tight-crop to opaque bbox. */
export function keyRgbaBuffer(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts?: { tightCrop?: boolean },
): { rgba: Uint8ClampedArray; width: number; height: number } {
  const c = resolveRemoveBgColor(DEFAULT_REMOVE_BG_COLOR);
  const [kr, kg, kb] = c.keyColor;
  const spill = Math.min(1, Math.max(0, c.spill));
  const choke = Math.min(1, Math.max(0, c.choke));
  const out = new Uint8ClampedArray(rgba);

  for (let i = 0; i < out.length; i += 4) {
    let r = out[i]!;
    let g = out[i + 1]!;
    let b = out[i + 2]!;
    const a = out[i + 3]!;
    if (a < 1) {
      out[i + 3] = 0;
      continue;
    }
    const dist = colorKeyDistance(r, g, b, kr, kg, kb);
    let keyA = keyAlphaFromDistance(dist, c.tolerance, c.softness);
    keyA = applyChoke(keyA, choke);
    if (spill > 1e-4 && keyA > 0 && keyA < 0.98) {
      const rgb = { r, g, b };
      applyKeyedSpill(rgb, keyA, kr, kg, kb, spill);
      r = rgb.r;
      g = rgb.g;
      b = rgb.b;
      out[i] = r;
      out[i + 1] = g;
      out[i + 2] = b;
    }
    out[i + 3] = Math.round(a * keyA);
  }

  if (!opts?.tightCrop) {
    return { rgba: out, width, height };
  }

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = out[(y * width + x) * 4 + 3]!;
      if (a < 8) continue;
      found = true;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (!found) {
    return { rgba: out, width, height };
  }

  const pad = 2;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width, maxX + 1 + pad);
  const y1 = Math.min(height, maxY + 1 + pad);
  const tw = Math.max(1, x1 - x0);
  const th = Math.max(1, y1 - y0);
  const cropped = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const si = ((y0 + y) * width + (x0 + x)) * 4;
      const di = (y * tw + x) * 4;
      cropped[di] = out[si]!;
      cropped[di + 1] = out[si + 1]!;
      cropped[di + 2] = out[si + 2]!;
      cropped[di + 3] = out[si + 3]!;
    }
  }
  return { rgba: cropped, width: tw, height: th };
}

/** Encode RGBA (with alpha) to PNG. */
export async function encodeRgbaPngAlpha(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Promise<ArrayBuffer> {
  if (typeof OffscreenCanvas === "undefined") {
    throw new Error("OffscreenCanvas unavailable — cannot encode sticker PNG");
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(rgba);
  ctx.putImageData(imageData, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/png" });
  return blob.arrayBuffer();
}

async function decodeToRgba(
  bytes: ArrayBuffer,
  mimeType: string,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  if (typeof createImageBitmap === "undefined") {
    throw new Error("createImageBitmap unavailable — cannot bake sticker alpha");
  }
  const blob = new Blob([bytes], { type: mimeType || "image/png" });
  const bitmap = await createImageBitmap(blob);
  try {
    if (typeof OffscreenCanvas === "undefined") {
      throw new Error("OffscreenCanvas unavailable — cannot bake sticker alpha");
    }
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    ctx.drawImage(bitmap, 0, 0);
    const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return {
      data: imageData.data,
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Gemini greenscreen still → transparent PNG bytes (baked chroma, no clip remove-bg).
 */
export async function bakeGreenScreenImageToPng(opts: {
  bytes: ArrayBuffer;
  mimeType: string;
  tightCrop?: boolean;
}): Promise<{ bytes: ArrayBuffer; mimeType: "image/png"; width: number; height: number }> {
  const decoded = await decodeToRgba(opts.bytes, opts.mimeType);
  const keyed = keyRgbaBuffer(decoded.data, decoded.width, decoded.height, {
    tightCrop: opts.tightCrop !== false,
  });
  const png = await encodeRgbaPngAlpha(keyed.rgba, keyed.width, keyed.height);
  return {
    bytes: png,
    mimeType: "image/png",
    width: keyed.width,
    height: keyed.height,
  };
}

export function bakedPngAsUint8(bytes: ArrayBuffer): Uint8Array {
  return toUint8Array(bytes);
}
