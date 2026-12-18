import path from "node:path";
import { paths } from "../../shared/paths.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import type { LoadedFonts } from "../battle-render/assets.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";
import { CARD_BODY_LINES, NEWS_BODY_LINES, NUM_WONDER_BGS } from "./types.js";

/**
 * As telas do Mystery Gift do FireRed. WONDER CARD (mystery_gift_show_card.c): o fundo bgType no BG2 e 3 janelas no
 * BG1 com a paleta 15 (a padrão: 1 branco, 2 cinza-escuro, 3 cinza-claro): WIN_HEADER (1,1; 25x4) com o título em 0,1
 * e o subtítulo alinhado à direita em 160 (y 17) nas cores do título (sTextColorTable[1] = branco com sombra cinza) e o
 * número do cartão em 166,17; WIN_BODY (1,6; 28x8) com as 4 linhas em 16*i+2; WIN_FOOTER (1,14; 28x5) com as 2 linhas
 * em 7 e 23 (sFooterTextOffsets[CARD_TYPE_GIFT]); o ícone do Pokémon (CreateMonIcon) com o centro em 220,20.
 * WONDER NEWS (mystery_gift_show_news.c): o cabeçalho (linhas 0-2 do tilemap no BG1) com o título centrado em 224
 * (y 6), o corpo no BG3 e as 10 linhas no BG2 (1,3) em 16*i+2, visíveis só dentro do WIN0 (y 26 a 152); cada passo
 * da rolagem anda 16 pixels e as setas ficam em 232,24 e 232,152.
 */
const DIR = "assets/mystery-gift/";
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const TITLE = { fg: WHITE, shadow: DARK_GRAY, bg: null };
const BODY = { fg: DARK_GRAY, shadow: LIGHT_GRAY, bg: null };

const CARD_HEADER = { x: 8, y: 8, width: 200, height: 32 };
const CARD_BODY = { x: 8, y: 48, width: 224, height: 64 };
const CARD_FOOTER = { x: 8, y: 112, width: 224, height: 40 };
const FOOTER_OFFSET = 7;
const NEWS_TITLE = { x: 8, y: 0, width: 224, height: 24 };
const NEWS_BODY = { x: 8, y: 24, width: 224, height: 160 };
/** WIN0V: o texto da notícia só aparece entre as linhas 26 e 152. */
const NEWS_CLIP = { x: 0, y: 26, width: 240, height: 126 };
/** Linhas da notícia que cabem sem rolar (BufferNewsText: scrollEnd sobe a cada linha depois da oitava). */
const NEWS_VISIBLE_LINES = 8;
/** WONDER_CARD_TEXT_LENGTH / WONDER_NEWS_TEXT_LENGTH: 40 caracteres por linha. */
export const WONDER_TEXT_LENGTH = 40;
export const CARD_TITLE_WIDTH = 200;
/** O subtítulo termina em 160 (o número do cartão vem depois, em 166). */
export const CARD_SUBTITLE_WIDTH = 160;
export const WONDER_LINE_WIDTH = 224;

let fontsPromise: Promise<LoadedFonts> | undefined;
function fonts(): Promise<LoadedFonts> {
  return (fontsPromise ??= loadDefaultBattleAssets().then((assets) => assets.fontSet("firered-leafgreen")));
}

/** Largura do texto na fonte normal do FRLG (FONT_NORMAL_COPY_2 usa os mesmos glifos). */
export async function wonderTextWidth(value: string): Promise<number> {
  const set = await fonts();
  return measureText(encodeText(value, set.charmap), set.faces, "normal");
}

/**
 * Quebra o texto do dono em linhas que cabem na janela (224 pixels e até 40 caracteres): o Enter começa uma linha nova.
 * overflow: sobrou texto depois da última linha.
 */
