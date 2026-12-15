import { encodeGif } from "../battle-anim/gif.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, encodePng, fillRect, flipHorizontal, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { image } from "../campaign/render.js";
import { lineActive, REEL_LENGTH, REELS } from "../campaign/slots.js";

/**
 * A tela da slot machine (slot_machine.c): fundo branco, os 5 símbolos de cada rolo atrás do gabinete (BG2), escurecidos
 * em cima e embaixo e espremidos na horizontal linha a linha (HBlankCB_SlotMachine), as linhas da aposta acesas, os
 * botões apertados, CREDIT e PAYOUT, os dois Clefairy e a barra de comandos em cima.
 */

export type SlotPhase = "bet" | "spin" | "win" | "lose";

export interface SlotScreen {
  phase: SlotPhase;
  /** reelPositions: o símbolo logo acima da janela de cada rolo. */
  reels: readonly number[];
  /** Rolos já parados (os outros giram no GIF). */
  stopped: number;
  bet: number;
  coins: number;
  payout: number;
  /** Linhas premiadas (ordem de sRowAttributes). */
  wins?: readonly boolean[];
  /** ◀▶ COMBOS: a tabela de combinações por cima. */
  help?: boolean;
}

const DIR = "assets/slot-machine/";
// SetBackdropColor(RGB(30, 30, 31))
const BACKDROP: Rgb = [247, 247, 255];
// sWindowTemplates[1]: a barra de cima, paleta da janela 2 (cor 15 de fundo, texto branco com sombra cinza-escuro)
const BAR: Rgb = [0, 123, 197];
const BAR_TEXT = { fg: [255, 255, 255] as Rgb, shadow: [98, 98, 98] as Rgb };
export const SLOT_CONTROLS: readonly (string | { key: string })[] = [{ key: "leftright" }, "COMBOS ", { key: "down" }, "APOSTAR ", { key: "a" }, "PARAR ", { key: "b" }, "SAIR"];

/** sLineTiles_*: os tiles (32 por linha do tilemap) de cada linha da aposta. */
const LINE_TILES: readonly (readonly number[])[] = [
  [0x00a4, 0x00a5, 0x00a6, 0x00c4, 0x00c5, 0x00c6, 0x00c7, 0x00e7, 0x012c, 0x014c, 0x0191, 0x01b1, 0x01f6, 0x0216, 0x0217, 0x0218, 0x0219, 0x0237, 0x0238, 0x0239],
  [0x00e4, 0x00e5, 0x00e6, 0x00f7, 0x00f8, 0x00f9, 0x0104, 0x0105, 0x0106, 0x0107, 0x010c, 0x0111, 0x0116, 0x0117, 0x0118, 0x0119, 0x0124, 0x0125, 0x0126, 0x0137, 0x0138, 0x0139],
  [0x0144, 0x0145, 0x0146, 0x0157, 0x0158, 0x0159, 0x0164, 0x0165, 0x0166, 0x0167, 0x016c, 0x0171, 0x0176, 0x0177, 0x0178, 0x0179, 0x0184, 0x0185, 0x0186, 0x0197, 0x0198, 0x0199],
  [0x01a4, 0x01a5, 0x01a6, 0x01b7, 0x01b8, 0x01b9, 0x01c4, 0x01c5, 0x01c6, 0x01c7, 0x01cc, 0x01d1, 0x01d6, 0x01d7, 0x01d8, 0x01d9, 0x01e4, 0x01e5, 0x01e6, 0x01f7, 0x01f8, 0x01f9],
  [0x0204, 0x0205, 0x0206, 0x0224, 0x0225, 0x0226, 0x01e7, 0x0207, 0x018c, 0x01ac, 0x0131, 0x0151, 0x00d6, 0x00f6, 0x00b7, 0x00b8, 0x00b9, 0x00d7, 0x00d8, 0x00d9],
];
/** sReelButtonMapTileIdxs[reel][0]: canto do botão de cada rolo. */
const BUTTONS = [0x0229, 0x022e, 0x0233];

