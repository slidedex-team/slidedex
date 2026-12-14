import path from "node:path";
import sharp from "sharp";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import type { RgbaImage } from "./gba.js";

export async function encodePng(image: RgbaImage): Promise<Buffer> {
  return sharp(Buffer.from(image.data), { raw: { width: image.width, height: image.height, channels: 4 } })
    .png({ compressionLevel: 9, palette: false })
    .toBuffer();
}

export class AssetWriter {
  readonly files: string[] = [];

  constructor(private readonly root: string) {}

  async write(relative: string, image: RgbaImage): Promise<string> {
    return this.writeRaw(relative, await encodePng(image));
  }

  async writeRaw(relative: string, data: string | Uint8Array): Promise<string> {
    const target = path.join(this.root, relative);
    await writeFileAtomic(target, data);
    const assetPath = path.relative(paths.root, target).split(path.sep).join("/");
    this.files.push(assetPath);
    return assetPath;
  }
}

