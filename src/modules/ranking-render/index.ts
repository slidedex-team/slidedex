import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image, sprite } from "../campaign/render.js";
import type { World } from "../campaign/world.js";

/**
 * O ranking do servidor como se fosse uma tela do FireRed: o palco do Hall of Fame (assets/hall-of-fame/bg.png) com
 * os três primeiros em pedestais de ouro, prata e bronze (a foto de treinador do Red ou da Leaf, como no fim da Liga),
 * as estrelas do cartão de treinador em volta do Campeão, as plaquinhas com nome e número, a lista das outras posições
 * na janela padrão (moldura do PC) e a faixa com a colocação de quem abriu.
 */

export interface RankingRow {
  position: number;
  name: string;
  female: boolean;
  /** o código do visual da Leaf escolhido no site (a foto do pódio) */
  look?: string;
  value: string;
  /** O número curto da plaquinha (só no pódio). */
  short?: string;
  you?: boolean;
}

export interface RankingScreen {
  title: string;
  /** Página da lista (0 = posições 4 a 8). */
  page: number;
  pages: number;
  podium: (RankingRow | undefined)[];
  rows: RankingRow[];
  /** A faixa de baixo: a colocação de quem abriu, ou o convite para entrar. */
  you: string;
}

export const RANKING_LIST_ROWS = 5;
const WIDTH = 240;
const HEIGHT = 240;
const STAGE_BOTTOM = 112;
const LIST = { x: 8, y: 154, width: 224, height: RANKING_LIST_ROWS * 14 };
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const SHADOW: Rgb = [57, 57, 57];
const BLUE: Rgb = [49, 82, 205];
const LIGHT_BLUE: Rgb = [164, 197, 246];
const YELLOW: Rgb = [255, 222, 74];
const HIGHLIGHT: Rgb = [255, 246, 189];

interface Metal {
  top: Rgb;
  face: Rgb;
  shade: Rgb;
  ink: Rgb;
}

const METALS: Metal[] = [
  { top: [255, 246, 148], face: [246, 197, 49], shade: [189, 131, 16], ink: [115, 74, 0] },
  { top: [255, 255, 255], face: [205, 213, 230], shade: [131, 139, 164], ink: [65, 74, 98] },
  { top: [255, 197, 139], face: [222, 139, 74], shade: [156, 82, 32], ink: [90, 41, 8] },
];
/** Lugar no pódio: x do centro e altura do pedestal (2º à esquerda, 1º no meio, 3º à direita). */
const SPOTS = [
  { x: 120, height: 30 },
  { x: 48, height: 22 },
  { x: 192, height: 16 },
];
const PEDESTAL_WIDTH = 60;

function fonts() {
  return loadDefaultBattleAssets().then((assets) => assets.fontSet("firered-leafgreen"));
}

/** Corta o nome no que cabe (o Discord aceita nomes que a janela do GBA não comporta). */
function fit(name: string, maxWidth: number, width: (text: string) => number): string {
  if (width(name) <= maxWidth) return name;
  let cut = name;
  while (cut.length > 1 && width(cut + "…") > maxWidth) cut = cut.slice(0, -1);
  return cut + "…";
}

/** Uma medalha redonda de 13 pixels com o número no meio. */
function drawMedal(target: RgbaImage, cx: number, cy: number, metal: Metal): void {
  const radius = 6;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const distance = dx * dx + dy * dy;
      if (distance > radius * radius + 2) continue;
      const edge = distance > (radius - 1) * (radius - 1) + 1;
      const color = edge ? metal.ink : dx + dy < -3 ? metal.top : dx + dy > 4 ? metal.shade : metal.face;
      fillRect(target, cx + dx, cy + dy, 1, 1, color);
    }
  }
}

function drawPedestal(target: RgbaImage, cx: number, height: number, metal: Metal): void {
  const left = cx - PEDESTAL_WIDTH / 2;
  const top = STAGE_BOTTOM - height;
  fillRect(target, left, top, PEDESTAL_WIDTH, height, metal.face);
  fillRect(target, left, top, PEDESTAL_WIDTH, 3, metal.top);
  fillRect(target, left + PEDESTAL_WIDTH - 4, top + 3, 4, height - 3, metal.shade);
  fillRect(target, left, top + 3, PEDESTAL_WIDTH, 1, metal.shade);
  fillRect(target, left - 1, top, 1, height, SHADOW);
  fillRect(target, left + PEDESTAL_WIDTH, top, 1, height, SHADOW);
  fillRect(target, left - 1, top - 1, PEDESTAL_WIDTH + 2, 1, SHADOW);
}

/** A moldura de 8 pixels da janela padrão (assets/pc/window.png, 3x3 tiles) em volta do miolo. */
async function drawWindow(target: RgbaImage, x: number, y: number, width: number, height: number): Promise<void> {
  const frame = await image("assets/pc/window.png");
  const tile = (tx: number, ty: number) => cropImage(frame, tx * 8, ty * 8, 8, 8);
  fillRect(target, x, y, width, height, WHITE);
  for (let px = x; px < x + width; px += 8) {
    blit(target, tile(1, 0), px, y - 8);
    blit(target, tile(1, 2), px, y + height);
  }
  for (let py = y; py < y + height; py += 8) {
    blit(target, tile(0, 1), x - 8, py);
    blit(target, tile(2, 1), x + width, py);
  }
  blit(target, tile(0, 0), x - 8, y - 8);
  blit(target, tile(2, 0), x + width, y - 8);
  blit(target, tile(0, 2), x - 8, y + height);
  blit(target, tile(2, 2), x + width, y + height);
}

