import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
export type ThreeMapFilter = "linear" | "nearest";

export type ThreeImageSource = CanvasImageSource;

const images = new Map<string, ThreeImageSource>();
const modelBuffers = new Map<string, ArrayBuffer>();
const modelScenes = new Map<string, THREE.Group>();
const textureCache = new Map<string, THREE.Texture>();

export function setThreeImages(
  next: ReadonlyMap<string, ThreeImageSource> | null | undefined,
): void {
  images.clear();
  if (!next) return;
  for (const [id, src] of next) images.set(id, src);
}

export function setThreeModelBuffer(mediaId: string, buffer: ArrayBuffer): void {
  modelBuffers.set(mediaId, buffer);
  modelScenes.delete(mediaId);
}

export function getThreeImage(mediaId: string): ThreeImageSource | undefined {
  return images.get(mediaId);
}

export function textureFor(
  mediaId: string,
  filter: ThreeMapFilter | undefined,
  repeat: [number, number] | undefined,
): THREE.Texture | null {
  const src = images.get(mediaId);
  if (!src) return null;
  const key = `${mediaId}|${filter ?? "linear"}|${repeat?.[0] ?? 1}|${repeat?.[1] ?? 1}`;
  const cached = textureCache.get(key);
  if (cached) return cached;
  const texture = new THREE.Texture();
  texture.image = src as unknown as HTMLImageElement;
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat?.[0] ?? 1, repeat?.[1] ?? 1);
  if (filter === "nearest") {
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
  }
  textureCache.set(key, texture);
  return texture;
}

export async function ensureThreeModel(mediaId: string): Promise<THREE.Group | null> {
  const cached = modelScenes.get(mediaId);
  if (cached) return cached;
  const buffer = modelBuffers.get(mediaId);
  if (!buffer) return null;
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      "",
      (parsed) => resolve(parsed as unknown as { scene: THREE.Group }),
      (err) => reject(err),
    );
  });
  modelScenes.set(mediaId, gltf.scene);
  return gltf.scene;
}

export function cloneThreeModel(mediaId: string): THREE.Group | null {
  const scene = modelScenes.get(mediaId);
  if (!scene) return null;
  return scene.clone(true);
}

export function threeAssetFingerprint(): string {
  return `${images.size}:${modelScenes.size}:${[...modelBuffers.keys()].join(",")}`;
}
