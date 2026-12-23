import type { ThreeClipParams } from "../project/types";
import {
  ensureThreeModel,
  setThreeImages,
  setThreeModelBuffer,
  type ThreeImageSource,
} from "./threeAssets";
import { collectThreeImageMediaIds, collectThreeModelMediaIds } from "./threeMedia";

export async function bindThreeSceneAssets(args: {
  params: ThreeClipParams;
  getImage: (mediaId: string) => ThreeImageSource | undefined;
  getModelBuffer: (mediaId: string) => ArrayBuffer | undefined;
}): Promise<void> {
  const images = new Map<string, ThreeImageSource>();
  for (const mediaId of collectThreeImageMediaIds(
    args.params.code ?? "",
    args.params.params,
  )) {
    const image = args.getImage(mediaId);
    if (image) images.set(mediaId, image);
  }
  for (const mediaId of collectThreeModelMediaIds(
    args.params.code ?? "",
    args.params.params,
  )) {
    const buffer = args.getModelBuffer(mediaId);
    if (buffer) {
      setThreeModelBuffer(mediaId, buffer);
      try {
        await ensureThreeModel(mediaId);
      } catch {
        /* missing/invalid models return null from utils.getModel */
      }
    }
  }
  setThreeImages(images);
}