/** A cabeça do personagem do jogador no campo (o quadro de frente), para a lista. */
async function head(world: World, female: boolean, look?: string): Promise<RgbaImage | undefined> {
  const drawn = await sprite(world, (female ? "OBJ_EVENT_GFX_GREEN_NORMAL" : "OBJ_EVENT_GFX_RED_NORMAL") + (female && look ? "@" + look : ""), "down");
  if (!drawn) return undefined;
  let top = 0;
  while (top < drawn.height - 1 && !Array.from({ length: drawn.width }, (_, x) => drawn.data[(top * drawn.width + x) * 4 + 3]).some(Boolean)) top++;
  return cropImage(drawn, 0, top, drawn.width, Math.min(14, drawn.height - top));
}

export async function composeRanking(world: World, screen: RankingScreen): Promise<RgbaImage> {
  const set = await fonts();
  const target = createImage(WIDTH, HEIGHT);
  fillRect(target, 0, 0, WIDTH, HEIGHT, [0, 0, 0]);
  blit(target, await image("assets/hall-of-fame/bg.png"), 0, 0);
  fillRect(target, 0, 144, WIDTH, HEIGHT - 144, [0, 0, 0]);
  const width = (text: string, font = "normal") => measureText(encodeText(text, set.charmap), set.faces, font);
  const print = (text: string, x: number, y: number, fg: Rgb, shadow: Rgb, font = "normal") => drawText(target, encodeText(text, set.charmap), { fonts: set.faces, font, x, y, colors: { fg, shadow, bg: null } });
  const centered = (text: string, cx: number, y: number, fg: Rgb, shadow: Rgb, font = "normal") => print(text, Math.round(cx - width(text, font) / 2), y, fg, shadow, font);

  // a barra de cima: o título e a página
  print("RANKING · " + screen.title.toUpperCase(), 6, 1, WHITE, DARK_GRAY);
  if (screen.pages > 1) {
    const page = screen.page + 1 + "/" + screen.pages;
    print(page, WIDTH - 6 - width(page, "small"), 4, LIGHT_GRAY, DARK_GRAY, "small");
  }

  // o pódio
  const star = await image("assets/trainer-card/firered-leafgreen/star.png");
  for (const [place, spot] of SPOTS.entries()) {
    const metal = METALS[place]!;
    drawPedestal(target, spot.x, spot.height, metal);
    drawMedal(target, spot.x, STAGE_BOTTOM - spot.height + Math.max(8, Math.floor(spot.height / 2) + 1), metal);
    const row = screen.podium[place];
    const label = String(row?.position ?? place + 1);
    centered(label, spot.x, STAGE_BOTTOM - spot.height + Math.max(8, Math.floor(spot.height / 2) + 1) - 4, metal.ink, metal.face, "small");
    if (!row) {
      centered("---", spot.x, 116, LIGHT_GRAY, DARK_GRAY);
      continue;
    }
    const pic = await image("assets/battle/firered-leafgreen/trainers/front/" + (row.female ? "leaf" : "red") + ".png" + (row.look ? "@" + row.look : ""));
    blit(target, pic, spot.x - 32, STAGE_BOTTOM - spot.height - 64 + 6);
    if (row.position === 1) {
      for (const [dx, dy] of [[-34, 30], [30, 22], [-24, 18], [26, 44], [-36, 54]] as const) blit(target, star, spot.x + dx, dy);
    }
    const name = fit(row.name, 74, (text) => width(text));
    centered(name, spot.x, 114, row.you ? YELLOW : WHITE, DARK_GRAY);
    centered(fit(row.short ?? row.value, 70, (text) => width(text)), spot.x, 128, metal.top, metal.shade);
  }

  // a lista das outras posições
  await drawWindow(target, LIST.x, LIST.y, LIST.width, LIST.height);
  if (!screen.rows.length) centered("Ninguém mais por aqui ainda.", WIDTH / 2, LIST.y + 4 + 14, DARK_GRAY, LIGHT_GRAY);
  for (const [index, row] of screen.rows.slice(0, RANKING_LIST_ROWS).entries()) {
    const y = LIST.y + index * 14;
    if (row.you) fillRect(target, LIST.x, y, LIST.width, 14, HIGHLIGHT);
    const ink = row.you ? BLUE : DARK_GRAY;
    const shade = row.you ? LIGHT_BLUE : LIGHT_GRAY;
    const position = row.position + "º";
    print(position, LIST.x + 22 - width(position), y, ink, shade);
    const avatar = await head(world, row.female, row.look);
    if (avatar) blit(target, avatar, LIST.x + 26, y);
    const value = fit(row.value, 92, (text) => width(text));
    print(value, LIST.x + LIST.width - 2 - width(value), y, ink, shade);
    print(fit(row.name, LIST.width - 48 - width(value) - 6, (text) => width(text)), LIST.x + 46, y, ink, shade);
  }

  // a faixa de baixo
  centered(fit(screen.you, WIDTH - 12, (text) => width(text, "small")), WIDTH / 2, HEIGHT - 12, YELLOW, DARK_GRAY, "small");
  return target;
}

export async function renderRanking(world: World, screen: RankingScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeRanking(world, screen), scale);
}
