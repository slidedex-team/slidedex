import { blit, cloneImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { centerX, emeraldKit, fitFont, frameOf, hoennImage, hoennManifest, ink, print, rightX, type EmeraldFont, type EmeraldKit, type Ink } from "./kit.js";

/** A chave e as fichas do Battle Dome (battle_dome.c). */
export interface DomeTree {
  title: string;
  /** Os 16 pela colocação no torneio, com a linha da chave de cada um. */
  trainers: { name: string; row: number; state: "in" | "out" | "player" }[];
  /** As linhas acesas, na ordem em que o jogo as desenha: coluna, linha e tile. */
  lines: readonly (readonly [number, number, number])[];
  /** Na chave que dá para navegar: a posição do cursor (as Poké Balls de 0 a 30). */
  cursor?: number;
}

export interface DomeSide {
  name: string;
  /** O arquivo da foto em assets/battle/emerald/trainers/front. */
  /** O nome do desenho; o de quem joga vem com o visual ("leaf@código"). */
  pic: string;
  species: number[];
}

export interface DomeArrows {
  vertical: boolean;
  left: boolean;
  right: boolean;
}

export interface DomeTrainerCard extends DomeSide {
  speciesNames: string[];
  /** A chance no torneio, o estilo de batalha e os atributos. */
  texts: string[];
  arrows?: DomeArrows;
}

export interface DomeMatchCard {
  title: string;
  text: string;
  sides: (DomeSide & { lost: boolean })[];
  arrows?: DomeArrows;
}

/** sTourneyTreePokeballCoords: o centro de cada Poké Ball. */
const TRAINER_BALLS = Array.from({ length: 16 }, (_, row) => [row < 8 ? 68 : 172, 33 + (row % 8) * 16]);
const MATCH_BALLS = [
  [87, 41], [87, 73], [87, 105], [87, 137], [153, 41], [153, 73], [153, 105], [153, 137],
  [95, 57], [95, 121], [145, 57], [145, 121],
  [103, 89], [137, 89],
  [120, 89],
];
const BALLS = [...TRAINER_BALLS, ...MATCH_BALLS] as [number, number][];
/** LINE_H: o primeiro tile de dome-lines.png. */
const FIRST_LINE_TILE = 0x21;
const PICTURE = 64;
const ICON = 32;
const TILE = 8;

const piece = (name: string) => hoennImage("frontier/dome-" + name + ".png");

interface Colors {
  white: Ink;
  out: Ink;
  player: Ink;
  gray: Rgb;
}

/** gBattleWindowTextPalette: branco (TEXT_DYNAMIC_COLOR_5), cinza de quem saiu (_2) e o laranja do jogador. */
function colorsOf(): Colors {
  const { domeText, domeOut } = hoennManifest<{ domeText: Rgb[]; domeOut: Rgb }>("frontier");
  return { white: ink(domeText, 14, 13), out: ink(domeText, 11, 13), player: ink(domeText, 3, 4), gray: domeOut };
}

/** A paleta 3 de tourney_buttons.pal, toda da mesma cor: quem perdeu vira uma silhueta. */
function silhouette(image: RgbaImage, [r, g, b]: Rgb): RgbaImage {
  const out = cloneImage(image);
  for (let at = 0; at < out.data.length; at += 4) if (out.data[at + 3]) out.data.set([r, g, b], at);
  return out;
}

function flipped(source: RgbaImage, vertical: boolean): RgbaImage {
  const out = cloneImage(source);
  const { width, height } = source;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((vertical ? height - 1 - y : y) * width + (vertical ? x : width - 1 - x)) * 4;
      out.data.set(source.data.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return out;
}

async function picture(target: RgbaImage, kit: EmeraldKit, pic: string, x: number, y: number, out?: Rgb): Promise<void> {
  const image = cropImage(await kit.battle.image("assets/battle/emerald/trainers/front/" + pic.replace(/@|$/, ".png$&")), 0, 0, PICTURE, PICTURE);
  blit(target, out ? silhouette(image, out) : image, x - PICTURE / 2, y - PICTURE / 2);
}

async function icon(target: RgbaImage, kit: EmeraldKit, species: number, x: number, y: number, out?: Rgb): Promise<void> {
  const image = cropImage(await kit.battle.image("assets/pc/icons/" + String(species).padStart(4, "0") + ".png"), 0, 0, ICON, ICON);
  blit(target, out ? silhouette(image, out) : image, x - ICON / 2, y - ICON / 2);
}

function centered(target: RgbaImage, kit: EmeraldKit, text: string, x: number, y: number, width: number, colors: Ink, fonts: EmeraldFont[] = ["short", "narrow", "small"]): void {
  const font = fitFont(kit, text, width, fonts);
  print(target, kit, font, text, x + centerX(kit, font, text, width), y, colors);
}

async function arrows(target: RgbaImage, shown: DomeArrows | undefined): Promise<void> {
  if (!shown) return;
  const [up, right] = await Promise.all([piece("arrow-up"), piece("arrow-right")]);
  if (shown.vertical) {
    blit(target, up, 112, 0);
    blit(target, flipped(up, true), 112, 152);
  }
  if (shown.left) blit(target, flipped(right, false), 2, 72);
  if (shown.right) blit(target, right, 230, 72);
}

export async function composeDomeTree(tree: DomeTree): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const colors = colorsOf();
  const [glow, base, tiles, balls] = await Promise.all([piece("glow"), piece("tree"), piece("lines"), piece("balls")]);
  const target = cloneImage(glow);
  blit(target, base, 0, 0);
  for (const [column, row, tile] of tree.lines) {
    // o tile aceso troca o do desenho, e o brilho aparece pelos pontos vazios dele
    const [x, y] = [column * TILE, row * TILE];
    blit(target, glow, x, y, { sx: x, sy: y, width: TILE, height: TILE });
    blit(target, tiles, x, y, { sx: 0, sy: (tile - FIRST_LINE_TILE) * TILE, width: TILE, height: TILE });
  }
  centered(target, kit, tree.title, 64, 9, 112, colors.white);
  for (const { name, row, state } of tree.trainers) {
    const y = 24 + (row % 8) * 16;
    const font = fitFont(kit, name, 61, ["short", "narrow", "small"]);
    print(target, kit, font, name, row < 8 ? rightX(kit, font, name, 61) : 179, y, state === "in" ? colors.white : colors[state]);
  }
  if (tree.cursor !== undefined) BALLS.forEach(([x, y], index) => blit(target, frameOf(balls, index === tree.cursor ? 1 : 0, 16), x - 8, y - 8));
  return target;
}

/** DisplayTrainerInfoOnCard */
export async function composeDomeTrainerCard(card: DomeTrainerCard): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const { white } = colorsOf();
  const target = cloneImage(await piece("trainer"));
  await picture(target, kit, card.pic, 48, 64);
  const icons = [[104, 38], [136, 62], [104, 78]] as const;
  for (const [index, species] of card.species.entries()) {
    const [x, y] = icons[index]!;
    await icon(target, kit, species, x, y);
  }
  centered(target, kit, card.name, 16, 16, 208, white);
  const names = [[128, 40, 64], [159, 60, 65], [128, 80, 64]] as const;
  card.speciesNames.forEach((name, index) => {
    const [x, y, width] = names[index]!;
    print(target, kit, fitFont(kit, name, width, ["short", "narrow", "small"]), name, x, y, white);
  });
  card.texts.forEach((text, index) => print(target, kit, fitFont(kit, text, 208), text, 16, 100 + index * 16, white));
  await arrows(target, card.arrows);
  return target;
}

