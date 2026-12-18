import { readFileSync } from "node:fs";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { paths } from "../../shared/paths.js";
import { translateTypeIcon } from "../summary-render/ptLabels.js";
import { controlsWidth, drawControls } from "./index.js";

/**
 * A página ÁREA da Pokédex do FireRed (DexScreen_DrawMonAreaPage): a moldura 28x14, o ícone (1,2), o número e o nome
 * (5,2), os tipos (5,5) se capturado, a caixa do tamanho com as silhuetas do Pokémon e do treinador (centros em 40,104
 * e 80,104, escala e deslocamento de gPokedexEntries) e o mapa de Kanto (17,4) com as ilhas já visitadas e os
 * marcadores vermelhos (CreatePokedexAreaMarkers), ou a elipse do "AREA UNKNOWN".
 */

const DIR = "assets/pokedex/";
const SUMMARY = "assets/summary/firered-leafgreen/";

/** sWindowTemplate_AreaMap_*Island: a janela (x, y) em tiles de cada ilha, da One à Seven. */
export const ISLAND_WINDOWS: [number, number][] = [
  [13, 4],
  [13, 7],
  [13, 10],
  [13, 13],
  [17, 13],
  [21, 13],
  [25, 13],
];
const ISLAND_FILES = ["one-island", "two-island", "three-island", "four-island", "five-island", "six-island", "seven-island"];

export interface DexAreaScreen {
  controls: string;
  /** gText_Cry ({START}CRY) no canto esquerdo da barra de baixo. */
  cry: string;
  labels: { size: string; area: string; unknown: string };
  mon: { dex: number; name: string; caught: boolean; types: string[]; icon?: string | undefined; pic?: string | undefined };
  /** A foto do treinador (Red ou Leaf) para a silhueta. */
  trainerPic: string;
  size: { pokemonScale: number; pokemonOffset: number; trainerScale: number; trainerOffset: number };
  /** As ilhas liberadas (GetUnlockedSeviiAreas), da One à Seven. */
  islands: boolean[];
  /** sAreaMarkers: [forma, x, y] relativos ao sprite em (104, 32 + kantoMapVoff * 8). */
  markers: [number, number, number][];
}

interface Colors {
  window: Rgb[];
  bar: Rgb[];
  silhouette: Rgb;
}
let colors: Colors | undefined;
const palette = () => (colors ??= JSON.parse(readFileSync(paths.resolve(DIR + "colors.json"), "utf8")) as Colors);

/** kantoMapVoff: 4, ou 0 se alguma das ilhas 4 a 7 estiver liberada (o mapa sobe para caber as de baixo). */
export function kantoMapOffset(islands: boolean[]): number {
  return islands.slice(3).some(Boolean) ? 0 : 4;
}

/**
 * O sprite 64x64 com a matriz afim (escala, 0, 0, escala) de SetOamMatrix: cada pixel da tela pega o pixel
 * centro + (distância * escala / 256) da foto; 256 é o tamanho normal e fica tudo dentro da caixa de 64x64 do sprite.
 */
export function drawScaledSilhouette(target: RgbaImage, pic: RgbaImage, centerX: number, centerY: number, scale: number, color: Rgb): void {
  for (let dy = -32; dy < 32; dy++) {
    for (let dx = -32; dx < 32; dx++) {
      const sx = 32 + Math.floor((dx * scale) / 256);
      const sy = 32 + Math.floor((dy * scale) / 256);
      if (sx < 0 || sy < 0 || sx >= 64 || sy >= 64) continue;
      if (pic.data[(sy * pic.width + sx) * 4 + 3]! === 0) continue;
      const px = centerX + dx;
      const py = centerY + dy;
      if (px < 0 || py < 0 || px >= target.width || py >= target.height) continue;
      target.data.set([color[0], color[1], color[2], 255], (py * target.width + px) * 4);
    }
  }
}