export async function wrapWonderText(value: string, maxLines: number, width = WONDER_LINE_WIDTH): Promise<{ lines: string[]; overflow: boolean }> {
  const fits = async (line: string) => line.length <= WONDER_TEXT_LENGTH && (await wonderTextWidth(line)) <= width;
  const lines: string[] = [];
  for (const paragraph of value.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of paragraph.trim().split(/ +/).filter(Boolean)) {
      const candidate = line ? line + " " + word : word;
      if (await fits(candidate)) line = candidate;
      else {
        if (line) lines.push(line);
        line = word;
        while (!(await fits(line))) {
          let cut = line.length - 1;
          while (cut > 1 && !(await fits(line.slice(0, cut)))) cut--;
          lines.push(line.slice(0, cut));
          line = line.slice(cut);
        }
      }
    }
    lines.push(line);
  }
  while (lines.length && !lines.at(-1)) lines.pop();
  return { lines: lines.slice(0, maxLines), overflow: lines.length > maxLines };
}

export interface WonderCardView {
  background: number;
  title: string;
  subtitle: string;
  /** idNumber: 0 não aparece. */
  idNumber: number;
  /** Até 4 linhas (já quebradas). */
  body: string[];
  footer: [string, string];
  /** Ícone do Pokémon (arquivo de 32x64 com os 2 quadros). */
  icon?: string;
}

function bg(value: number): number {
  return Number.isInteger(value) && value >= 0 && value < NUM_WONDER_BGS ? value : 0;
}

export async function composeWonderCard(view: WonderCardView): Promise<RgbaImage> {
  const set = await fonts();
  const target = createImage(240, 160);
  blit(target, await image(DIR + "card-" + bg(view.background) + ".png"), 0, 0);
  const print = (value: string, x: number, y: number, colors: typeof TITLE, clip: { x: number; y: number; width: number; height: number }) =>
    drawText(target, encodeText(value, set.charmap), { fonts: set.faces, font: "normal", x: clip.x + x, y: clip.y + y, colors, clip });
  print(view.title, 0, 1, TITLE, CARD_HEADER);
  const subtitleWidth = measureText(encodeText(view.subtitle, set.charmap), set.faces, "normal");
  print(view.subtitle, Math.max(0, CARD_SUBTITLE_WIDTH - subtitleWidth), 17, TITLE, CARD_HEADER);
  if (view.idNumber) print(String(Math.min(999999, view.idNumber)), 166, 17, TITLE, { ...CARD_HEADER, width: 224 });
  view.body.slice(0, CARD_BODY_LINES).forEach((line, index) => print(line, 0, 16 * index + 2, BODY, CARD_BODY));
  print(view.footer[0], 0, FOOTER_OFFSET, BODY, CARD_FOOTER);
  print(view.footer[1], 0, 16 + FOOTER_OFFSET, BODY, CARD_FOOTER);
  if (view.icon) blit(target, cropImage(await image(path.isAbsolute(view.icon) ? path.relative(paths.root, view.icon) : view.icon), 0, 0, 32, 32), 220 - 16, 20 - 16);
  return target;
}

export interface WonderNewsView {
  background: number;
  title: string;
  /** Até 10 linhas (já quebradas). */
  body: string[];
  /** scrollOffset: quantas linhas de 16 pixels a notícia desceu. */
  scroll?: number;
}

/** scrollEnd: as linhas depois da oitava. */
export function newsScrollEnd(lines: number): number {
  return Math.max(0, Math.min(NEWS_BODY_LINES, lines) - NEWS_VISIBLE_LINES);
}

