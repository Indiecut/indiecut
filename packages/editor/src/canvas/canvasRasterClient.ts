import type { CanvasClipParams } from "../project/types";
import type {
  CanvasRasterInbound,
  CanvasRasterOutbound,
} from "./canvasRasterWorker";
import { compileAndDryRun } from "./compileCanvasCode";

let worker: Worker | null = null;
let nextId = 1;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(
      new URL("./canvasRasterWorker.ts", import.meta.url),
      { type: "module" },
    );
  }
  return worker;
}

/**
 * Validate canvas overlay code (compile + dry-run).
 * Prefers dedicated worker; falls back to sync dry-run on main.
 */
export async function validateCanvasCode(
  code: string,
  params: CanvasClipParams["params"],
  timeoutMs = 4000,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const w = getWorker();
    const requestId = nextId++;
    return await new Promise((resolve) => {
      const timer = setTimeout(() => {
        w.removeEventListener("message", onMessage);
        resolve({ ok: false, error: "Canvas validate timed out" });
      }, timeoutMs);
      const onMessage = (event: MessageEvent<CanvasRasterOutbound>) => {
        const msg = event.data;
        if (!msg || msg.requestId !== requestId) return;
        clearTimeout(timer);
        w.removeEventListener("message", onMessage);
        if (msg.type === "validated") {
          resolve(
            msg.ok
              ? { ok: true }
              : { ok: false, error: msg.error ?? "validate failed" },
          );
          return;
        }
        if (msg.type === "failure") {
          resolve({ ok: false, error: msg.error });
        }
      };
      w.addEventListener("message", onMessage);
      const payload: CanvasRasterInbound = {
        type: "validate",
        requestId,
        code,
        params,
      };
      w.postMessage(payload);
    });
  } catch {
    const sync = compileAndDryRun(code, params);
    return sync.ok
      ? { ok: true }
      : { ok: false, error: sync.error };
  }
}
