import { readFile } from "node:fs/promises";
import type { Gender } from "../../domain/personality.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { relabel, type Relabel } from "../battle-render/relabel.js";
import { paths } from "../../shared/paths.js";
import { FRIENDS_WALLPAPER, friendsWallpaper, type FriendsWallpaper } from "../hoenn-render/wallpaper.js";
import { emeraldKit, hoennManifest, type GameArt } from "../hoenn-render/kit.js";
import { PC_BOX_COUNT, PC_BOX_SIZE } from "../trainers/storage.js";

/** Um Pokémon no PC: ícone na caixa ou na equipe e, com o cursor em cima, a foto e os dados à esquerda. */
export interface PcMon {
  name: string;
  /** Nome da espécie (vai em maiúsculas depois da barra, como gSpeciesNames). */
  speciesName: string;
  level: number;
  gender: Gender;
  heldItem?: string | null;
  /** Ícone 32x64 do jogo (usa o quadro 0). */
  icon?: string;
  /** Sprite de frente 64x64. */
  pic?: string;
  /** Ovo: SetDisplayMonData mostra só o nome (gText_EggNickname), sem espécie, gênero, nível nem item. */
  egg?: boolean;
  /** Marcas (bit 0 círculo, 1 quadrado, 2 triângulo, 3 coração): o Emerald mostra embaixo dos dados. */
  markings?: number;
}

export type PcCursor = { area: "box"; index: number } | { area: "party"; index: number } | { area: "close" };

export interface PcScreen extends Pick<GameArt, "versionGroup"> {
  /** friends: no Emerald, o desenho, o ícone e as cores do papel de parede da Walda (o de número FRIENDS_WALLPAPER). */
  box: { name: string; wallpaper: number; mons: (PcMon | null)[]; friends?: FriendsWallpaper };
  party: PcMon[];
  /** Painel da equipe aberto (ShowPartyMenu) por cima da caixa. */
  showParty: boolean;
  cursor: PcCursor;
}

export const PC_BOX_COLUMNS = 6;
/** ResetPokemonStorageSystem: 14 caixas, papéis de parede padrão em ciclo de 4 (floresta, cidade, deserto, savana). */
export { PC_BOX_COUNT, PC_BOX_SIZE };
export const PC_TEXT = { box: (n: number) => "CAIXA " + n } as const;
export const pcDefaultWallpaper = (box: number) => box % 4;
/** BOX_NAME_LENGTH: o nome de uma caixa tem até 8 letras. */
export const PC_BOX_NAME_LENGTH = 8;
/** Os 16 papéis de parede do FRLG, na ordem dos arquivos (gWallpaperTable). */
export const PC_WALLPAPERS = ["Floresta", "Cidade", "Deserto", "Savana", "Rochedo", "Vulcão", "Neve", "Caverna", "Praia", "Fundo do mar", "Rio", "Céu", "Bolinhas", "Centro Pokémon", "Máquina", "Simples"] as const;

const KANTO_DIR = "assets/pc/";
const EMERALD_DIR = "assets/hoenn/pc/";
// sBgTemplates/sWindowTemplates[0]: janela dos dados em (0, 88), 72x56
const INFO = { x: 0, y: 88, width: 72, height: 56 };
// CreateDisplayMonSprite: centro em (40, 48)
const PIC = { x: 8, y: 16 };
const WALLPAPER = { x: 80, y: 16 };
const PARTY_X = 80;
const CLOSE_X = 168;
// sBoxTitleColors: sombra RGB(7, 7, 7) e texto branco; o título fica centrado em DISPLAY_WIDTH - 64 (GetBoxTitleBaseX)
const TITLE_COLORS = { fg: [255, 255, 255] as Rgb, shadow: [57, 57, 57] as Rgb };

// Os botões desenhados em inglês: CLOSE BOX (normal e apagado) e PARTY POKéMON (painel fechado)
const WHITE: Rgb = [255, 255, 255];
const LABELS: Record<string, Relabel[]> = {
  "close.png": [
    { box: [4, 4, 64, 9], ref: 5, text: "FECHAR", center: [4, 67], top: 5, fg: WHITE, shadow: [123, 180, 213] },
    { box: [4, 20, 64, 9], ref: 5, text: "FECHAR", center: [4, 67], top: 21, fg: [123, 180, 213] },
  ],
  "party.png": [{ box: [5, 163, 63, 9], ref: 5, text: "EQUIPE", center: [4, 67], top: 164, fg: WHITE, shadow: [115, 189, 98] }],
};
// O botão CANCEL do painel da equipe (32x12 em 56,138 do painel) não tem botão no Discord (fecha-se o painel no select):
// fica coberto pelo fundo listrado do próprio painel, das mesmas linhas mais à esquerda.
const PARTY_CANCEL = { x: 56, y: 138, width: 32, height: 12, fillX: 16 };
const relabeled = new WeakSet<RgbaImage>();

