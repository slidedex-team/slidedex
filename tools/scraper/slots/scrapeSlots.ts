import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Slot machine do Game Corner (src/slot_machine.c, versão FireRed): o gabinete no BG2 (bg.png + bg.bin com sBg_Pal), as
 * linhas acesas (sBgPal_MatchLines na paleta 5), as luzes de prêmio (sBgPal_PayoutLight na paleta 1), os botões
 * apertados (button_pressed nos tiles 0xC0), a tabela de combinações do BG1 e os sprites: símbolos dos rolos,
 * Clefairy, dígitos e os ícones de botão (keypad_icons na paleta da janela 2, a barra de cima).
 */
const DIR = "graphics/slot_machine";
const OUT = path.join(paths.assets, "slot-machine");

/** sLineTiles_*: os tiles de cada linha no tilemap do BG2 (32 tiles por linha). */
export const SLOT_LINE_TILES: readonly (readonly number[])[] = [
  [0x00a4, 0x00a5, 0x00a6, 0x00c4, 0x00c5, 0x00c6, 0x00c7, 0x00e7, 0x012c, 0x014c, 0x0191, 0x01b1, 0x01f6, 0x0216, 0x0217, 0x0218, 0x0219, 0x0237, 0x0238, 0x0239],
  [0x00e4, 0x00e5, 0x00e6, 0x00f7, 0x00f8, 0x00f9, 0x0104, 0x0105, 0x0106, 0x0107, 0x010c, 0x0111, 0x0116, 0x0117, 0x0118, 0x0119, 0x0124, 0x0125, 0x0126, 0x0137, 0x0138, 0x0139],
  [0x0144, 0x0145, 0x0146, 0x0157, 0x0158, 0x0159, 0x0164, 0x0165, 0x0166, 0x0167, 0x016c, 0x0171, 0x0176, 0x0177, 0x0178, 0x0179, 0x0184, 0x0185, 0x0186, 0x0197, 0x0198, 0x0199],
  [0x01a4, 0x01a5, 0x01a6, 0x01b7, 0x01b8, 0x01b9, 0x01c4, 0x01c5, 0x01c6, 0x01c7, 0x01cc, 0x01d1, 0x01d6, 0x01d7, 0x01d8, 0x01d9, 0x01e4, 0x01e5, 0x01e6, 0x01f7, 0x01f8, 0x01f9],
  [0x0204, 0x0205, 0x0206, 0x0224, 0x0225, 0x0226, 0x01e7, 0x0207, 0x018c, 0x01ac, 0x0131, 0x0151, 0x00d6, 0x00f6, 0x00b7, 0x00b8, 0x00b9, 0x00d7, 0x00d8, 0x00d9],
];

/** sReelIconPaletteTags (FireRed): 7, Rocket e cereja na 2; Pikachu e Psyduck na 0; Magnemite na 4; Shellder na 3. */
const ICON_PALETTES = [2, 2, 0, 0, 2, 4, 3];

/** sKeypadIcons: tile inicial e largura (todos com 12 de altura). */
const KEYPAD = { a: [0x0, 8], b: [0x1, 8], down: [0xd, 8], leftright: [0x21, 8] } as const;

function withPalette(tilemap: Uint8Array, entries: readonly number[], palette: number): Uint8Array {
  const copy = new Uint8Array(tilemap);
  for (const index of entries) {
    const entry = copy[index * 2]! | (copy[index * 2 + 1]! << 8);
    const next = (entry & 0x0fff) | (palette << 12);
    copy[index * 2] = next & 0xff;
    copy[index * 2 + 1] = next >> 8;
  }
  return copy;
}

function onlyPalette(tilemap: Uint8Array, palette: number): Uint8Array {
  const copy = new Uint8Array(tilemap.length);
  for (let i = 0; i < tilemap.length; i += 2) {
    const entry = tilemap[i]! | (tilemap[i + 1]! << 8);
    if (entry >> 12 === palette) copy.set([tilemap[i]!, tilemap[i + 1]!], i);
  }
  return copy;
}

