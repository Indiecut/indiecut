/** Collect media ids a Three.js program may request via utils.getImage / getModel. */

const GET_IMAGE_LITERAL_RE =
  /utils\.getImage\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
const GET_MODEL_LITERAL_RE =
  /utils\.getModel\s*\(\s*(['"])([^'"]+)\1\s*\)/g;

function collectLiterals(code: string, re: RegExp): string[] {
  const ids: string[] = [];
  if (!code) return ids;
  re.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    const id = match[2]?.trim();
    if (id) ids.push(id);
  }
  return ids;
}

function collectParamIds(
  params: Record<string, string | number | boolean> | null | undefined,
  keys: string[],
): string[] {
  const ids: string[] = [];
  if (!params) return ids;
  for (const key of keys) {
    const raw = params[key];
    if (typeof raw !== "string" || !raw.trim()) continue;
    if (key.endsWith("Ids") || key === "mediaIds" || key === "modelIds") {
      for (const part of raw.split(/[,;\s]+/)) {
        const id = part.trim();
        if (id) ids.push(id);
      }
    } else {
      ids.push(raw.trim());
    }
  }
  return ids;
}

export function collectThreeImageMediaIds(
  code: string,
  params?: Record<string, string | number | boolean> | null,
): string[] {
  return [
    ...new Set([
      ...collectParamIds(params, ["mediaId", "mediaIds"]),
      ...collectLiterals(code, GET_IMAGE_LITERAL_RE),
    ]),
  ];
}

export function collectThreeModelMediaIds(
  code: string,
  params?: Record<string, string | number | boolean> | null,
): string[] {
  return [
    ...new Set([
      ...collectParamIds(params, ["modelId", "modelIds"]),
      ...collectLiterals(code, GET_MODEL_LITERAL_RE),
    ]),
  ];
}

export function collectThreeMediaIds(
  code: string,
  params?: Record<string, string | number | boolean> | null,
): string[] {
  return [
    ...new Set([
      ...collectThreeImageMediaIds(code, params),
      ...collectThreeModelMediaIds(code, params),
    ]),
  ];
}