export async function composeDexAreaScreen(screen: DexAreaScreen): Promise<RgbaImage> {
  const battle = await loadDefaultBattleAssets();
  const fonts = await battle.fontSet("firered-leafgreen");
  const image = (file: string) => battle.image(file);
  const { window, bar, silhouette } = palette();
  const target = createImage(240, 160);
  const ink = { fg: window[1]!, shadow: window[3]!, bg: null };
  const width = (text: string, font = "normal") => measureText(encodeText(text, fonts.charmap), fonts.faces, font);
  const print = (text: string, x: number, y: number, font = "normal", textColors: { fg: Rgb; shadow: Rgb; bg: null } = ink) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x, y, colors: textColors });
  const voff = kantoMapOffset(screen.islands) * 8;

  blit(target, await image(DIR + "area-bg.png"), 0, 0);
  fillRect(target, 0, 0, 240, 16, bar[15]!);
  fillRect(target, 0, 144, 240, 16, bar[15]!);
  const barText = { fg: bar[1]!, shadow: bar[2]!, bg: null };
  // a barra de baixo: {START}GRITO em 8 e os controles alinhados à direita (DexScreen_PrintControlInfo)
  await drawControls(target, screen.cry, fonts, barText, image, { right: 8 + controlsWidth(screen.cry, fonts, (await image(DIR + "keypad-start.png")).width), y: 144 + 2 });
  await drawControls(target, screen.controls, fonts, barText, image);

  const { mon } = screen;
  // ListMenu_DrawMonIconGraphics na janela (1,2) de 4x4
  if (mon.icon) {
    const icon = await image(mon.icon).catch(() => undefined);
    if (icon) blit(target, cropImage(icon, 0, 0, 32, 32), 8, 16);
  }
  // sWindowTemplate_AreaMap_SpeciesName (5,2): número em (0,0) e o nome em (3,12)
  print("{NO}" + String(mon.dex).padStart(3, "0"), 40, 16, "small");
  print(mon.name, 40 + 3, 16 + 12);
  if (mon.caught) for (const [n, type] of mon.types.slice(0, 2).entries()) blit(target, translateTypeIcon({ fonts }, type, await image(SUMMARY + "type-" + type + ".png")), 40 + n * 32, 40 + 1);
  // "TAMANHO" (2,7) e "ÁREA" (18, 2 + voff), FONT_SMALL centrados em 80 px, y 4
  print(screen.labels.size, 16 + Math.floor((80 - width(screen.labels.size, "small")) / 2), 56 + 4, "small");
  print(screen.labels.area, 144 + Math.floor((80 - width(screen.labels.area, "small")) / 2), 16 + voff + 4, "small");

  // o mapa de Kanto (17, 4 + voff) e as ilhas liberadas
  const kantoX = 17 * 8;
  const kantoY = 32 + voff;
  blit(target, await image(DIR + "area-map-kanto.png"), kantoX, kantoY);
  for (const [i, open] of screen.islands.entries()) {
    if (!open) continue;
    const [x, y] = ISLAND_WINDOWS[i]!;
    blit(target, await image(DIR + "area-map-" + ISLAND_FILES[i] + ".png"), x * 8, y * 8 + voff);
  }
  if (!screen.markers.length) {
    blit(target, await image(DIR + "area-unknown.png"), kantoX + 4, kantoY + 28);
    print(screen.labels.unknown, kantoX + Math.floor((96 - width(screen.labels.unknown, "small")) / 2), kantoY + 29, "small");
  } else {
    // a janela de objeto dos marcadores mostra o BG1 (tile 0x00F) misturado com o mapa: BLDALPHA_BLEND(12, 8)
    const fill = (await image(DIR + "area-fill.png")).data;
    const mask = new Uint8Array(240 * 160);
    for (const [shape, x, y] of screen.markers) {
      const marker = await image(DIR + "area-marker-" + shape + ".png");
      for (let my = 0; my < marker.height; my++) {
        for (let mx = 0; mx < marker.width; mx++) {
          const px = 104 + x + mx;
          const py = kantoY + y + my;
          if (px >= 0 && py >= 0 && px < 240 && py < 160 && marker.data[(my * marker.width + mx) * 4 + 3]) mask[py * 240 + px] = 1;
        }
      }
    }
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const at = i * 4;
      const tile = ((Math.floor(i / 240) % 8) * 8 + ((i % 240) % 8)) * 4;
      for (let c = 0; c < 3; c++) {
        const top = fill[tile + c]! >> 3;
        const below = target.data[at + c]! >> 3;
        target.data[at + c] = Math.min(31, (top * 12 + below * 8) >> 4) << 3;
      }
    }
  }

  // a comparação de tamanho (só capturado): as silhuetas e, por cima (BG0), a caixa
  if (mon.caught) {
    const pic = mon.pic ? await image(mon.pic).catch(() => undefined) : undefined;
    if (pic) drawScaledSilhouette(target, cropImage(pic, 0, 0, 64, 64), 40, 104 + screen.size.pokemonOffset, screen.size.pokemonScale, silhouette);
    const trainer = await image(screen.trainerPic).catch(() => undefined);
    if (trainer) drawScaledSilhouette(target, cropImage(trainer, 0, 0, 64, 64), 80, 104 + screen.size.trainerOffset, screen.size.trainerScale, silhouette);
  }
  blit(target, await image(DIR + "size-frame.png"), 0, 0);
  return target;
}

export async function renderDexAreaScreen(screen: DexAreaScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeDexAreaScreen(screen), scale);
}
