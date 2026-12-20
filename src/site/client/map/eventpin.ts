import { composePin, PIN_SIZE, pinHeight, type Pixels } from "./pinpixels.js";

const sprites = new Map<string, Promise<Pixels | null>>();

/** O ícone do Pokémon em pixels (lido uma vez por espécie). */
function loadSprite(slug: string): Promise<Pixels | null> {
  let pending = sprites.get(slug);
  if (!pending) {
    pending = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const context = canvas.getContext("2d");
        if (!context) return resolve(null);
        context.drawImage(img, 0, 0);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        resolve({ data: image.data, width: image.width, height: image.height });
      };
      img.onerror = () => resolve(null);
      img.src = "/img/pokemon/" + slug + "/icon.png";
    });
    sprites.set(slug, pending);
  }
  return pending;
}

/** O canvas do balão (o anel aparece na hora; o Pokémon entra quando o ícone carrega). */
export function pinCanvas(tom: "evento" | "aparicao", especie?: string, hp?: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = PIN_SIZE;
  canvas.height = pinHeight(hp);
  canvas.className = "ev-canvas" + (hp === undefined ? "" : " hp");
  const draw = (sprite: Pixels | null) => {
    const pixels = composePin(tom, sprite, hp);
    canvas.getContext("2d")?.putImageData(new ImageData(pixels.data as Uint8ClampedArray<ArrayBuffer>, pixels.width, pixels.height), 0, 0);
  };
  draw(null);
  if (especie) void loadSprite(especie).then(draw);
  return canvas;
}
