import { useEditorStore } from "../store/editorStore";
import type { CanvasClipParams, Clip, Track } from "../project/types";
import { defaultCanvasParams } from "../canvas/compileCanvasCode";

type Props = {
  clip: Clip;
  track: Track;
};

export function CanvasClipPanel({ clip }: Props) {
  const updateClip = useEditorStore((s) => s.updateClip);
  const canvas = clip.canvas;
  if (!canvas) {
    return (
      <div className="inspector-empty">No canvas program on this clip.</div>
    );
  }

  const params = defaultCanvasParams(canvas.params);

  const patchParams = (partial: Partial<CanvasClipParams["params"]>) => {
    const next: CanvasClipParams["params"] = { ...params };
    for (const [key, value] of Object.entries(partial)) {
      if (value !== undefined) next[key] = value;
    }
    updateClip(clip.id, {
      canvas: {
        ...canvas,
        params: next,
      },
    });
  };

  return (
    <div className="canvas-clip-panel" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>Name</div>
        <div style={{ fontWeight: 600 }}>{canvas.name ?? "Canvas Overlay"}</div>
        {canvas.category ? (
          <div style={{ fontSize: 11, opacity: 0.6 }}>{canvas.category}</div>
        ) : null}
      </div>

      {canvas.runtimeError ? (
        <div
          style={{
            fontSize: 11,
            color: "#f87171",
            background: "rgba(248,113,113,0.1)",
            padding: 8,
            borderRadius: 8,
          }}
        >
          {canvas.runtimeError}
        </div>
      ) : null}

      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Text
        <input
          type="text"
          value={String(params.text ?? "")}
          onChange={(e) => patchParams({ text: e.target.value })}
        />
      </label>

      <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
        Color
        <input
          type="color"
          value={
            typeof params.color === "string" && params.color.startsWith("#")
              ? params.color.slice(0, 7)
              : "#22d3ee"
          }
          onChange={(e) => patchParams({ color: e.target.value })}
        />
      </label>

      {(
        [
          ["speed", params.speed, 0.2, 3, 0.05],
          ["intensity", params.intensity, 0.2, 2, 0.05],
          ["scale", params.scale, 0.5, 1.5, 0.05],
        ] as const
      ).map(([key, value, min, max, step]) => (
        <label
          key={key}
          style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}
        >
          <span style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{key}</span>
            <span style={{ opacity: 0.6 }}>{Number(value).toFixed(2)}</span>
          </span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={Number(value)}
            onChange={(e) =>
              patchParams({ [key]: Number(e.target.value) })
            }
          />
        </label>
      ))}

      <details>
        <summary style={{ fontSize: 12, cursor: "pointer" }}>Canvas code</summary>
        <textarea
          value={canvas.code}
          rows={10}
          style={{
            width: "100%",
            marginTop: 8,
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            resize: "vertical",
          }}
          onChange={(e) =>
            updateClip(clip.id, {
              canvas: {
                ...canvas,
                code: e.target.value,
                runtimeError: null,
              },
            })
          }
        />
      </details>
    </div>
  );
}
