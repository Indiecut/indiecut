/**
 * Font family metadata without bundled file URLs.
 * Safe to import from Node tests and canvas utils.
 */

export type TextFontFamily = {
  id: string;
  /** CSS family name registered with FontFace (bundled) or stack head. */
  family: string;
  /** Value stored on clip.text.fontFamily */
  stack: string;
  label: string;
  system?: boolean;
};

export const TEXT_FONT_FAMILIES: TextFontFamily[] = [
  {
    id: "system-ui",
    family: "system-ui",
    stack: "system-ui, sans-serif",
    label: "System UI",
    system: true,
  },
  {
    id: "georgia",
    family: "Georgia",
    stack: "Georgia, serif",
    label: "Georgia",
    system: true,
  },
  {
    id: "menlo",
    family: "Menlo",
    stack: "Menlo, monospace",
    label: "Menlo",
    system: true,
  },
  {
    id: "helvetica",
    family: "Helvetica Neue",
    stack: "Helvetica Neue, Helvetica, Arial, sans-serif",
    label: "Helvetica Neue",
    system: true,
  },
  {
    id: "inter",
    family: "Inter",
    stack: "Inter, sans-serif",
    label: "Inter (Modern Sans)",
  },
  {
    id: "bangers",
    family: "Bangers",
    stack: "Bangers, system-ui, sans-serif",
    label: "Bangers (Comic Burst)",
  },
  {
    id: "fredoka",
    family: "Fredoka",
    stack: "Fredoka, system-ui, sans-serif",
    label: "Fredoka (Bubble Round)",
  },
  {
    id: "anton",
    family: "Anton",
    stack: "Anton, system-ui, sans-serif",
    label: "Anton (Bold Impact)",
  },
  {
    id: "permanent-marker",
    family: "Permanent Marker",
    stack: "Permanent Marker, system-ui, sans-serif",
    label: "Permanent Marker (Street)",
  },
  {
    id: "comic-neue",
    family: "Comic Neue",
    stack: "Comic Neue, system-ui, sans-serif",
    label: "Comic Neue (Dialog)",
  },
  {
    id: "montserrat",
    family: "Montserrat",
    stack: "Montserrat, system-ui, sans-serif",
    label: "Montserrat (Trending)",
  },
  {
    id: "rubik-mono-one",
    family: "Rubik Mono One",
    stack: "Rubik Mono One, system-ui, sans-serif",
    label: "Rubik Mono One (Chunky)",
  },
  {
    id: "pacifico",
    family: "Pacifico",
    stack: "Pacifico, system-ui, sans-serif",
    label: "Pacifico (Brush Script)",
  },
  {
    id: "press-start-2p",
    family: "Press Start 2P",
    stack: "Press Start 2P, system-ui, monospace",
    label: "Press Start 2P (Pixel)",
  },
  {
    id: "playfair-display",
    family: "Playfair Display",
    stack: "Playfair Display, Georgia, serif",
    label: "Playfair Display (Editorial)",
  },
  {
    id: "space-grotesk",
    family: "Space Grotesk",
    stack: "Space Grotesk, system-ui, sans-serif",
    label: "Space Grotesk (Tech)",
  },
];

export function findFontFamily(stack: string | undefined): TextFontFamily | undefined {
  if (!stack) return TEXT_FONT_FAMILIES[0];
  return (
    TEXT_FONT_FAMILIES.find((f) => f.stack === stack) ||
    TEXT_FONT_FAMILIES.find((f) => f.family === stack) ||
    TEXT_FONT_FAMILIES.find((f) => f.id === stack) ||
    TEXT_FONT_FAMILIES.find((f) => stack.startsWith(f.family))
  );
}