export async function composeWonderNews(view: WonderNewsView): Promise<RgbaImage> {
  const set = await fonts();
  const target = createImage(240, 160);
  const background = await image(DIR + "news-" + bg(view.background) + ".png");
  const end = newsScrollEnd(view.body.length);
  const scroll = Math.max(0, Math.min(end, Math.trunc(view.scroll ?? 0)));
  const shift = scroll * 16;
  blit(target, cropImage(background, 0, 24 + shift, 240, Math.min(136, background.height - 24 - shift)), 0, 24);
  blit(target, cropImage(background, 0, 0, 240, 24), 0, 0);
  const titleTokens = encodeText(view.title, set.charmap);
  const titleX = Math.max(0, Math.floor((224 - measureText(titleTokens, set.faces, "normal")) / 2));
  drawText(target, titleTokens, { fonts: set.faces, font: "normal", x: NEWS_TITLE.x + titleX, y: NEWS_TITLE.y + 6, colors: TITLE, clip: NEWS_TITLE });
  view.body.slice(0, NEWS_BODY_LINES).forEach((line, index) => {
    drawText(target, encodeText(line, set.charmap), { fonts: set.faces, font: "normal", x: NEWS_BODY.x, y: NEWS_BODY.y + 16 * index + 2 - shift, colors: BODY, clip: { x: NEWS_BODY.x, y: NEWS_CLIP.y, width: NEWS_BODY.width, height: NEWS_CLIP.height } });
  });
  if (end) {
    const up = cropImage(await image(DIR + "scroll-arrow.png"), 0, 16, 16, 16);
    if (scroll > 0) blit(target, up, 232 - 8, 24 - 8);
    if (scroll < end) blit(target, flipVertical(up), 232 - 8, 152 - 8);
  }
  return target;
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/** O menu principal: só as opções que o Discord tem (o EXIT do jogo vira o botão Voltar). */
export const MENU_OPTIONS = ["WONDER CARDS", "WONDER NEWS"] as const;
const MENU_ROW = 14;

/** DrawStdWindowFrame com a moldura do campo (assets/pc/window.png): cantos, bordas e o miolo branco. */
async function drawFrame(target: RgbaImage, left: number, top: number, width: number, height: number): Promise<void> {
  const frame = await image("assets/pc/window.png");
  const tile = (index: number, x: number, y: number) => blit(target, frame, x * 8, y * 8, { sx: (index % 3) * 8, sy: Math.floor(index / 3) * 8, width: 8, height: 8 });
  tile(0, left - 1, top - 1);
  tile(2, left + width, top - 1);
  tile(6, left - 1, top + height);
  tile(8, left + width, top + height);
  for (let x = left; x < left + width; x++) {
    tile(1, x, top - 1);
    tile(7, x, top + height);
  }
  for (let y = top; y < top + height; y++) {
    tile(3, left - 1, y);
    tile(5, left + width, y);
  }
  fillRect(target, left * 8, top * 8, width * 8, height * 8, WHITE);
}

/**
 * O menu do Mystery Gift (mystery_gift_menu.c): o xadrez do BG3, "MYSTERY GIFT" na janela 0 (2,2; branco com sombra
 * cinza, sTextColors_TopMenu) e a lista de MysteryGift_HandleThreeOptionMenu no meio (sWindowTemplate_ThreeOptions na
 * linha 5, largura ((texto + 9) / 8 + 2) & ~1 centrada, item_X 8 e o cursor na coluna 0).
 */
export async function composeMysteryGiftMenu(cursor = 0): Promise<RgbaImage> {
  const set = await fonts();
  const target = createImage(240, 160);
  blit(target, await image(DIR + "menu.png"), 0, 0);
  drawText(target, encodeText("MYSTERY GIFT", set.charmap), { fonts: set.faces, font: "normal", x: 2, y: 2, colors: TITLE });
  const widest = Math.max(...MENU_OPTIONS.map((option) => measureText(encodeText(option, set.charmap), set.faces, "normal")));
  const width = (Math.floor((widest + 9) / 8) + 2) & ~1;
  const left = Math.floor((30 - width) / 2);
  const top = 5;
  await drawFrame(target, left, top, width, Math.ceil((MENU_OPTIONS.length * MENU_ROW) / 8));
  MENU_OPTIONS.forEach((option, index) => drawText(target, encodeText(option, set.charmap), { fonts: set.faces, font: "normal", x: left * 8 + 8, y: top * 8 + index * MENU_ROW, colors: BODY }));
  drawText(target, encodeText("▶", set.charmap), { fonts: set.faces, font: "normal", x: left * 8, y: top * 8 + Math.max(0, Math.min(MENU_OPTIONS.length - 1, cursor)) * MENU_ROW, colors: BODY });
  return target;
}

export async function renderMysteryGiftMenu(cursor = 0, scale = 3): Promise<Buffer> {
  return encodePng(await composeMysteryGiftMenu(cursor), scale);
}

export async function renderWonderCard(view: WonderCardView, scale = 3): Promise<Buffer> {
  return encodePng(await composeWonderCard(view), scale);
}

export async function renderWonderNews(view: WonderNewsView, scale = 3): Promise<Buffer> {
  return encodePng(await composeWonderNews(view), scale);
}