const AFFINE_PA = [
  0x120, 0x11f, 0x11e, 0x11d, 0x11c, 0x11b, 0x11a, 0x119, 0x118, 0x117, 0x116, 0x115, 0x114, 0x113, 0x112, 0x111,
  0x110, 0x10f, 0x10e, 0x10d, 0x10c, 0x10b, 0x10a, 0x109, 0x108, 0x107, 0x106, 0x105, 0x104, 0x103, 0x102, 0x101,
  ...new Array<number>(32).fill(0x100),
  0x101, 0x102, 0x103, 0x104, 0x105, 0x106, 0x107, 0x108, 0x109, 0x10a, 0x10b, 0x10c, 0x10d, 0x10e, 0x10f, 0x110,
  0x111, 0x112, 0x113, 0x114, 0x115, 0x116, 0x117, 0x118, 0x119, 0x11a, 0x11b, 0x11c, 0x11d, 0x11e, 0x11f, 0x120,
];
const BLDY = [
  0x10, 0x10, 0x10, 0x10, 0x0f, 0x0e, 0x0d, 0x0d, 0x0c, 0x0b, 0x0a, 0x0a, 0x09, 0x08, 0x07, 0x07, 0x06, 0x05, 0x04, 0x04, 0x03, 0x02, 0x01, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
  ...new Array<number>(40).fill(0),
  0x01, 0x02, 0x03, 0x03, 0x04, 0x05, 0x06, 0x06, 0x07, 0x08, 0x09, 0x09,
];
/** HBlankCB_SlotMachine: as linhas 0x2B a 0x2B + 0x54 da tela. */
const EFFECT_TOP = 0x2b;
const EFFECT_LINES = 0x54;

/** gSineTable[0..127] (meio período, pico 256 no 64). */
function sine(index: number): number {
  return Math.round(Math.sin((index / 128) * Math.PI) * 256);
}

function effectLine(y: number): number | undefined {
  // o HBlank da linha y - 1 prepara a linha y
  const index = y - 1 - EFFECT_TOP;
  return index >= 0 && index < EFFECT_LINES ? index : undefined;
}

/** BLDCNT_EFFECT_DARKEN: I - I * BLDY / 16, em 5 bits por canal. */
function darken(color: number, evy: number): number {
  if (!evy) return color;
  const five = color >> 3;
  return (five - ((five * evy) >> 4)) << 3;
}

/** Clefairy (sAnimTable_Clefairy): parado, girando, dançando com o prêmio, caído sem prêmio. */
function clefairyFrame(phase: SlotPhase, frame: number): number {
  switch (phase) {
    case "spin":
      return Math.floor(frame / 24) % 2;
    case "win":
      return 2 + (Math.floor(frame / 28) % 2);
    case "lose":
      return 4 + (Math.floor(frame / 12) % 2);
    default:
      return 0;
  }
}

/** Quantos quadros do jogo o GIF de cada fase mostra (e se é animado). */
export function slotFrames(screen: SlotScreen): number {
  if (screen.help) return 1;
  switch (screen.phase) {
    case "spin":
      // 21 posições, 3 quadros cada: o rolo dá a volta inteira e o GIF emenda
      return REEL_LENGTH * 3;
    case "win":
      // luzes (36 quadros) e linhas piscando (16)
      return 144;
    case "lose":
      return 24;
    default:
      return 1;
  }
}

async function assets() {
  const load = (name: string) => image(DIR + name + ".png");
  const [cabinet, lit, match, lights, combos, button, icons, clefairy, digits, keys, battle] = await Promise.all([
    load("cabinet"),
    load("cabinet-lit"),
    Promise.all([0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => load("cabinet-match-" + k))),
    Promise.all([0, 1, 2].map((k) => load("lights-" + k))),
    load("combos"),
    load("button-pressed"),
    Promise.all([0, 1, 2, 3, 4, 5, 6].map((k) => load("icon-" + k))),
    Promise.all([0, 1, 2, 3, 4, 5].map((k) => load("clefairy-" + k))),
    Promise.all([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => load("digit-" + k))),
    Promise.all(["a", "b", "down", "leftright"].map(async (k) => [k, await load("key-" + k)] as const)),
    loadDefaultBattleAssets(),
  ]);
  return { cabinet, lit, match, lights, combos, button, icons, clefairy, flipped: clefairy.map(flipHorizontal), digits, keys: Object.fromEntries(keys), fonts: await battle.fontSet("firered-leafgreen") };
}

