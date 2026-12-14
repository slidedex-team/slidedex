import { blit, createImage, cropImage, type RgbaImage } from "../battle-render/image.js";
import type { BagAssets, BagAssetSetRef } from "./assets.js";
import type { ListView } from "./layout.js";

export function flip(image: RgbaImage, horizontal: boolean, vertical: boolean): RgbaImage {
  const out = createImage(image.width, image.height);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const src = ((vertical ? image.height - 1 - y : y) * image.width + (horizontal ? image.width - 1 - x : x)) * 4;
      out.data.set(image.data.subarray(src, src + 4), (y * image.width + x) * 4);
    }
  }
  return out;
}

export async function sheetFrame(assets: BagAssets, file: string, frame: number, width: number, height = width): Promise<RgbaImage> {
  return cropImage(await assets.battle.image(file), 0, frame * height, width, height);
}

// AddScrollIndicatorArrowPairParameterized: seta de cima some no topo, a de baixo no fim da lista (centro x, y).
export async function drawScrollArrows(target: RgbaImage, assets: BagAssets, set: BagAssetSetRef, view: ListView, arrows: { x: number; top: number; bottom: number }): Promise<void> {
  const size = set.scrollArrow.frameHeight;
  const half = size / 2;
  const up = await sheetFrame(assets, set.scrollArrow.file, 1, size);
  if (view.scroll !== 0) blit(target, up, arrows.x - half, arrows.top - half);
  if (view.scroll !== view.rows - view.shown) blit(target, flip(up, false, true), arrows.x - half, arrows.bottom - half);
}
