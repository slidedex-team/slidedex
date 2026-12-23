import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { centerX, drawArrows, drawMenu, drawDialogue, drawWindow, emeraldKit, fitFont, hoennImage, hoennManifest, ink, listTop, print, rightX, windowInk, wrap, type EmeraldKit } from "./kit.js";
import { drawPartyBalls, drawPic, drawSparkles, paintConditionGraph, POKENAV_TEXT, printMon, type PokenavCondition, type PokenavMon } from "./pokenav.js";

/** O POKéBLOCK CASE (pokeblock.c) e a tela de dar um Pokéblock (use_pokeblock.c) do Emerald. */

const part = (file: string) => hoennImage("pokeblock/" + file + ".png");
/** MAX_MENU_ITEMS */
const CASE_ROWS = 9;

export interface PokeblockCaseScreen {
  blocks: { name: string; level: number }[];
  /** O escolhido; blocks.length é a última linha (guardar o estojo). */
  cursor: number;
  /** O que está mudando de lugar (a linha vermelha). */
  swap?: number | undefined;
  /** O que a caixa de baixo mostra do escolhido: quais dos cinco sabores ele tem e a textura. */
  info?: { flavors: boolean[]; feel: number } | undefined;
  flavorNames: readonly string[];
  /** A fala na caixa de baixo e, se ela pergunta, SIM e NÃO. */
  message?: string | undefined;
  yesno?: boolean | undefined;
  frame?: number;
}

export async function composePokeblockCase(screen: PokeblockCaseScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  blit(target, await part("case"), 0, 0);
  const text = windowInk(kit);
  const title = "POKéBLOCK CASE";
  const titleFont = fitFont(kit, title, 72);
  print(target, kit, titleFont, title, 16 + centerX(kit, titleFont, title, 72), 9, text);
  // FEEL faz parte do desenho: a palavra em português cobre a do jogo
  fillRect(target, 55, 138, 26, 12, [target.data[(140 * 240 + 84) * 4]!, target.data[(140 * 240 + 84) * 4 + 1]!, target.data[(140 * 240 + 84) * 4 + 2]!]);
  print(target, kit, "narrow", "TEXTURA", 55, 137, text);
  for (const [index, name] of screen.flavorNames.entries()) {
    const [x, y] = [Math.floor(index / 3) * 48 + 8, (index % 3) * 16 + 104];
    if (screen.info?.flavors[index]) blit(target, await part("case-flavor-" + index), x, y);
    print(target, kit, "normal", name, x + 8, y + 1, text);
  }
  if (screen.info) print(target, kit, "normal", String(screen.info.feel), 88 + 4 + rightX(kit, "normal", String(screen.info.feel), 12), 137, text);
  blit(target, await part("case-device"), 24, 32);

  const total = screen.blocks.length + 1;
  const top = listTop(screen.cursor, total, CASE_ROWS);
  const line = async (row: number, color: "blue" | "red") => {
    const tile = await part("case-line-" + color);
    for (let x = 0; x < 14; x++) for (let y = 0; y < 2; y++) blit(target, tile, 120 + x * 8, (row * 2 + 1 + y) * 8);
  };
  if (screen.swap === undefined) await line(screen.cursor - top, "blue");
  else if (screen.swap >= top && screen.swap < top + CASE_ROWS) await line(screen.swap - top, "red");
  for (let row = 0; row < CASE_ROWS && top + row < total; row++) {
    const block = screen.blocks[top + row];
    const name = block?.name ?? "Guardar o CASE.";
    print(target, kit, fitFont(kit, name, block ? 85 : 110, ["narrow", "small"]), name, 121, 9 + row * 16, text);
    if (block) print(target, kit, "narrow", "{LV}" + block.level, 121 + 0x57, 9 + row * 16, text);
  }
  if (!screen.message) await drawArrows(target, top > 0, top + CASE_ROWS < total, { x: 176, top: 8, bottom: 152 });
  if (screen.message) await drawDialogue(target, kit, screen.message);
  if (screen.yesno) await drawMenu(target, kit, { left: 21, top: 9, width: 5, options: ["SIM", "NÃO"], cursor: 0 }, screen.frame);
  return target;
}

