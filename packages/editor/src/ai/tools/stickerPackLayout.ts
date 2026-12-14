import { DEFAULT_REMOVE_BG_KEY_COLOR } from "../../project/removeBgDefaults";
import { STICKER_GREEN_HEX } from "./stickerGreenScreen";

export type StickerPackMode = "icons" | "variants";

export type StickerPackLayout = {
  cols: number;
  rows: number;
  aspectRatio: string;
  /** Total cells in the grid (cols * rows); may exceed itemCount. */
  cellCount: number;
};

export const STICKER_PACK_ICONS_MIN = 2;
export const STICKER_PACK_ICONS_MAX = 9;
export const STICKER_PACK_VARIANTS_MIN = 2;
export const STICKER_PACK_VARIANTS_MAX = 3;

const GREEN_BG = `Solid flat background exactly ${STICKER_GREEN_HEX} (RGB ${DEFAULT_REMOVE_BG_KEY_COLOR.join(",")}) — no gradients, shadows, reflections, or props on the background.`;

/**
 * Resolve fixed grid + Gemini aspect for a sticker pack sheet.
 * Extra empty cells (when count does not fill the grid) stay solid green.
 */
export function resolveStickerPackLayout(
  mode: StickerPackMode,
  itemCount: number,
): StickerPackLayout {
  if (mode === "variants") {
    if (itemCount === 2) {
      return { cols: 2, rows: 1, aspectRatio: "3:2", cellCount: 2 };
    }
    if (itemCount === 3) {
      return { cols: 3, rows: 1, aspectRatio: "16:9", cellCount: 3 };
    }
    throw new Error(
      `variants mode requires ${STICKER_PACK_VARIANTS_MIN}–${STICKER_PACK_VARIANTS_MAX} items`,
    );
  }

  if (itemCount < STICKER_PACK_ICONS_MIN || itemCount > STICKER_PACK_ICONS_MAX) {
    throw new Error(
      `icons mode requires ${STICKER_PACK_ICONS_MIN}–${STICKER_PACK_ICONS_MAX} items`,
    );
  }

  if (itemCount <= 3) {
    return {
      cols: itemCount,
      rows: 1,
      aspectRatio: itemCount === 2 ? "3:2" : "16:9",
      cellCount: itemCount,
    };
  }
  if (itemCount === 4) {
    return { cols: 2, rows: 2, aspectRatio: "1:1", cellCount: 4 };
  }
  if (itemCount <= 6) {
    return { cols: 3, rows: 2, aspectRatio: "3:2", cellCount: 6 };
  }
  return { cols: 3, rows: 3, aspectRatio: "1:1", cellCount: 9 };
}

/** Infer mode when the agent omits it (defaults to icons). */
export function inferStickerPackMode(
  _itemCount: number,
  mode?: unknown,
): StickerPackMode {
  if (mode === "variants" || mode === "icons") return mode;
  return "icons";
}

export function normalizeStickerPackItems(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (trimmed) out.push(trimmed);
  }
  return out;
}

export function validateStickerPackItems(
  mode: StickerPackMode,
  items: string[],
): { ok: true } | { ok: false; message: string } {
  if (items.length === 0) {
    return { ok: false, message: "items must be a non-empty string array" };
  }
  if (mode === "variants") {
    if (
      items.length < STICKER_PACK_VARIANTS_MIN ||
      items.length > STICKER_PACK_VARIANTS_MAX
    ) {
      return {
        ok: false,
        message: `variants mode requires ${STICKER_PACK_VARIANTS_MIN}–${STICKER_PACK_VARIANTS_MAX} items (got ${items.length})`,
      };
    }
  } else if (
    items.length < STICKER_PACK_ICONS_MIN ||
    items.length > STICKER_PACK_ICONS_MAX
  ) {
    return {
      ok: false,
      message: `icons mode requires ${STICKER_PACK_ICONS_MIN}–${STICKER_PACK_ICONS_MAX} items (got ${items.length})`,
    };
  }
  return { ok: true };
}

/** Build a single Gemini prompt for a greenscreen sticker pack sheet. */
export function withStickerPackGreenScreen(opts: {
  mode: StickerPackMode;
  items: string[];
  style?: string;
  layout?: StickerPackLayout;
}): string {
  const items = opts.items.map((s) => s.trim()).filter(Boolean);
  const layout =
    opts.layout ?? resolveStickerPackLayout(opts.mode, items.length);
  const style =
    typeof opts.style === "string" && opts.style.trim()
      ? opts.style.trim()
      : undefined;

  const cellLines = items.map((label, i) => `Cell ${i + 1}: ${label}`);
  const emptyCells = layout.cellCount - items.length;
  if (emptyCells > 0) {
    cellLines.push(
      `Cells ${items.length + 1}–${layout.cellCount}: leave empty (solid green only).`,
    );
  }

  const identity =
    opts.mode === "variants"
      ? "All panels show the SAME person/object identity (same face, wardrobe, proportions) — only expression, pose, or angle differs as listed."
      : "Each cell is a distinct small supporting icon/prop — not a hero scene or detailed portrait.";

  const styleLine = style
    ? `Shared style for all cells: ${style}.`
    : opts.mode === "icons"
      ? "Shared style: flat explainer icon look, bold simple shapes, limited palette, consistent line weight across cells."
      : "Shared style: consistent lighting and rendering across all variant panels.";

  return [
    `Sticker pack sheet: equal ${layout.cols}×${layout.rows} grid of panels.`,
    `Thick solid green gutters between cells (at least 4% of the short side) — subjects must NOT touch each other or the gutters.`,
    GREEN_BG,
    identity,
    styleLine,
    `One subject per occupied cell, centered in that cell, fully inside the cell with margin.`,
    `No text overlays, watermarks, cell numbers drawn on the image, or photo backgrounds.`,
    `Crisp silhouettes suitable for chroma key.`,
    `Panel contents:`,
    ...cellLines,
  ].join(" ");
}