/** DisplayMatchInfoOnCard */
export async function composeDomeMatchCard(card: DomeMatchCard): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const { white, gray } = colorsOf();
  const target = cloneImage(await piece("match"));
  const places = [{ picture: 48, icons: 96, name: 16 }, { picture: 192, icons: 144, name: 160 }];
  for (const [index, side] of card.sides.entries()) {
    const place = places[index]!;
    const out = side.lost ? gray : undefined;
    await picture(target, kit, side.pic, place.picture, 88, out);
    for (const [slot, species] of side.species.entries()) await icon(target, kit, species, place.icons, 56 + slot * 24, out);
    centered(target, kit, side.name, place.name, 42, 64, white);
  }
  print(target, kit, fitFont(kit, card.text, 208), card.text, 16, 128, white);
  centered(target, kit, card.title, 40, 18, 160, white);
  await arrows(target, card.arrows);
  return target;
}

export type DomeScreen = { tree: DomeTree } | { trainer: DomeTrainerCard } | { match: DomeMatchCard };

export async function renderDomeScreen(screen: DomeScreen, options: { scale?: number } = {}): Promise<Buffer> {
  const image = await ("tree" in screen ? composeDomeTree(screen.tree) : "trainer" in screen ? composeDomeTrainerCard(screen.trainer) : composeDomeMatchCard(screen.match));
  return encodePng(image, options.scale ?? 3);
}
