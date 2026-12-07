import { useEffect, useState } from "react";
import type {
  ColorSpace,
  ImportMaterialMode,
  ResolutionMode,
} from "../project/types";
import { sizeForAspectAndMode } from "../project/resolveProjectCanvas";
import { createProjectAt, saveProjectNow } from "../project/session";
import {
  getLastNewProjectParentFolder,
  setLastNewProjectParentFolder,
} from "../prefs/appPrefs";
import { useEditorStore } from "../store/editorStore";
import "./ProjectSettingsModal.css";
import { getPlatform } from "@indiecut/platform";

type Draft = {
  title: string;
  projectPath: string;
  importMaterialMode: ImportMaterialMode;
  resolutionMode: ResolutionMode;
  colorSpace: ColorSpace;
  width: number;
  height: number;
};

function emptyDraft(): Draft {
  return {
    title: "Untitled",
    projectPath: "",
    importMaterialMode: "copy_to_project",
    resolutionMode: "adapted",
    colorSpace: "sdr_rec709",
    width: 1920,
    height: 1080,
  };
}

function draftFromStore(): Draft {
  const p = useEditorStore.getState().project;
  return {
    title: p.title,
    projectPath: p.projectPath,
    importMaterialMode: p.importMaterialMode,
    resolutionMode: p.resolutionMode,
    colorSpace: p.colorSpace,
    width: p.width,
    height: p.height,
  };
}

