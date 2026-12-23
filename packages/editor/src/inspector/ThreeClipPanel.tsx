import { useEditorStore } from "../store/editorStore";
import type { Clip, ThreeClipParams, Track } from "../project/types";
import { normalizeThreeParams } from "../three/threeProgram";

type Props = {
  clip: Clip;
  track: Track;
};

export function ThreeClipPanel({ clip }: Props) {
  const updateClip = useEditorStore((s) => s.updateClip);
  if (!clip.three) {
    return <div className="inspector-empty">No Three.js program on this clip.</div>;
  }
  const three = normalizeThreeParams(clip.three);

  const patch = (partial: Partial<ThreeClipParams>) => {
    updateClip(clip.id, {
      three: normalizeThreeParams({ ...three, ...partial }),
    });
  };

  return (
    <div
      className="three-clip-panel"
      style={{ padding: 12, display: "flex", flexDirection: "column", gap: 12 }}
    >
      {three.runtimeError ? (
        <div style={{ fontSize: 12, color: "#f87171" }}>{three.runtimeError}</div>
      ) : null}

      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>Name</span>
        <input
          value={three.name ?? ""}
          onChange={(e) => patch({ name: e.target.value })}
        />
      </label>

      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 12, opacity: 0.7 }}>Background</span>
        <select
          value={three.params.background}
          onChange={(e) =>
            patch({
              params: {
                ...three.params,
                background: e.target.value === "studio" ? "studio" : "transparent",
              },
            })
          }
        >
          <option value="transparent">Transparent overlay</option>
          <option value="studio">Studio (opaque)</option>
        </select>
      </label>

      <details open>
        <summary style={{ fontSize: 12, cursor: "pointer" }}>Three.js code</summary>
        <textarea
          value={three.code}
          rows={12}
          style={{
            width: "100%",
            marginTop: 8,
            fontFamily: "ui-monospace, monospace",
            fontSize: 11,
            resize: "vertical",
          }}
          onChange={(e) =>
            patch({
              code: e.target.value,
              runtimeError: null,
            })
          }
        />
      </details>
    </div>
  );
}