type Assets = Awaited<ReturnType<typeof assets>>;

function copyTile(target: RgbaImage, source: RgbaImage, index: number): void {
  const tx = (index % 32) * 8;
  const ty = Math.floor(index / 32) * 8;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (tx + x >= target.width || ty + y >= target.height) continue;
      const i = ((ty + y) * source.width + tx + x) * 4;
      if (!source.data[i + 3]) continue;
      target.data.set(source.data.subarray(i, i + 4), i);
    }
  }
}

/** Um símbolo do rolo (sprite afim 32x32): pa da linha espreme na horizontal em volta do centro. */
function drawIcon(target: RgbaImage, icon: RgbaImage, left: number, top: number): void {
  for (let row = 0; row < 32; row++) {
    const y = top + row;
    if (y < 0 || y >= target.height) continue;
    const line = effectLine(y);
    const pa = line === undefined ? 0x100 : AFFINE_PA[line]!;
    for (let col = 0; col < 32; col++) {
      const x = left + col;
      if (x < 0 || x >= target.width) continue;
      const tx = 16 + Math.floor(((col - 16) * pa) / 256);
      if (tx < 0 || tx >= 32) continue;
      const s = (row * 32 + tx) * 4;
      if (!icon.data[s + 3]) continue;
      const d = (y * target.width + x) * 4;
      target.data.set([icon.data[s]!, icon.data[s + 1]!, icon.data[s + 2]!, 255], d);
    }
  }
}

/** Escurece só os pixels de cima que são alvo do efeito (OBJ e fundo), linha a linha. */
function darkenLayer(target: RgbaImage, mask: Uint8Array): void {
  for (let y = 0; y < target.height; y++) {
    const line = effectLine(y);
    const evy = line === undefined ? 0 : BLDY[line] ?? 0;
    if (!evy) continue;
    for (let x = 0; x < target.width; x++) {
      if (!mask[y * target.width + x]) continue;
      const i = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) target.data[i + c] = darken(target.data[i + c]!, evy);
    }
  }
}

function overlay(target: RgbaImage, layer: RgbaImage, mask: Uint8Array, value: number, dx = 0, dy = 0): void {
  blit(target, layer, dx, dy);
  for (let y = 0; y < layer.height; y++) {
    for (let x = 0; x < layer.width; x++) {
      const tx = dx + x;
      const ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= target.width || ty >= target.height || !layer.data[(y * layer.width + x) * 4 + 3]) continue;
      mask[ty * target.width + tx] = value;
    }
  }
}

