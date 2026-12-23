import { cloneImage, type RgbaImage } from "../battle-render/image.js";

/** Uma cor do jogo, com 5 bits por canal. */
export type Rgb5 = readonly [number, number, number];
export const BLACK5: Rgb5 = [0, 0, 0];
export const WHITE5: Rgb5 = [31, 31, 31];

/** BlendPalette: todas as cores da imagem andam level/16 até a cor. */
export function blendImage(image: RgbaImage, level: number, color: Rgb5): RgbaImage {
  if (!level) return image;
  const out = cloneImage(image);
  const { data } = out;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const from = data[i + c]! >> 3;
      const value = from + (((color[c]! - from) * level) >> 4);
      data[i + c] = (value << 3) | (value >> 2);
    }
  }
  return out;
}

/** BeginNormalPaletteFade e UpdateNormalPaletteFade (palette.c): num quadro mudam os fundos e no outro os sprites. */
export class PaletteFade {
  active = false;
  /** A força (0 a 16) já aplicada nos fundos e nos sprites. */
  bg = 0;
  obj = 0;
  color: Rgb5 = BLACK5;
  private y = 0;
  private target = 0;
  private delta = 2;
  private delay = 0;
  private counter = 0;
  private objNext = false;
  private finishing = -1;

  constructor(level = 0, color: Rgb5 = BLACK5) {
    this.bg = this.obj = level;
    this.color = color;
  }

  begin(delay: number, from: number, to: number, color: Rgb5): void {
    if (this.active) return;
    this.active = true;
    this.delta = 2 + Math.max(0, -delay);
    this.delay = this.counter = Math.max(0, delay);
    this.y = from;
    this.target = to;
    this.color = color;
    this.update();
  }

  update(): void {
    if (!this.active) return;
    if (this.finishing >= 0) {
      if (this.finishing++ === 4) {
        this.active = false;
        this.finishing = -1;
      }
      return;
    }
    if (!this.objNext) {
      if (this.counter < this.delay) {
        this.counter++;
        return;
      }
      this.counter = 0;
      this.bg = this.y;
    } else this.obj = this.y;
    this.objNext = !this.objNext;
    if (this.objNext) return;
    if (this.y === this.target) this.finishing = 0;
    else this.y = this.y < this.target ? Math.min(this.target, this.y + this.delta) : Math.max(this.target, this.y - this.delta);
  }
}