interface Palette {
  window: Rgb[];
}
let palette: Promise<Palette> | undefined;

/** GetCursorCoordsByPos: centro do sprite da mão (32x32). */
export function pcCursorPoint(cursor: PcCursor): { x: number; y: number } {
  if (cursor.area === "box") return { x: (cursor.index % PC_BOX_COLUMNS) * 24 + 100, y: Math.floor(cursor.index / PC_BOX_COLUMNS) * 24 + 32 };
  if (cursor.area === "party") return cursor.index === 0 ? { x: 104, y: 52 } : cursor.index >= 6 ? { x: 152, y: 132 } : { x: 152, y: (cursor.index - 1) * 24 + 4 };
  return { x: 208, y: 14 };
}

export async function composePcScreen(screen: PcScreen): Promise<RgbaImage> {
  const battle = await loadDefaultBattleAssets();
  const emerald = screen.versionGroup === "emerald";
  const DIR = emerald ? EMERALD_DIR : KANTO_DIR;
  const fonts = emerald ? (await emeraldKit()).fonts : await battle.fontSet("firered-leafgreen");
  const colors = emerald ? hoennManifest<Palette>("pc") : await (palette ??= readFile(paths.resolve(KANTO_DIR + "text.json"), "utf8").then((text) => JSON.parse(text) as Palette));
  const image = async (file: string) => {
    const loaded = await battle.image(file);
    const labels = LABELS[file.slice(DIR.length)];
    if (file.startsWith(DIR) && labels && !relabeled.has(loaded)) {
      relabel(loaded, fonts, labels);
      relabeled.add(loaded);
    }
    return loaded;
  };
  const target = createImage(240, 160);
  const print = (font: string, text: string, x: number, y: number, textColors: { fg: Rgb; shadow: Rgb }) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x, y, colors: { ...textColors, bg: null } });
  const icon = async (mon: PcMon, centerX: number, centerY: number) => {
    if (!mon.icon) return;
    const sheet = await image(mon.icon).catch(() => undefined);
    if (sheet) blit(target, cropImage(sheet, 0, 0, 32, 32), centerX - 16, centerY - 16);
  };

  blit(target, await image(DIR + "bg.png"), 0, 0);
  const friends = emerald && screen.box.wallpaper === FRIENDS_WALLPAPER ? screen.box.friends : undefined;
  blit(target, friends ? await friendsWallpaper(friends) : await image(DIR + "wallpapers/" + (((screen.box.wallpaper % 16) + 16) % 16) + ".png"), WALLPAPER.x, WALLPAPER.y);

  const displayed = screen.cursor.area === "box" ? screen.box.mons[screen.cursor.index] : screen.cursor.area === "party" ? screen.party[screen.cursor.index] : undefined;
  // UpdateWaveformAnimation: "PKMN DATA" aceso só com um Pokémon na tela
  blit(target, cropImage(await image(DIR + "pkmn-data.png"), 0, displayed ? 0 : 16, 64, 16), 8, 0);

  // CreateWaveformSprites: a ondinha dos dois lados do título, parada sem Pokémon na tela
  if (emerald) {
    const waves = await image(DIR + "waveform.png");
    for (const side of [0, 1]) blit(target, cropImage(waves, 0, (side * 2 + (displayed ? 1 : 0)) * 8, 16, 8), side * 63, 5);
  }

  // título da caixa (InitBoxTitle) e as setas (CreateBoxScrollArrows: x 92 e 228, y 28)
  const title = encodeText(screen.box.name, fonts.charmap);
  print("normal", screen.box.name, 240 - 64 - Math.floor(measureText(title, fonts.faces, "normal") / 2), 21, TITLE_COLORS);
  const arrows = await image(DIR + "arrows.png");
  blit(target, cropImage(arrows, 0, 0, 8, 16), 88, 20);
  blit(target, cropImage(arrows, 0, 16, 8, 16), 224, 20);
  for (const [index, mon] of screen.box.mons.slice(0, PC_BOX_SIZE).entries()) {
    if (mon) await icon(mon, (index % PC_BOX_COLUMNS) * 24 + 100, Math.floor(index / PC_BOX_COLUMNS) * 24 + 44);
  }

  // botões de cima (CLOSE BOX) e o painel da equipe: fechado só mostra as linhas 20-21 (PARTY POKéMON)
  blit(target, cropImage(await image(DIR + "close.png"), 0, screen.cursor.area === "close" ? 16 : 0, 72, 16), CLOSE_X, 0);
  const party = await image(DIR + "party.png");
  if (screen.showParty) {
    blit(target, cropImage(party, 0, 0, 96, 160), PARTY_X, 0);
    blit(target, cropImage(party, PARTY_CANCEL.fillX, PARTY_CANCEL.y, PARTY_CANCEL.width, PARTY_CANCEL.height), PARTY_X + PARTY_CANCEL.x, PARTY_CANCEL.y);
    const [filled, empty] = await Promise.all([image(DIR + "slot-filled.png"), image(DIR + "slot-empty.png")]);
    // SetPartySlotTilemap: slots 1-5 em (7, 3 * (pos - 1) + 1) do painel
    for (let slot = 1; slot < 6; slot++) blit(target, screen.party[slot] ? filled : empty, PARTY_X + 56, 8 + (slot - 1) * 24);
    // CreatePartyMonsSprites: (104, 64) e (152, 16 + 24 * (i - 1))
    for (const [index, mon] of screen.party.slice(0, 6).entries()) await icon(mon, index === 0 ? 104 : 152, index === 0 ? 64 : 16 + (index - 1) * 24);
  } else blit(target, cropImage(party, 0, 160, 96, 16), PARTY_X, 0);

  // PrintDisplayMonInfo: apelido, /ESPÉCIE, gênero e nível, item (FONT_SMALL)
  const [, background, text, shadow, male, maleShadow, female, femaleShadow] = colors.window;
  fillRect(target, INFO.x, INFO.y, INFO.width, INFO.height, background!);
  if (displayed) {
    if (displayed.pic) {
      const pic = await image(displayed.pic).catch(() => undefined);
      if (pic) blit(target, cropImage(pic, 0, 0, 64, 64), PIC.x, PIC.y);
    }
    const plain = { fg: text!, shadow: shadow! };
    if (emerald) blit(target, cropImage(await image(DIR + "markings.png"), 0, (displayed.markings ?? 0) * 8, 32, 8), 24, 146);
    // PrintDisplayMonInfo: no Emerald a espécie e o nível vão na FONT_SHORT, 1 pixel mais para baixo, e o item 1 mais para cima
    const [short, speciesY, levelY, itemY] = emerald ? (["short", 15, 29, 43] as const) : (["normal", 14, 28, 44] as const);
    print("normal", displayed.name, INFO.x + 6, INFO.y, plain);
    if (displayed.egg) return finish();
    print(short, "/" + displayed.speciesName.toUpperCase(), INFO.x + 6, INFO.y + speciesY, plain);
    const symbol = /[♂♀]/.test(displayed.name) ? "genderless" : displayed.gender;
    const sign = symbol === "male" ? "♂" : symbol === "female" ? "♀" : " ";
    if (sign !== " ") print(short, sign, INFO.x + 10, INFO.y + levelY, symbol === "male" ? { fg: male!, shadow: maleShadow! } : { fg: female!, shadow: femaleShadow! });
    const signWidth = measureText(encodeText(sign, fonts.charmap), fonts.faces, short);
    print(short, " {LV_2}" + displayed.level, INFO.x + 10 + signWidth, INFO.y + levelY, plain);
    if (displayed.heldItem) print("small", displayed.heldItem.toUpperCase(), INFO.x + 6, INFO.y + itemY, plain);
  }

  return finish();

  // a mão (CreateCursorSprites, quadro 0) e a sombra dela na caixa (SpriteCB_CursorShadow: 20 px abaixo)
  async function finish(): Promise<RgbaImage> {
    const point = pcCursorPoint(screen.cursor);
    if (screen.cursor.area === "box") blit(target, await image(DIR + "cursor-shadow.png"), point.x - 8, point.y + 20 - 8);
    blit(target, cropImage(await image(DIR + "cursor.png"), 0, 0, 32, 32), point.x - 16, point.y - 16);
    return target;
  }
}

/** PNG do PC (240x160 ampliado 3x). */
export async function renderPcScreen(screen: PcScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composePcScreen(screen), scale);
}