export interface UsePokeblockScreen {
  mon: PokenavMon & { pic: string; condition: Record<PokenavCondition, number>; sheen: number; nature: string };
  party: { size: number; index: number };
  /** As condições que subiram: UP em cima de cada uma. */
  up?: readonly PokenavCondition[] | undefined;
  message?: string | undefined;
  yesno?: boolean | undefined;
  frame?: number;
}

/** sUpDownCoordsOnGraph */
const UP_AT: Record<PokenavCondition, readonly [number, number]> = { cool: [156, 36], tough: [117, 59], smart: [117, 118], cute: [197, 118], beauty: [197, 59] };

/** A faixa CONDITION em português: cada linha dela tem uma cor só. */
async function drawTitle(target: RgbaImage, kit: EmeraldKit): Promise<void> {
  const halves = await part("use-title");
  const title = createImage(128, 32);
  blit(title, cropImage(halves, 0, 0, 64, 32), 0, 0);
  blit(title, cropImage(halves, 0, 32, 64, 32), 64, 0);
  for (let y = 0; y < 32; y++) for (let x = 1; x < 86; x++) title.data.set(title.data.subarray((y * 128 + 1) * 4, (y * 128 + 2) * 4), (y * 128 + x) * 4);
  const text = POKENAV_TEXT.header.condition;
  print(title, kit, "narrow", text, 1 + centerX(kit, "narrow", text, 85), 4, { fg: [255, 255, 255], shadow: [82, 82, 74] });
  blit(target, title, 0, 1);
}

export async function composeUsePokeblock(screen: UsePokeblockScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  const { text: colors } = hoennManifest<{ text: Rgb[] }>("pokeblock");
  const { mon } = screen;
  blit(target, await part("use"), 0, 0);
  paintConditionGraph(target, mon.condition);
  const text = ink(colors, 8, 9);
  printMon({ target, kit }, mon, 104, 9, text, { male: ink(colors, 4, 5), female: ink(colors, 6, 7) });
  print(target, kit, "normal", POKENAV_TEXT.inParty, 104, 25, text);
  const nature = "NATUREZA/" + mon.nature;
  print(target, kit, fitFont(kit, nature, 82), nature, 2, 113, ink(colors, 8, 1));
  // sMonFrame: a moldura e o Pokémon 34 pixels mais para cima que no PokéNav
  await drawPic(target, mon.pic, 38, 70);
  await drawPartyBalls(target, screen.party);
  await drawSparkles(target, mon.sheen, 70);
  await drawTitle(target, kit);
  const up = screen.up?.length ? cropImage(await part("use-up-down"), 0, 0, 32, 16) : undefined;
  if (up) for (const condition of screen.up!) blit(target, up, UP_AT[condition][0] - 16, UP_AT[condition][1] - 8);
  if (screen.message) {
    await drawWindow(target, kit, { left: 1, top: 17, width: 28, height: 2 }, screen.frame);
    print(target, kit, fitFont(kit, screen.message, 224), wrap(kit, fitFont(kit, screen.message, 224), screen.message, 224, 1), 8, 137, windowInk(kit));
  }
  if (screen.yesno) await drawMenu(target, kit, { left: 24, top: 11, width: 5, options: ["SIM", "NÃO"], cursor: 0 }, screen.frame);
  return target;
}

export const renderPokeblockCase = async (screen: PokeblockCaseScreen, scale = 3): Promise<Buffer> => encodePng(await composePokeblockCase(screen), scale);
export const renderUsePokeblock = async (screen: UsePokeblockScreen, scale = 3): Promise<Buffer> => encodePng(await composeUsePokeblock(screen), scale);