export async function scrapeSlotMachineAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  const write = async (name: string, image: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(image));
    written++;
  };
  let written = 0;

  const bg = await png(`${DIR}/firered/bg.png`);
  const bgBanks: Palette[] = [];
  for (let i = 0; i < bg.palette.length; i += 16) bgBanks.push(bg.palette.slice(i, i + 16));
  const [matchLines] = await pal(`${DIR}/firered/match_lines.pal`);
  const lights = await pal(`${DIR}/firered/payout_lights.pal`);
  const tiles = sliceTiles(bg);
  const pressed = sliceTiles(await png(`${DIR}/firered/button_pressed.png`));
  pressed.forEach((tile, i) => (tiles[0xc0 + i] = tile));
  const tilemap = new Uint8Array(await source.readBinary(`${DIR}/firered/bg.bin`));
  const allLines = SLOT_LINE_TILES.flat();
  const render = (map: Uint8Array, palettes: (slot: number) => Palette | undefined) => crop(renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 20, palettes }), 0, 0, 240, 160);
  const banks = (slot: number) => (slot === 5 ? matchLines : bgBanks[slot]);
  await write("cabinet.png", render(withPalette(tilemap, allLines, 4), banks));
  await write("cabinet-lit.png", render(withPalette(tilemap, allLines, 5), banks));
  // Task_FlashWinningLine: a paleta 6 escurece até 8/16 rumo ao preto, menos as cores 2 e 4 (sWinningLineFlashPalIdxs)
  for (let k = 0; k <= 8; k++) {
    const flashed = matchLines!.map((color, index) => (index === 2 || index === 4 ? color : (color.map((c) => c + Math.trunc(((0 - c) * k) / 16)) as typeof color)));
    await write(`cabinet-match-${k}.png`, render(withPalette(tilemap, allLines, 6), (slot) => (slot === 6 ? flashed : bgBanks[slot])));
  }
  for (let k = 0; k < lights.length; k++) await write(`lights-${k}.png`, render(onlyPalette(tilemap, 1), () => lights[k]));
  // os 4 tiles do botão apertado (0xC0..0xC3, paleta 0) num quadrado 16x16
  const button = renderTilemap({ tiles, tilemap: new Uint8Array([0xc0, 0, 0xc1, 0, 0xc2, 0, 0xc3, 0].concat(new Array(56).fill(0))), widthTiles: 2, heightTiles: 2, palettes: () => bgBanks[0] }) as RgbaImage;
  await write("button-pressed.png", button);

  // tabela de combinações: BG1 com as 3 paletas do combos_window a partir da 7
  const combos = await png(`${DIR}/firered/combos_window.png`);
  const comboBanks: Palette[] = [];
  for (let i = 0; i < combos.palette.length; i += 16) comboBanks.push(combos.palette.slice(i, i + 16));
  const comboMap = new Uint8Array(await source.readBinary(`${DIR}/firered/combos_window.bin`));
  await write("combos.png", crop(renderTilemap({ tiles: sliceTiles(combos), tilemap: comboMap, widthTiles: 32, heightTiles: 20, palettes: (slot) => comboBanks[slot - 7] }), 0, 0, 240, 160));

  const icons = await png(`${DIR}/firered/reel_icons.png`);
  for (let i = 0; i < ICON_PALETTES.length; i++) await write(`icon-${i}.png`, renderSprite(icons, icons.palette.slice(ICON_PALETTES[i]! * 16, ICON_PALETTES[i]! * 16 + 16), { x: 0, y: i * 32, width: 32, height: 32 }));
  const clefairy = await png(`${DIR}/firered/clefairy.png`);
  for (let i = 0; i < clefairy.height / 32; i++) await write(`clefairy-${i}.png`, renderSprite(clefairy, clefairy.palette, { x: 0, y: i * 32, width: 32, height: 32 }));
  const digits = await png(`${DIR}/digits.png`);
  for (let i = 0; i < 10; i++) await write(`digit-${i}.png`, renderSprite(digits, digits.palette, { x: 0, y: i * 16, width: 8, height: 16 }));

  const keypad = await png("graphics/fonts/keypad_icons.png");
  const [window2] = await pal("graphics/text_window/stdpal_2.pal");
  for (const [name, [tile, width]] of Object.entries(KEYPAD)) await write(`key-${name}.png`, renderSprite(keypad, window2, { x: (tile % 16) * 8, y: Math.floor(tile / 16) * 8, width, height: 12 }));

  console.log(`Slot machine: ${written} imagens -> assets/slot-machine`);
  return written;
}
