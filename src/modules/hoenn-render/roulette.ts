import { encodeGifFrames } from "../battle-anim/gif.js";
import { blit, createImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { loadScenePacks } from "../hoenn-scenes/machine.js";
import { openBoard, playBoard, type RouletteBoard } from "../hoenn-scenes/roulette.js";
import { drawWindow, emeraldKit, print, windowInk, type TileWindow } from "./kit.js";

/** A Roulette de Mauville: os quadros saem de roulette.c e as mensagens entram em português na janela dela. */

/** sWindowTemplates */
const MESSAGE: TileWindow = { left: 3, top: 15, width: 24, height: 4 };
const FRAME_STEP = 3;
/** Quanto o último quadro fica antes de a imagem parada entrar. */
const END_HOLD = 60;

export interface RouletteScene {
  board: RouletteBoard;
  /** As mensagens pelo nome da string do jogo (Roulette_Text_*). */
  texts: Record<string, string>;
  frame?: number;
}

/** A janela de cada mensagem, desenhada uma vez. */
async function messageWindows(texts: Record<string, string>, frame?: number): Promise<Map<string, RgbaImage>> {
  const kit = await emeraldKit();
  const windows = new Map<string, RgbaImage>();
  for (const [name, text] of Object.entries(texts)) {
    const layer = createImage(240, 160);
    await drawWindow(layer, kit, MESSAGE, frame);
    print(layer, kit, "normal", text, MESSAGE.left * 8, MESSAGE.top * 8 + 1, windowInk(kit));
    windows.set(name, layer);
  }
  return windows;
}

/** A última bola do tabuleiro, da aposta à mensagem do fim. */
export async function renderRouletteBody({ board, texts, frame }: RouletteScene, scale: number): Promise<Buffer> {
  const windows = await messageWindows(texts, frame);
  const frames: RgbaImage[] = [];
  let count = 0;
  playBoard(await loadScenePacks(), board, (image, message) => {
    if (count++ % FRAME_STEP) return;
    const shot = image();
    const window = message && windows.get(message);
    if (window) blit(shot, window, 0, 0);
    frames.push(shot);
  });
  return encodeGifFrames(frames, frames.map((_, index) => (index === frames.length - 1 ? END_HOLD : FRAME_STEP)), scale);
}

/** O tabuleiro parado, esperando a aposta. */
export async function renderRouletteBoard({ board, texts, frame }: RouletteScene, message?: string, scale = 3): Promise<Buffer> {
  const image = (await openBoard(board)).render();
  const window = message ? (await messageWindows({ [message]: texts[message]! }, frame)).get(message) : undefined;
  if (window) blit(image, window, 0, 0);
  return encodePng(image, scale);
}
