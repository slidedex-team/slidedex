import type { EditionId } from "../../domain/games.js";
import { encodeGifFrames } from "../battle-anim/gif.js";
import { blit, createImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { editionDetails } from "../campaign/editionDetails.js";
import { loadScenePacks, type ScenePacks } from "../hoenn-scenes/machine.js";
import { playRound, Slots, type SlotsRound, type SlotsState } from "../hoenn-scenes/slots.js";
import { drawWindow, emeraldKit, print, windowInk, type TileWindow } from "./kit.js";

/** As slots de Mauville: os quadros saem de slot_machine.c, e os textos entram em português nas janelas dela. */

/** sWindowTemplates[WIN_MSG] e sWindowTemplate_InfoBox */
const MESSAGE: TileWindow = { left: 2, top: 15, width: 27, height: 4 };
const INFO = { x: 8 + 2, y: 24 + 5 };
const FRAME_STEP = 3;
/** A parada no último quadro, que gifEnding desconta. */
const END_HOLD = 180;
/** Os rolos andam 8 pixels por quadro do GIF, em qualquer velocidade. */
const LOOP_FRAMES = 63;
/** O painel (INSERT BET) já montado. */
const SETTLE = 90;

/** Os gráficos da máquina, com as cores de Ruby ou de Sapphire por cima das do Emerald. */
export async function slotsPacks(edition: EditionId | undefined): Promise<ScenePacks> {
  const packs = await loadScenePacks();
  const colors = editionDetails(edition)?.slots;
  if (!colors) return packs;
  const data = packs.graphics.data.slice();
  const view = new DataView(data.buffer);
  for (const [name, changes] of Object.entries(colors)) for (const [index, color] of changes) view.setUint16(packs.graphics.symbols[name]!.offset + index * 2, color, true);
  return { ...packs, graphics: { ...packs.graphics, data } };
}

export interface SlotsClip {
  edition?: EditionId;
  round: SlotsRound;
  /** "play": do último aperto (ou da aposta) até os rolos girarem ou a rodada acabar; "loop": os rolos girando, sem fim. */
  mode: "play" | "loop";
}

export async function renderSlotsBody({ edition, round, mode }: SlotsClip, scale: number): Promise<Buffer> {
  const packs = await slotsPacks(edition);
  const frames: RgbaImage[] = [];
  let count = 0;
  const every = (step: number) => (image: () => RgbaImage) => {
    if (count++ % step === 0) frames.push(image());
  };
  if (mode === "play") {
    playRound(packs, round, every(FRAME_STEP));
    return encodeGifFrames(frames, frames.map((_, index) => (index === frames.length - 1 ? END_HOLD : FRAME_STEP)), scale);
  }
  const { game } = playRound(packs, round);
  const step = game.turn / LOOP_FRAMES;
  game.idle(game.turn, every(step));
  return encodeGifFrames(frames, frames.map(() => step), scale);
}

export interface SlotsStill {
  edition?: EditionId;
  state: SlotsState;
  bet: number;
  /** Sem fichas: a mensagem do fim de jogo. */
  message?: string;
  /** A tela do SELECT, com a explicação do Reel Time. */
  help?: string;
}

/** A máquina parada, esperando a aposta. */
export async function renderSlotsStill({ edition, state, bet, message, help }: SlotsStill, scale = 3): Promise<Buffer> {
  const game = new Slots(await slotsPacks(edition), state);
  const kit = await emeraldKit();
  if (help) {
    game.openHelp();
    const image = game.render();
    const { fg, shadow } = game.helpInk;
    print(image, kit, "normal", help, INFO.x, INFO.y, { fg, shadow });
    return encodePng(image, scale);
  }
  if (!game.over) {
    game.bet(bet);
    game.idle(SETTLE);
  }
  const image = game.render();
  if (game.over && message) {
    const layer = createImage(240, 160);
    await drawWindow(layer, kit, MESSAGE);
    print(layer, kit, "normal", message, MESSAGE.left * 8, MESSAGE.top * 8 + 1, windowInk(kit));
    blit(image, layer, 0, 0);
  }
  return encodePng(image, scale);
}
