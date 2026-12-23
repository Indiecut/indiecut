/**
 * One Three.js program, many isolated blocks.
 * Host runtime lives on `utils.block` / `utils.run`. Markers in the body
 * let agents inspect and patch a single block without rewriting the rest.
 */

export const MAX_THREE_BLOCK_LINES = 280;
export const MAX_THREE_SHARED_BLOCK_LINES = 240;
export const THREE_BLOCK_ID_RE = /^[A-Za-z][\w./-]*$/;
const SHARED_BLOCK_ID_RE =
  /^(math|camera|prelude|shared|lib|layout|wave|helpers?|utils?|projection|geom)([./_-]|$)/i;

const BLOCK_START_RE =
  /\/\*\s*@block\s+id=(["'])([A-Za-z][\w./-]*)\1\s*\*\//g;
const BLOCK_END_RE = /\/\*\s*@endblock\s*\*\//g;
const MANIFEST_RE = /\/\*\s*@ai-manifest\b[\s\S]*?\*\//g;
const BLOCK_CALL_RE =
  /utils\.block\s*\(\s*(["'])([A-Za-z][\w./-]*)\1\s*,\s*\[([^\]]*)\]/;
const RUN_RE = /utils\.run\s*\(\s*\[([^\]]*)\]\s*\)/;
const QUOTED_ID_RE = /(["'])([A-Za-z][\w./-]*)\1/g;

export type ThreeBlock = {
  id: string;
  hash: string;
  deps: string[];
  source: string;
  startLine: number;
  endLine: number;
  lineCount: number;
  summary: string;
  oversize: boolean;
  maxLines: number;
  shared: boolean;
};

export type ParsedThreeProgram = {
  legacy: boolean;
  blocks: ThreeBlock[];
  blockOrder: string[];
  code: string;
};

export type ThreeBlockPatch = {
  blockId: string;
  code: string;
  expectedHash?: string;
};

function hashString(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function hashThreeBlock(source: string): string {
  return hashString(source.trim());
}

function lineCount(source: string): number {
  if (!source) return 0;
  return source.split("\n").length;
}

function lineAt(code: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < code.length; i++) {
    if (code.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function parseQuotedIds(raw: string): string[] {
  const ids: string[] = [];
  QUOTED_ID_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = QUOTED_ID_RE.exec(raw)) !== null) {
    const id = match[2]?.trim();
    if (id) ids.push(id);
  }
  return ids;
}

export function isSharedThreeBlock(id: string, source: string): boolean {
  if (SHARED_BLOCK_ID_RE.test(id)) return true;
  if (/^(vars|lights|camera)([./_-]|$)/i.test(id)) return true;
  return !/\b(setup|update)\s*\(/.test(source);
}

export function maxLinesForThreeBlock(
  id: string,
  source: string,
  blockCount: number,
): number {
  if (blockCount === 1 && id === "main") return Number.POSITIVE_INFINITY;
  return isSharedThreeBlock(id, source)
    ? MAX_THREE_SHARED_BLOCK_LINES
    : MAX_THREE_BLOCK_LINES;
}

function summarizeBlock(source: string): string {
  for (const raw of source.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("//")) {
      return line.replace(/^\/\/\s?/, "").slice(0, 80);
    }
    return line.slice(0, 80);
  }
  return "";
}

function stripManifest(code: string): string {
  return code.replace(MANIFEST_RE, "").replace(/^\s+/, "");
}

function collectMarkers(
  code: string,
  re: RegExp,
): Array<{ index: number; end: number; id?: string }> {
  const out: Array<{ index: number; end: number; id?: string }> = [];
  re.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(code)) !== null) {
    out.push({
      index: match.index,
      end: match.index + match[0].length,
      id: match[2],
    });
  }
  return out;
}

function blockFromInner(
  id: string,
  source: string,
  startLine: number,
  endLine: number,
  blockCount: number,
): ThreeBlock {
  const call = BLOCK_CALL_RE.exec(source);
  const deps = call ? parseQuotedIds(call[3] ?? "") : [];
  const lines = lineCount(source);
  const maxLines = maxLinesForThreeBlock(id, source, blockCount);
  return {
    id,
    hash: hashThreeBlock(source),
    deps,
    source,
    startLine,
    endLine,
    lineCount: lines,
    summary: summarizeBlock(source),
    oversize: lines > maxLines,
    maxLines: Number.isFinite(maxLines) ? maxLines : lines,
    shared: isSharedThreeBlock(id, source),
  };
}

export function parseThreeBlocks(code: string): ParsedThreeProgram {
  const body = code ?? "";
  const starts = collectMarkers(body, BLOCK_START_RE);
  if (starts.length === 0) {
    const source = body.trim();
    return {
      legacy: true,
      code: body,
      blockOrder: source ? ["main"] : [],
      blocks: source
        ? [
            blockFromInner(
              "main",
              source,
              1,
              lineCount(body),
              1,
            ),
          ]
        : [],
    };
  }

  const ends = collectMarkers(body, BLOCK_END_RE);
  const blocks: ThreeBlock[] = [];
  const pairCount = Math.min(starts.length, ends.length);
  for (let i = 0; i < pairCount; i++) {
    const start = starts[i]!;
    const end = ends[i]!;
    const nextStart = starts[i + 1];
    if (end.index < start.end) continue;
    if (nextStart && end.index > nextStart.index) continue;
    const source = body.slice(start.end, end.index).trim();
    const id = start.id ?? "";
    blocks.push(
      blockFromInner(
        id,
        source,
        lineAt(body, start.index),
        lineAt(body, end.index),
        starts.length,
      ),
    );
  }

  const run = RUN_RE.exec(body);
  const blockOrder = run
    ? parseQuotedIds(run[1] ?? "")
    : blocks.map((b) => b.id);

  return { legacy: false, blocks, blockOrder, code: body };
}

export function lintThreeBlocks(code: string): string | null {
  const parsed = parseThreeBlocks(code);
  if (parsed.legacy) {
    return "three programs must be blocked with vars, lights, camera, and object blocks";
  }

  const starts = collectMarkers(code, BLOCK_START_RE);
  const ends = collectMarkers(code, BLOCK_END_RE);
  if (starts.length !== ends.length) {
    return "three blocks must use matching /* @block id=\"…\" */ and /* @endblock */ markers";
  }
  if (parsed.blocks.length !== starts.length) {
    return "three block markers are nested or out of order";
  }

  const ids = new Set<string>();
  for (const block of parsed.blocks) {
    if (!THREE_BLOCK_ID_RE.test(block.id)) {
      return `invalid three block id: ${block.id}`;
    }
    if (ids.has(block.id)) return `duplicate three block id: ${block.id}`;
    ids.add(block.id);
    const call = BLOCK_CALL_RE.exec(block.source);
    if (!call || call[2] !== block.id) {
      return `block ${block.id} must call utils.block("${block.id}", [...deps], factory)`;
    }
    if (block.oversize) {
      return `block ${block.id} exceeds ${block.maxLines} lines — split it`;
    }
  }

  for (const block of parsed.blocks) {
    for (const dep of block.deps) {
      if (!ids.has(dep)) {
        return `block ${block.id} depends on missing block ${dep}`;
      }
    }
  }

  if (!RUN_RE.test(code)) {
    return "blocked three programs must call utils.run([...block ids])";
  }
  for (const id of parsed.blockOrder) {
    if (!ids.has(id)) return `utils.run references missing block ${id}`;
  }
  for (const required of ["vars", "lights", "camera"]) {
    if (!ids.has(required)) {
      return `blocked three programs must include a ${required} block`;
    }
  }
  const objectBlocks = [...ids].filter((id) => !["vars", "lights", "camera"].includes(id));
  if (objectBlocks.length === 0) {
    return "blocked three programs must include at least one object block";
  }
  return null;
}

export function formatThreeBlock(id: string, inner: string): string {
  return `/* @block id="${id}" */\n${inner.trim()}\n/* @endblock */`;
}

export function formatBlockedThreeProgram(
  blocks: Array<{ id: string; source: string }>,
  order: string[],
): string {
  const parts = blocks.map((b) => formatThreeBlock(b.id, b.source));
  const runIds = order.map((id) => JSON.stringify(id)).join(", ");
  return `${parts.join("\n\n")}\n\nutils.run([${runIds}]);\n`;
}

function indentBlock(src: string, spaces: number): string {
  const pad = " ".repeat(spaces);
  return src
    .split("\n")
    .map((line) => (line.length ? pad + line : line))
    .join("\n");
}

/** Wrap a legacy body so later edits can target `main` and then split. */
export function wrapLegacyThreeCode(code: string): string {
  const parsed = parseThreeBlocks(code);
  if (!parsed.legacy) return stripManifest(code).trim() + "\n";
  const body = code.trim();
  if (!body) return code;
  return formatBlockedThreeProgram(
    [
      {
        id: "main",
        source: `utils.block("main", [], () => ({
  setup() {
${indentBlock(body, 4)}
  },
}));`,
      },
    ],
    ["main"],
  );
}

export function ensureBlockedThreeCode(code: string): string {
  const stripped = stripManifest(code).trim();
  const parsed = parseThreeBlocks(stripped);
  if (!parsed.legacy) return stripped.endsWith("\n") ? stripped : `${stripped}\n`;
  return wrapLegacyThreeCode(stripped);
}

function normalizeInner(blockId: string, raw: string): string {
  let inner = raw.trim();
  const wrapped = inner.match(
    /^\/\*\s*@block\s+id=(["'])([A-Za-z][\w./-]*)\1\s*\*\/\s*([\s\S]*?)\s*\/\*\s*@endblock\s*\*\/$/,
  );
  if (wrapped) {
    if (wrapped[2] !== blockId) {
      throw new Error(
        `patched block id ${wrapped[2]} does not match ${blockId}`,
      );
    }
    inner = wrapped[3]!.trim();
  }
  return inner;
}

function replaceRunOrder(code: string, order: string[]): string {
  const runIds = order.map((id) => JSON.stringify(id)).join(", ");
  if (RUN_RE.test(code)) {
    return code.replace(RUN_RE, `utils.run([${runIds}])`);
  }
  return `${code.trim()}\n\nutils.run([${runIds}]);\n`;
}

function findBlockSpan(
  code: string,
  blockId: string,
): { start: number; end: number } | null {
  const starts = collectMarkers(code, BLOCK_START_RE);
  const ends = collectMarkers(code, BLOCK_END_RE);
  for (let i = 0; i < starts.length; i++) {
    if (starts[i]?.id !== blockId) continue;
    const end = ends[i];
    if (!end) return null;
    return { start: starts[i]!.index, end: end.end };
  }
  return null;
}

export function applyThreeBlockPatch(
  code: string,
  patch: ThreeBlockPatch,
): { ok: true; code: string } | { ok: false; error: string } {
  const blockId = patch.blockId.trim();
  if (!THREE_BLOCK_ID_RE.test(blockId)) {
    return { ok: false, error: `invalid three block id: ${blockId}` };
  }

  let nextCode = code;
  let parsed = parseThreeBlocks(nextCode);
  if (parsed.legacy) {
    const incoming = patch.code.trim();
    const incomingParsed = parseThreeBlocks(incoming);
    if (!incomingParsed.legacy) {
      const lint = lintThreeBlocks(incoming);
      if (lint) return { ok: false, error: lint };
      return {
        ok: true,
        code: incoming.endsWith("\n") ? incoming : `${incoming}\n`,
      };
    }
    if (blockId !== "main") {
      nextCode = wrapLegacyThreeCode(nextCode);
      parsed = parseThreeBlocks(nextCode);
    } else {
      if (
        patch.expectedHash &&
        parsed.blocks[0] &&
        patch.expectedHash !== parsed.blocks[0].hash
      ) {
        return {
          ok: false,
          error: `stale hash for block main: expected ${parsed.blocks[0].hash}`,
        };
      }
      if (!incoming) return { ok: false, error: "block code is empty" };
      if (/utils\.block\s*\(/.test(incoming)) {
        nextCode = formatBlockedThreeProgram(
          [{ id: "main", source: incoming }],
          ["main"],
        );
        const lint = lintThreeBlocks(nextCode);
        if (lint) return { ok: false, error: lint };
        return { ok: true, code: nextCode };
      }
      return {
        ok: true,
        code: incoming.endsWith("\n") ? incoming : `${incoming}\n`,
      };
    }
  }

  const existing = parsed.blocks.find((b) => b.id === blockId);
  if (existing && patch.expectedHash && patch.expectedHash !== existing.hash) {
    return {
      ok: false,
      error: `stale hash for block ${blockId}: expected ${existing.hash}`,
    };
  }

  let inner: string;
  try {
    inner = normalizeInner(blockId, patch.code);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  if (!inner) return { ok: false, error: "block code is empty" };

  const formatted = formatThreeBlock(blockId, inner);
  if (existing) {
    const span = findBlockSpan(nextCode, blockId);
    if (!span) return { ok: false, error: `block ${blockId} markers missing` };
    nextCode = `${nextCode.slice(0, span.start)}${formatted}${nextCode.slice(span.end)}`;
  } else {
    const runMatch = RUN_RE.exec(nextCode);
    const insertAt = runMatch ? runMatch.index : nextCode.length;
    const before = nextCode.slice(0, insertAt).trimEnd();
    const after = nextCode.slice(insertAt).trimStart();
    nextCode = `${before}\n\n${formatted}\n\n${after}`;
    const order = parsed.blockOrder.includes(blockId)
      ? parsed.blockOrder
      : [...parsed.blockOrder, blockId];
    nextCode = replaceRunOrder(nextCode, order);
  }

  const lint = lintThreeBlocks(nextCode);
  if (lint) return { ok: false, error: lint };
  return { ok: true, code: nextCode.endsWith("\n") ? nextCode : `${nextCode}\n` };
}

export function removeThreeBlock(
  code: string,
  blockId: string,
  expectedHash?: string,
): { ok: true; code: string } | { ok: false; error: string } {
  let nextCode = code;
  let parsed = parseThreeBlocks(nextCode);
  if (parsed.legacy) {
    return { ok: false, error: "legacy three programs have no removable blocks" };
  }
  const existing = parsed.blocks.find((b) => b.id === blockId);
  if (!existing) return { ok: false, error: `unknown three block: ${blockId}` };
  if (expectedHash && expectedHash !== existing.hash) {
    return {
      ok: false,
      error: `stale hash for block ${blockId}: expected ${existing.hash}`,
    };
  }
  if (parsed.blocks.length <= 1) {
    return { ok: false, error: "cannot remove the last three block" };
  }
  const dependents = parsed.blocks.filter((b) => b.deps.includes(blockId));
  if (dependents.length > 0) {
    return {
      ok: false,
      error: `block ${blockId} is required by ${dependents.map((b) => b.id).join(", ")}`,
    };
  }
  const span = findBlockSpan(nextCode, blockId);
  if (!span) return { ok: false, error: `block ${blockId} markers missing` };
  nextCode = `${nextCode.slice(0, span.start)}${nextCode.slice(span.end)}`
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const order = parsed.blockOrder.filter((id) => id !== blockId);
  nextCode = replaceRunOrder(nextCode, order);
  const lint = lintThreeBlocks(nextCode);
  if (lint) return { ok: false, error: lint };
  return { ok: true, code: `${nextCode}\n` };
}

export function setThreeBlockOrder(
  code: string,
  order: string[],
): { ok: true; code: string } | { ok: false; error: string } {
  const parsed = parseThreeBlocks(code);
  if (parsed.legacy) {
    return { ok: false, error: "legacy three programs have no block order" };
  }
  const ids = new Set(parsed.blocks.map((b) => b.id));
  if (order.length === 0) {
    return { ok: false, error: "block order is empty" };
  }
  for (const id of order) {
    if (!ids.has(id)) return { ok: false, error: `unknown three block: ${id}` };
  }
  const next = replaceRunOrder(code, order);
  const lint = lintThreeBlocks(next);
  if (lint) return { ok: false, error: lint };
  return { ok: true, code: next.endsWith("\n") ? next : `${next}\n` };
}

export function inspectThreeBlock(
  code: string,
  blockId: string,
):
  | {
      ok: true;
      block: ThreeBlock;
      depBlocks: Array<Pick<ThreeBlock, "id" | "hash" | "summary" | "source">>;
    }
  | { ok: false; error: string } {
  const parsed = parseThreeBlocks(code);
  const block = parsed.blocks.find((b) => b.id === blockId);
  if (!block) return { ok: false, error: `unknown three block: ${blockId}` };
  const depBlocks = block.deps
    .map((id) => parsed.blocks.find((b) => b.id === id))
    .filter((b): b is ThreeBlock => Boolean(b))
    .map((b) => ({
      id: b.id,
      hash: b.hash,
      summary: b.summary,
      source: b.source,
    }));
  return { ok: true, block, depBlocks };
}

export function threeBlockManifest(code: string): {
  legacy: boolean;
  maxBlockLines: number;
  maxSharedBlockLines: number;
  blockOrder: string[];
  blocks: Array<Omit<ThreeBlock, "source">>;
} {
  const parsed = parseThreeBlocks(code);
  return {
    legacy: parsed.legacy,
    maxBlockLines: MAX_THREE_BLOCK_LINES,
    maxSharedBlockLines: MAX_THREE_SHARED_BLOCK_LINES,
    blockOrder: parsed.blockOrder,
    blocks: parsed.blocks.map(({ source: _source, ...rest }) => rest),
  };
}
