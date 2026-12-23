import { blit, createImage, cropImage, encodePng, fillRect, flipHorizontal, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { centerX, drawWindow, emeraldKit, fitFont, frameOf, hoennImage, ink, print, rightX, textWidth, windowInk, type EmeraldKit, type TileWindow } from "../hoenn-render/kit.js";
import { ARROW_OF, blenderRpm, type BlenderScore } from "../minigames/berryBlender.js";

/**
 * A tela do Berry Blender (berry_blender.c): o copo com a seta (BG2, girando em volta de 120,80) por baixo da mesa (BG1), a
 * barra e o RPM desenhados na mesa, o marcador e o nome de cada um, o símbolo do que cada aperto valeu e, no fim, as janelas
 * RANKING e RESULTADO DA MISTURA.
 */

const DIR = "pokeblock/blender";
/** sPlayerArrowPos e sPlayerArrowQuadrant */
const ARROWS = [
  { x: 72, y: 32, qx: -1, qy: -1 },
  { x: 168, y: 32, qx: 1, qy: -1 },
  { x: 72, y: 128, qx: -1, qy: 1 },
  { x: 168, y: 128, qx: 1, qy: 1 },
] as const;
/** sWindowTemplates[0..3]: a janela do nome (em pixels), 7x2 tiles. */
const NAMES = [[8, 48], [176, 48], [8, 96], [176, 96]] as const;
const NAME_WIDTH = 56;
const RESULTS: TileWindow = { left: 5, top: 3, width: 21, height: 14 };
const RESULTS_WIDTH = 168;
/** ANIMCMD_FRAME do sAnims_ScoreSymbols: Good, Miss (espelhado) e Best. */
const SCORES: Record<BlenderScore, number> = { good: 0, miss: 1, best: 2 };
/** Quanto o símbolo já subiu na tela parada (SpriteCB_ScoreSymbol e SpriteCB_ScoreSymbolBest). */
const RISE: Record<BlenderScore, number> = { good: 4, miss: 4, best: 12 };

export interface BlenderSeat {
  name: string;
  /** O jogador deste aparelho (o nome em vermelho). */
  own?: boolean;
  score?: BlenderScore;
  /** Apertou agora: o marcador pisca. */
  pressed?: boolean;
}

export interface BlenderScreen {
  seats: BlenderSeat[];
  /** arrowPos: 0x10000 é uma volta. */
  arrow: number;
  /** Centésimos de RPM. */
  rpm: number;
  /** 0 a 1000 (MAX_PROGRESS_BAR). */
  progress: number;
  /** 3, 2, 1 ou 0 (o START) da contagem. */
  countdown?: number;
  ranking?: { name: string; best: number; good: number; miss: number }[];
  results?: { rows: { name: string; berry: string }[]; maxRpm: number; frames: number };
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

/** DrawBlenderCenter (BgAffineSet): o ponto da tela procura o dele no copo girado em volta de (120, 80). */
function drawCup(target: RgbaImage, cup: RgbaImage, arrow: number): void {
  const angle = ((arrow >> 8) * Math.PI) / 128;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  for (let y = 0; y < 160; y++) {
    for (let x = 0; x < 240; x++) {
      const [dx, dy] = [x - 120, y - 80];
      const at = ((Math.floor(sin * dx + cos * dy + 80) & 255) * 256 + (Math.floor(cos * dx - sin * dy + 120) & 255)) * 4;
      if (cup.data[at + 3]) setPixel(target, x, y, [cup.data[at]!, cup.data[at + 1]!, cup.data[at + 2]!]);
    }
  }
}

/** UpdateProgressBar: 8 pedaços de 8 pixels. */
async function drawBar(target: RgbaImage, progress: number): Promise<void> {
  const filled = Math.floor((Math.min(1000, progress) * 64) / 1000);
  const steps = await hoennImage(DIR + "-bar.png");
  for (let i = 0; i < 8; i++) blit(target, frameOf(steps, Math.max(0, Math.min(8, filled - i * 8)), 8, 16), 88 + i * 8, 0);
}

/** UpdateRPM: três dígitos, o ponto (que já está na mesa) e dois. */
async function drawRpm(target: RgbaImage, rpm: number): Promise<void> {
  const digits = await hoennImage(DIR + "-digits.png");
  [96, 104, 112, 128, 136].forEach((x, index) => blit(target, frameOf(digits, Math.floor(rpm / 10 ** (4 - index)) % 10, 8), x, 136));
}

/** AddTextPrinter numa linha da janela, na fonte em que ela cabe. */
function line(target: RgbaImage, kit: EmeraldKit, text: string, x: number, y: number, width: number): void {
  print(target, kit, fitFont(kit, text, width), text, RESULTS.left * 8 + x, RESULTS.top * 8 + y, windowInk(kit), { clip: { x: RESULTS.left * 8 + x, y: RESULTS.top * 8 + y, width, height: 16 } });
}

function title(target: RgbaImage, kit: EmeraldKit, text: string): void {
  line(target, kit, text, centerX(kit, "normal", text, RESULTS_WIDTH), 1, RESULTS_WIDTH);
}

/** PrintBlendingRanking */
async function drawRanking(target: RgbaImage, kit: EmeraldKit, ranking: NonNullable<BlenderScreen["ranking"]>): Promise<void> {
  await drawWindow(target, kit, RESULTS);
  title(target, kit, "RANKING");
  for (const [score, x] of [["best", 128], ["good", 160], ["miss", 192]] as const) await drawScore(target, score, x, 52);
  ranking.forEach((entry, place) => {
    const y = 41 + place * 16;
    line(target, kit, place + 1 + ". " + entry.name, 0, y, 78);
    ([entry.best, entry.good, entry.miss] as const).forEach((count, column) => {
      const text = String(count);
      line(target, kit, text, 78 + column * 32 + rightX(kit, "normal", text, 18), y, 24);
    });
  });
}

/** PrintBlendingResults */
async function drawResults(target: RgbaImage, kit: EmeraldKit, results: NonNullable<BlenderScreen["results"]>): Promise<void> {
  await drawWindow(target, kit, RESULTS);
  title(target, kit, "RESULTADO DA MISTURA");
  const top = results.rows.length === 4 ? 17 : 21;
  results.rows.forEach((entry, place) => {
    line(target, kit, place + 1 + ". " + entry.name, 8, top + place * 16, 74);
    line(target, kit, entry.berry, 84, top + place * 16, 84);
  });
  const right = (text: string, y: number) => line(target, kit, text, rightX(kit, "normal", text, RESULTS_WIDTH), y, RESULTS_WIDTH);
  line(target, kit, "VELOCIDADE MÁXIMA", 0, 81, 96);
  right(blenderRpm(results.maxRpm), 81);
  line(target, kit, "Tempo:", 0, 97, 60);
  right(String(Math.floor(results.frames / 3600)).padStart(2, "0") + " min " + String(Math.floor(results.frames / 60) % 60).padStart(2, "0") + " s", 97);
}

async function drawScore(target: RgbaImage, score: BlenderScore, x: number, y: number): Promise<void> {
  const symbol = frameOf(await hoennImage(DIR + "-score.png"), SCORES[score], 16);
  blit(target, score === "miss" ? flipHorizontal(symbol) : symbol, x - 8, y - 8);
}

export async function composeBerryBlender(screen: BlenderScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  drawCup(target, await hoennImage(DIR + "-cup.png"), screen.arrow & 0xffff);
  blit(target, await hoennImage(DIR + ".png"), 0, 0);
  await drawBar(target, screen.progress);
  await drawRpm(target, screen.rpm);

  const sheet = await hoennImage(DIR + "-arrow.png");
  const places = ARROW_OF[screen.seats.length]!;
  for (const [index, { x, y, qx, qy }] of ARROWS.entries()) {
    const seat = screen.seats[places.indexOf(index)];
    // SPRITE 0: o marcador apagado de quem não joga; 1 aceso; 2 piscando
    let arrow = frameOf(sheet, seat ? (seat.pressed ? 2 : 1) : 0, 32);
    if (qx < 0) arrow = flipHorizontal(arrow);
    if (qy < 0) arrow = flipVertical(arrow);
    blit(target, arrow, x - 16, y - 16);
  }
  const colors: Record<"own" | "other", ReturnType<typeof ink>> = { own: ink(kit.ui.message, 4, 5), other: windowInk(kit) };
  for (const [index, seat] of screen.seats.entries()) {
    const [x, y] = NAMES[places[index]!]!;
    const font = fitFont(kit, seat.name, NAME_WIDTH);
    let { name } = seat;
    while (name.length > 1 && textWidth(kit, font, name) > NAME_WIDTH) name = name.slice(0, -1);
    print(target, kit, font, name, x + centerX(kit, font, name, NAME_WIDTH), y + 1, colors[seat.own ? "own" : "other"], { clip: { x, y, width: NAME_WIDTH, height: 16 } });
  }
  for (const [index, seat] of screen.seats.entries()) {
    const at = ARROWS[places[index]!]!;
    if (seat.score) await drawScore(target, seat.score, at.x - 10 * at.qx, at.y - 10 * at.qy - RISE[seat.score]);
  }
  if (screen.countdown) blit(target, frameOf(await hoennImage(DIR + "-countdown.png"), screen.countdown - 1, 32), 104, 56);
  else if (screen.countdown === 0) blit(target, await hoennImage(DIR + "-start.png"), 88, 56);
  if (screen.ranking) await drawRanking(target, kit, screen.ranking);
  if (screen.results) await drawResults(target, kit, screen.results);
  return target;
}

export async function renderBerryBlender(screen: BlenderScreen, scale = 2): Promise<Buffer> {
  return encodePng(await composeBerryBlender(screen), scale);
}