function pathSep(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

function dirnameOf(path: string): string | null {
  const normalized = path.replace(/[/\\]+$/, "");
  const idx = Math.max(
    normalized.lastIndexOf("/"),
    normalized.lastIndexOf("\\"),
  );
  if (idx <= 0) return null;
  return normalized.slice(0, idx);
}

function joinPath(parent: string, name: string): string {
  const sep = pathSep(parent);
  return `${parent.replace(/[/\\]+$/, "")}${sep}${name}`;
}

function safeFolderName(name: string): string {
  return name.replace(/[/\\?%*:|"<>]/g, "-").trim() || "Untitled";
}

/** Prefer a free folder under `parent` (matches Electron createProjectFolder). */
async function resolveUniqueProjectPath(
  parent: string,
  name: string,
): Promise<string> {
  const bridge = getPlatform();
  const safe = safeFolderName(name);
  let candidate = joinPath(parent, safe);
  if (!bridge?.fs?.pathExists) return candidate;

  let suffix = 2;
  while (true) {
    const jsonPath = joinPath(candidate, "project.json");
    const exists = await bridge.fs.pathExists(jsonPath);
    if (!exists) return candidate;
    candidate = joinPath(parent, `${safe} (${suffix})`);
    suffix += 1;
  }
}

export function ProjectSettingsModal() {
  const open = useEditorStore((s) => s.settingsOpen);
  const mode = useEditorStore((s) => s.projectSettingsMode);
  const setSettingsOpen = useEditorStore((s) => s.setSettingsOpen);
  const patchProject = useEditorStore((s) => s.patchProject);
  const [draft, setDraft] = useState<Draft>(draftFromStore);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCreate = mode === "create";

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const load = async () => {
      if (!isCreate) {
        if (!cancelled) {
          setDraft(draftFromStore());
          setError(null);
        }
        return;
      }

      const next = emptyDraft();
      const parent = await getLastNewProjectParentFolder();
      if (parent) {
        next.projectPath = await resolveUniqueProjectPath(parent, next.title);
      }
      if (!cancelled) {
        setDraft(next);
        setError(null);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [open, isCreate]);

  if (!open) return null;

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
  };

  const updateTitle = (title: string) => {
    setDraft((d) => {
      if (!isCreate || !d.projectPath) {
        return { ...d, title };
      }
      const parent = dirnameOf(d.projectPath);
      if (!parent) return { ...d, title };
      return {
        ...d,
        title,
        projectPath: joinPath(parent, safeFolderName(title)),
      };
    });
  };

  const onResolutionChange = (modeValue: ResolutionMode) => {
    setDraft((d) => {
      if (modeValue === "adapted") {
        return { ...d, resolutionMode: modeValue };
      }
      const aspect =
        useEditorStore.getState().project.aspectRatio || "16:9";
      const size = sizeForAspectAndMode(
        aspect,
        modeValue,
        Math.max(d.width, d.height),
      );
      return {
        ...d,
        resolutionMode: modeValue,
        width: size.width,
        height: size.height,
      };
    });
  };

  const browseSaveTo = async () => {
    setError(null);
    try {
      const bridge = getPlatform();
      if (!bridge?.dialog) {
        setError("File dialogs require the Electron app.");
        return;
      }
      const suggested = draft.title.trim() || "Untitled";
      let path: string | null = null;
      // New project always creates a fresh folder. Editing an existing
      // project with no path yet also creates; otherwise pick a folder.
      if (isCreate || !draft.projectPath) {
        const defaultParent =
          dirnameOf(draft.projectPath) ??
          (await getLastNewProjectParentFolder());
        path = await bridge.dialog.createProjectFolder(
          suggested,
          defaultParent,
        );
      } else {
        path = await bridge.dialog.pickProjectFolder();
      }
      if (path) {
        update("projectPath", path);
        const parent = dirnameOf(path);
        if (parent) await setLastNewProjectParentFolder(parent);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not pick folder");
    }
  };

  const onCancel = () => setSettingsOpen(false);

  const onSave = async () => {
    setBusy(true);
    setError(null);
    try {
      const nextPath = draft.projectPath.trim();
      const currentPath = useEditorStore.getState().project.projectPath;

      const patch = {
        title: draft.title.trim() || "Untitled",
        importMaterialMode: draft.importMaterialMode,
        resolutionMode: draft.resolutionMode,
        colorSpace: draft.colorSpace,
        width: draft.width,
        height: draft.height,
        projectPath: nextPath,
      };

      if (isCreate) {
        if (!nextPath) {
          throw new Error("Choose a folder to save the new project.");
        }
        const parent = dirnameOf(nextPath);
        if (!parent) {
          throw new Error("Choose a folder to save the new project.");
        }
        // Fresh project only — never copy the currently open timeline/media.
        // Keep the browsed/prefilled path when free; otherwise bump the name.
        let resolvedPath = nextPath;
        const bridge = getPlatform();
        if (
          bridge?.fs?.pathExists &&
          (await bridge.fs.pathExists(joinPath(nextPath, "project.json")))
        ) {
          resolvedPath = await resolveUniqueProjectPath(parent, patch.title);
        }
        await createProjectAt(resolvedPath, {
          ...patch,
          projectPath: resolvedPath,
        });
        await setLastNewProjectParentFolder(parent);
      } else if (nextPath && nextPath !== currentPath) {
        await createProjectAt(nextPath, {
          ...useEditorStore.getState().project,
          ...patch,
        });
      } else {
        patchProject(patch);
        if (nextPath) {
          await saveProjectNow({
            ...useEditorStore.getState().project,
            ...patch,
          });
        }
      }
      setSettingsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="project-settings"
      role="presentation"
      onClick={onCancel}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <div
        className="project-settings__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="project-settings__header">
          <h2 id="project-settings-title" className="project-settings__title">
            {isCreate ? "New project" : "Project settings"}
          </h2>
        </div>

        <div className="project-settings__body">
          <div className="project-settings__form">
            <label className="project-settings__field">
              <span className="project-settings__label">Name</span>
              <input
                className="project-settings__input"
                value={draft.title}
                onChange={(e) => updateTitle(e.target.value)}
              />
            </label>

            <div className="project-settings__field">
              <span className="project-settings__label">Save to</span>
              <div className="project-settings__path-row">
                <input
                  className="project-settings__input"
                  value={draft.projectPath}
                  readOnly
                  placeholder="Choose a project folder…"
                />
                <button
                  type="button"
                  className="project-settings__browse"
                  onClick={() => void browseSaveTo()}
                >
                  Browse
                </button>
              </div>
            </div>

            <fieldset className="project-settings__field project-settings__fieldset">
              <legend className="project-settings__label">
                Import material
              </legend>
              <label className="project-settings__radio">
                <input
                  type="radio"
                  name="importMaterial"
                  checked={draft.importMaterialMode === "copy_to_project"}
                  onChange={() =>
                    update("importMaterialMode", "copy_to_project")
                  }
                />
                Copy to project
              </label>
              <label className="project-settings__radio">
                <input
                  type="radio"
                  name="importMaterial"
                  checked={draft.importMaterialMode === "keep_original"}
                  onChange={() =>
                    update("importMaterialMode", "keep_original")
                  }
                />
                Keep in original place
              </label>
            </fieldset>

            <label className="project-settings__field">
              <span className="project-settings__label">Resolution</span>
              <select
                className="project-settings__input"
                value={draft.resolutionMode}
                onChange={(e) =>
                  onResolutionChange(e.target.value as ResolutionMode)
                }
              >
                <option value="adapted">Adapted</option>
                <option value="720p">720p</option>
                <option value="1080p">1080p</option>
                <option value="2k">2K</option>
              </select>
            </label>

            <label className="project-settings__field">
              <span className="project-settings__label">Color space</span>
              <select
                className="project-settings__input"
                value={draft.colorSpace}
                onChange={(e) =>
                  update("colorSpace", e.target.value as ColorSpace)
                }
              >
                <option value="sdr_rec709">Standard SDR - Rec.709</option>
              </select>
            </label>
          </div>
          {error ? (
            <p className="project-settings__error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <div className="project-settings__footer">
          <button
            type="button"
            className="project-settings__btn project-settings__btn--ghost"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="project-settings__btn project-settings__btn--primary"
            onClick={() => void onSave()}
            disabled={busy}
          >
            {busy ? "Saving…" : isCreate ? "Create" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