function composeFrame(screen: SlotScreen, a: Assets, frame: number): RgbaImage {
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, BACKDROP);
  // o que pode escurecer: o fundo e os sprites (BLDCNT_TGT1_BD | BLDCNT_TGT1_OBJ)
  const mask = new Uint8Array(240 * 160).fill(1);
  // rolos (prioridade 3, atrás do gabinete): os parados na posição final, os outros andando 8 px a cada quadro
  for (let reel = 0; reel < 3; reel++) {
    const spinning = screen.phase === "spin" && reel >= screen.stopped;
    const steps = spinning ? Math.floor(frame / 3) : 0;
    const sub = spinning ? frame % 3 : 0;
    const pos = (((screen.reels[reel] ?? 0) - steps) % REEL_LENGTH + REEL_LENGTH) % REEL_LENGTH;
    for (let j = 0; j < 5; j++) drawIcon(target, a.icons[REELS[reel]![(pos + j) % REEL_LENGTH]!]!, 64 + 40 * reel, 28 + 24 * j + sub * 8);
  }
  darkenLayer(target, mask);
  // gabinete (BG2): linhas da aposta acesas; no prêmio as premiadas piscam e as luzes de cima mudam de cor
  const cabinet = createImage(240, 160);
  blit(cabinet, a.cabinet, 0, 0);
  const winning = screen.phase === "win" ? (screen.wins ?? []) : [];
  const flash = screen.phase === "win" ? sine((frame * 8) & 0x7f) >> 5 : 0;
  LINE_TILES.forEach((tiles, line) => {
    // BlendPalettes(PALSLOT_LINE_MATCH, coef, preto): a linha premiada pisca escurecendo
    if (winning[line]) for (const tile of tiles) copyTile(cabinet, a.match[flash]!, tile);
    else if (screen.phase !== "win" && lineActive(line, screen.bet)) for (const tile of tiles) copyTile(cabinet, a.lit, tile);
  });
  if (screen.phase === "win") blit(cabinet, a.lights[sine((Math.floor(frame / 9) * 32) & 0x7f) >> 7]!, 0, 0);
  if (screen.phase === "spin") for (let reel = 0; reel < screen.stopped; reel++) blit(cabinet, a.button, (BUTTONS[reel]! % 32) * 8, Math.floor(BUTTONS[reel]! / 32) * 8);
  if (screen.phase === "win" || screen.phase === "lose") for (const index of BUTTONS) blit(cabinet, a.button, (index % 32) * 8, Math.floor(index / 32) * 8);
  overlay(target, cabinet, mask, 0);
  // sprites por cima: CREDIT e PAYOUT (4 dígitos com zeros) e os dois Clefairy
  const objects = new Uint8Array(240 * 160);
  const digits = (value: number, x: number) => {
    const text = String(Math.max(0, Math.min(9999, Math.trunc(value)))).padStart(4, "0");
    for (let i = 0; i < 4; i++) overlay(target, a.digits[Number(text[i])]!, objects, 1, x + 7 * i - 4, 22);
  };
  digits(screen.coins, 85);
  digits(screen.payout, 133);
  const pose = clefairyFrame(screen.phase, frame);
  overlay(target, a.clefairy[pose]!, objects, 1, 0, 120);
  overlay(target, a.flipped[pose]!, objects, 1, 208, 120);
  darkenLayer(target, objects);
  // barra de cima (janela 1 no BG0): os comandos alinhados à direita, com os ícones dos botões
  fillRect(target, 0, 0, 240, 16, BAR);
  const width = SLOT_CONTROLS.reduce<number>((sum, part) => sum + (typeof part === "string" ? measureText(encodeText(part, a.fonts.charmap), a.fonts.faces, "small") : a.keys[part.key]!.width), 0);
  let x = 240 - 4 - width;
  for (const part of SLOT_CONTROLS) {
    if (typeof part === "string") {
      drawText(target, encodeText(part, a.fonts.charmap), { fonts: a.fonts.faces, font: "small", x, y: 1, colors: { bg: null, ...BAR_TEXT } });
      x += measureText(encodeText(part, a.fonts.charmap), a.fonts.faces, "small");
    } else {
      blit(target, a.keys[part.key]!, x, 2);
      x += a.keys[part.key]!.width;
    }
  }
  // tabela de combinações (BG1 inteiro na janela 0)
  if (screen.help) blit(target, a.combos, 0, 0);
  return target;
}

export async function composeSlotFrames(screen: SlotScreen): Promise<RgbaImage[]> {
  const a = await assets();
  const count = slotFrames(screen);
  return Array.from({ length: count }, (_, frame) => composeFrame(screen, a, frame));
}

/** A tela da slot machine: PNG parado ou GIF (rolos girando, prêmio, Clefairy caído). */
export async function renderSlotScreen(screen: SlotScreen, scale = 3): Promise<{ data: Buffer; animated: boolean }> {
  const frames = await composeSlotFrames(screen);
  if (frames.length === 1) return { data: await encodePng(frames[0]!, scale), animated: false };
  return { data: await encodeGif(frames, frames.map(() => 1), scale), animated: true };
}
