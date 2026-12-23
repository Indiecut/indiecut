import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { setPlatform, type IndieCutBridge } from "@indiecut/platform";
import { createEmptyProject } from "../../project/createProject";
import { getEditorStore } from "../../store/editorStore";
import { createMutationBatch } from "../tools/mutationBatch";
import {
  executeImportMedia,
  MAX_IMPORT_MEDIA_PATHS,
  normalizeImportMediaPath,
} from "./importMedia";

const files = new Set<string>();

function installFsMock(): void {
  files.clear();
  setPlatform({
    version: "test",
    dialog: {} as IndieCutBridge["dialog"],
    exportStream: {} as IndieCutBridge["exportStream"],
    shell: {} as IndieCutBridge["shell"],
    getPathForFile: () => "",
    fs: {
      ensureProjectLayout: async () => {},
      readProjectJson: async () => "{}",
      writeProjectJson: async () => {},
      pathExists: async (targetPath: string) => files.has(targetPath),
      copyFile: async (src: string) => src,
      readFile: async () => new Uint8Array(),
      unlink: async () => ({ ok: true }),
      removeDirectory: async () => ({ ok: true }),
      writeFile: async (filePath: string) => filePath,
      writeProjectFile: async (_projectPath, relativePath) => relativePath,
      listProjectDir: async () => [],
    },
  } as IndieCutBridge);
}

function seedProject(projectPath = "/tmp/indiecut-import-proj"): void {
  const project = createEmptyProject({ projectPath });
  getEditorStore().setProject(project);
}

afterEach(() => {
  files.clear();
});

describe("normalizeImportMediaPath", () => {
  it("decodes file:// URLs", () => {
    assert.equal(
      normalizeImportMediaPath("file:///Users/me/clip%20one.mp4"),
      "/Users/me/clip one.mp4",
    );
  });

  it("leaves plain paths unchanged", () => {
    assert.equal(
      normalizeImportMediaPath("  /Users/me/logo.png  "),
      "/Users/me/logo.png",
    );
  });
});

describe("executeImportMedia", () => {
  it("requires path or paths", async () => {
    installFsMock();
    seedProject();
    const result = await executeImportMedia({}, createMutationBatch());
    assert.equal(result.ok, false);
    assert.equal((result.data as { error: string }).error, "missing_path");
  });

  it("rejects path and paths together", async () => {
    installFsMock();
    seedProject();
    const result = await executeImportMedia(
      { path: "/tmp/a.png", paths: ["/tmp/b.png"] },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    assert.equal((result.data as { error: string }).error, "path_and_paths");
  });

  it("requires an open project", async () => {
    installFsMock();
    getEditorStore().setProject(createEmptyProject({ projectPath: "" }));
    const result = await executeImportMedia(
      { path: "/tmp/a.png" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    assert.equal((result.data as { error: string }).error, "no_project");
  });

  it("rejects unsupported extensions", async () => {
    installFsMock();
    seedProject();
    files.add("/tmp/notes.txt");
    const result = await executeImportMedia(
      { path: "/tmp/notes.txt" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    const data = result.data as {
      error: string;
      failed: Array<{ error: string }>;
    };
    assert.equal(data.error, "import_failed");
    assert.match(data.failed[0]!.error, /Unsupported file type/);
  });

  it("rejects missing files", async () => {
    installFsMock();
    seedProject();
    const result = await executeImportMedia(
      { path: "/tmp/missing.png" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    const data = result.data as {
      failed: Array<{ error: string }>;
    };
    assert.match(data.failed[0]!.error, /File not found/);
  });

  it("rejects relative paths that escape the project", async () => {
    installFsMock();
    seedProject();
    const result = await executeImportMedia(
      { path: "../secret.png" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    const data = result.data as {
      failed: Array<{ error: string }>;
    };
    assert.match(data.failed[0]!.error, /cannot contain \.\./);
  });

  it("rejects http(s) URLs", async () => {
    installFsMock();
    seedProject();
    const result = await executeImportMedia(
      { path: "https://example.com/clip.mp4" },
      createMutationBatch(),
    );
    assert.equal(result.ok, false);
    const data = result.data as {
      failed: Array<{ error: string }>;
    };
    assert.match(data.failed[0]!.error, /http\(s\) URLs are not supported/);
  });

  it("accepts glb models", async () => {
    installFsMock();
    seedProject();
    files.add("/tmp/hero.glb");
    const result = await executeImportMedia(
      { path: "/tmp/hero.glb" },
      createMutationBatch(),
    );
    assert.equal(result.ok, true, result.summary);
    const data = result.data as { media: Array<{ kind: string }> };
    assert.equal(data.media[0]?.kind, "model");
  });

  it("caps batch size", async () => {
    installFsMock();
    seedProject();
    const paths = Array.from(
      { length: MAX_IMPORT_MEDIA_PATHS + 1 },
      (_, i) => `/tmp/clip-${i}.png`,
    );
    const result = await executeImportMedia({ paths }, createMutationBatch());
    assert.equal(result.ok, false);
    assert.equal((result.data as { error: string }).error, "too_many_paths");
  });
});
