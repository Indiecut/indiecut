/**
 * Resolve which project mediaIds a canvas program may request via utils.getImage.
 * Sources: params.mediaId / params.mediaIds, plus string literals in getImage("…").
 */

const GET_IMAGE_LITERAL_RE =
  /utils\.getImage\s*\(\s*(['"])([^'"]+)\1\s*\)/g;

export function collectCanvasImageMediaIds(
  code: string,
  params?: Record<string, string | number | boolean> | null,
): string[] {
  const ids = new Set<string>();

  if (params) {
    const single = params.mediaId;
    if (typeof single === "string" && single.trim()) {
      ids.add(single.trim());
    }
    const many = params.mediaIds;
    if (typeof many === "string" && many.trim()) {
      for (const part of many.split(/[,;\s]+/)) {
        const id = part.trim();
        if (id) ids.add(id);
      }
    }
  }

  if (code) {
    GET_IMAGE_LITERAL_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = GET_IMAGE_LITERAL_RE.exec(code)) !== null) {
      const id = match[2]?.trim();
      if (id) ids.add(id);
    }
  }

  return [...ids];
}

/** Clip-local / media source time for sampling video stills into getImage. */
export function resolveCanvasImageSourceMs(
  params: Record<string, string | number | boolean> | null | undefined,
  fallbackLocalMs: number,
): number {
  const raw = params?.mediaAtMs;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return Math.max(0, raw);
  }
  if (typeof raw === "string" && raw.trim()) {
    const n = Number(raw);
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return Math.max(0, fallbackLocalMs);
}
