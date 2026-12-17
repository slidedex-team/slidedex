import { readFile } from "node:fs/promises";
import { createImage, encodePng, type Rgb } from "../modules/battle-render/image.js";
import { drawText, encodeText, measureText } from "../modules/battle-render/font.js";
import { loadDefaultBattleAssets } from "../modules/battle-render/scene.js";
import { paths } from "../shared/paths.js";

/**
 * A interface do site com as peças do jogo: o texto na fonte do FRLG (as cores do menu: cinza-escuro com sombra
 * cinza-clara) e a moldura de janela do menu START, desenhados no servidor e mostrados em pixels dobrados.
 */
const SCHEMES: Record<string, { fg: Rgb; shadow: Rgb }> = {
  menu: { fg: [98, 98, 98], shadow: [213, 213, 205] },
  branco: { fg: [255, 255, 255], shadow: [98, 98, 98] },
  azul: { fg: [49, 82, 205], shadow: [164, 197, 246] },
  vermelho: { fg: [222, 57, 49], shadow: [255, 189, 180] },
};

export const TEXT_SCALE = 2;
const MAX_TEXT = 60;
const texts = new Map<string, Promise<Buffer | undefined>>();

/** O texto na fonte do jogo (PNG em escala 2), ou undefined se não vale. Guarda os últimos 400. */
export function uiText(text: string, scheme = "menu"): Promise<Buffer | undefined> {
  const colors = SCHEMES[scheme];
  const clean = text.replace(/\s+/g, " ").trim();
  if (!colors || !clean || clean.length > MAX_TEXT) return Promise.resolve(undefined);
  const key = scheme + "|" + clean;
  let hit = texts.get(key);
  if (hit) {
    texts.delete(key);
    texts.set(key, hit);
    return hit;
  }
  hit = (async () => {
    const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
    const tokens = encodeText(clean, fonts.charmap);
    const width = Math.max(1, measureText(tokens, fonts.faces, "normal"));
    const face = fonts.faces.normal!;
    const image = createImage(width + 1, face.maxLetterHeight + 2);
    drawText(image, tokens, { fonts: fonts.faces, font: "normal", x: 0, y: 0, colors: { ...colors, bg: null } });
    return encodePng(image, TEXT_SCALE);
  })().catch(() => undefined);
  texts.set(key, hit);
  if (texts.size > 400) texts.delete(texts.keys().next().value!);
  return hit;
}

let frame: Promise<Buffer | undefined> | undefined;

/** A moldura do menu (3×3 tiles de 8 px): o CSS usa como border-image. */
export function uiFrame(): Promise<Buffer | undefined> {
  frame ??= readFile(paths.resolve("assets/pc/window.png")).catch(() => undefined);
  return frame;
}
