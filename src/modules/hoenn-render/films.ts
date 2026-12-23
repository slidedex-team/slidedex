import { encodeGifFrames } from "../battle-anim/gif.js";
import { blit, cloneImage, createImage, cropImage, flipHorizontal, type RgbaImage } from "../battle-render/image.js";
import { loadScenePacks, SceneMachine } from "../hoenn-scenes/machine.js";

/**
 * As cenas do Emerald sem batalha nem fala: a luta em Sootopolis (rayquaza_scene.c, transpilada) e as que acontecem no
 * mapa (mirage_tower.c, Task_OrbEffect, a escotilha do S.S. Tidal), desenhadas por cima da foto dele. Os quadros são
 * os do jogo; o GIF guarda um a cada alguns.
 */

const WIDTH = 240;
const HEIGHT = 160;
/** Quanto a foto do mapa passa da tela de cada lado, para a câmera tremer. */
export const MARGIN = 8;
/** No bot o jogador fica 8 pixels mais alto na tela do que no GBA. */
const LIFT = 8;
/** A parada no último quadro, que gifEnding desconta. */
const END_HOLD = 180;

/** As cenas sem nada do save: o importador (hoenn-screens films) já deixa o GIF pronto, e o jogo só lê. */
export const READY_FILMS = ["groudon-kyogre", "rayquaza"] as const;
export type ReadyFilm = (typeof READY_FILMS)[number];
export const FILM_SCALE = 2;

export type FilmScene =
  | { film: ReadyFilm }
  /** asleep e awake: a sala com o lendário dormindo e acordado. */
  | { film: "orb"; blue: boolean; centerX: number; asleep: RgbaImage; awake: RgbaImage }
  | { film: "ceiling"; room: RgbaImage; crumbles: RgbaImage }
  /** ground: a Route 111 sem a torre e sem o jogador; origin: o canto da tela no mapa, em pixels. */
  | { film: "tower"; ground: RgbaImage; origin: { x: number; y: number }; tower: RgbaImage; fossil: RgbaImage; falling: RgbaImage; turned: RgbaImage; player: { x: number; y: number } }
  /** sea: a faixa do mar por onde o navio passa; ship: o navio virado para o oeste. */
  | { film: "porthole"; sea: RgbaImage; ship: RgbaImage; west: boolean };

interface Reel {
  frames: RgbaImage[];
  step: number;
}

/** O pedaço da foto que a câmera vê com este desvio. */
const view = (picture: RgbaImage, x = 0, y = 0): RgbaImage => cropImage(picture, MARGIN + x, MARGIN + y, WIDTH, HEIGHT);

/** Task_ShakeCamera e DoScreenShake: o desvio troca de lado a cada `delay` quadros, `shakes` vezes. */
function pan(time: number, x: number, y: number, shakes: number, delay: number): [number, number] {
  const turns = Math.floor(time / delay);
  if (turns === 0 || turns >= shakes) return [0, 0];
  return turns % 2 ? [-x, -y] : [x, y];
}

async function sootopolis(rayquaza: boolean): Promise<Reel> {
  // a do Rayquaza dura 43 segundos: com um quadro a mais no intervalo o arquivo fica menor
  const step = rayquaza ? 4 : 3;
  const game = new SceneMachine(await loadScenePacks(), { seed: 1 });
  let over = false;
  let lit = 0;
  const frames: RgbaImage[] = [];
  // Script_DoRayquazaScene
  game.S.DoRayquazaScene(rayquaza ? 1 : 0, rayquaza ? 0 : 1, () => (over = true));
  while (!over) {
    game.step();
    if (over) break;
    if (game.frames % step) game.skip();
    else frames.push(game.render());
    // a tela apagada também fica sem fade: só conta a que mostra alguma coisa
    if (!game.G.gPaletteFade.active && frames.at(-1)?.data.some((value, index) => index % 4 < 3 && value > 0)) lit = frames.length;
  }
  // a cena acaba apagando a tela: o GIF para no último quadro aceso
  return { frames: frames.slice(0, lit), step };
}

/** BLDALPHA: a cor da orbe por cima do que está dentro do círculo. */
function tint(picture: RgbaImage, color: readonly number[], cx: number, cy: number, radius: number, eva: number, evb: number): RgbaImage {
  const { data } = picture;
  for (let y = 0; y < HEIGHT; y++) {
    const reach = radius ** 2 - (y - cy) ** 2;
    if (reach < 0) continue;
    const half = Math.floor(Math.sqrt(reach));
    for (let x = Math.max(0, cx - half); x < Math.min(WIDTH, cx + half); x++) {
      const i = (y * WIDTH + x) * 4;
      for (let c = 0; c < 3; c++) {
        const mixed = Math.min(31, (color[c]! * eva + (data[i + c]! >> 3) * evb) >> 4);
        data[i + c] = (mixed << 3) | (mixed >> 2);
      }
    }
  }
  return picture;
}

/** DoOrbEffect: o círculo de luz cresce, o lendário acorda, a câmera treme e a luz some aos poucos (FadeOutOrbEffect). */
function orb({ blue, centerX, asleep, awake }: Extract<FilmScene, { film: "orb" }>): Reel {
  const step = 4;
  const color = blue ? [0, 0, 31] : [31, 0, 0];
  const LIT = 160;
  const SHAKEN = LIT + 60;
  const frames: RgbaImage[] = [];
  let eva = 12;
  let evb = 7;
  for (let time = 0; eva > 0 || evb < 16; time++) {
    const fading = time - SHAKEN;
    if (fading > 0 && fading % 8 === 0) {
      if ((fading / 8) % 2) eva = Math.max(0, eva - 1);
      else evb = Math.min(16, evb + 1);
    }
    if (time % step) continue;
    const shaking = time >= LIT && time < SHAKEN ? (Math.floor((time - LIT) / 4) % 2 ? 4 : -4) : 0;
    const radius = time < LIT ? 1 + 2 * Math.floor(time / 2) : WIDTH * 2;
    frames.push(tint(view(time < LIT ? asleep : awake, 0, shaking), color, centerX, HEIGHT / 2 - LIFT, radius, eva, evb));
  }
  frames.push(view(awake));
  return { frames, step };
}

/** sCeilingCrumblePositions: de onde cada pedregulho cai (a partir do meio da tela) e até onde. */
const CRUMBLES = [[0, 10, 65], [17, 3, 50], [-12, 0, 75], [10, 15, 90], [7, 8, 65], [-18, 5, 75], [22, -10, 55], [-24, -4, 65]] as const;

/** O ShakeCamera do script e o DoMirageTowerCeilingCrumble. */
function ceiling({ room, crumbles }: Extract<FilmScene, { film: "ceiling" }>): Reel {
  const step = 2;
  const SHAKE = 64;
  const small = cropImage(crumbles, 0, 0, 8, 8);
  const last = Math.max(...CRUMBLES.map(([, from, to]) => to - from + 3));
  const frames: RgbaImage[] = [];
  for (let time = 0; time <= SHAKE + last; time += step) {
    const fall = time - SHAKE;
    const image = view(room, ...(fall < 0 ? pan(time, 1, 1, 32, 2) : pan(fall, 1, 2, 16, 3)));
    if (fall >= 0) {
      for (const [x, y, to] of CRUMBLES) {
        if (y + fall <= to) blit(image, crumbles, x + 120 - 8, y + fall - 8 - LIFT);
        if (y - 3 + fall <= to) blit(image, small, x + 115 - 4, y - 3 + fall - 4 - LIFT);
      }
    }
    frames.push(image);
  }
  return { frames, step };
}

/** O embaralhamento do jogo, com um sorteio que é sempre o mesmo. */
function shuffled(length: number, random: () => number): number[] {
  const order = Array.from({ length }, (_, index) => index);
  for (let i = 0; i < length; i++) {
    const a = random() % length;
    const b = random() % length;
    [order[a], order[b]] = [order[b]!, order[a]!];
  }
  return order;
}

const erase = (picture: RgbaImage, x: number, y: number): void => void (picture.data[(y * picture.width + x) * 4 + 3] = 0);

/** Route111_EventScript_MirageTowerDisappear: a torre treme, o jogador cai dela, ela vira areia e o outro fóssil afunda. */
function tower(scene: Extract<FilmScene, { film: "tower" }>): Reel {
  const step = 4;
  const { ground, origin, player } = scene;
  let seed = 1;
  const random = () => (seed = (Math.imul(seed, 1103515245) + 24691) >>> 0) >>> 16;
  const at = { x: 18 * 16 - origin.x, y: 53 * 16 - origin.y };
  const feet = { x: player.x * 16 - origin.x, y: player.y * 16 - 16 - origin.y };
  const FALL = 30;
  const DROP = 24;
  const LAND = FALL + DROP;
  const CRUMBLE = LAND + 32;
  const castle = cloneImage(scene.tower);
  const fossil = cloneImage(scene.fossil);
  const { width, height } = castle;
  const rows = Array.from({ length: height }, () => shuffled(width, random));
  const grains = shuffled(fossil.width * fossil.height, random);
  const FOSSIL_FALLS = 112;
  const end = CRUMBLE + 7 + FOSSIL_FALLS + grains.length / 2;
  const frames: RgbaImage[] = [];
  let sunk = 0;
  for (let time = 0; time <= end; time++) {
    const sand = time - CRUMBLE;
    // DoMirageTowerDisintegration: de baixo para cima, uma linha nova a cada dois quadros, e um grão por linha a cada quadro
    if (sand >= 0) {
      for (let line = 0; line < height && line * 2 <= sand; line++) {
        const grain = sand - line * 2;
        if (grain >= width) continue;
        erase(castle, rows[line]![grain]!, height - 1 - line);
        if (grain === width - 1 && line % 2) sunk++;
      }
    }
    // Task_FossilFallAndSink: cai até o lado do jogador e some, dois grãos por quadro
    const drop = sand - 7;
    const sink = drop - FOSSIL_FALLS;
    if (sink >= 0) for (const grain of grains.slice(sink * 2, sink * 2 + 2)) erase(fossil, grain % fossil.width, Math.floor(grain / fossil.width));
    if (time % step) continue;
    const image = view(ground);
    // UpdateBgShake: dois pixels para cada lado, a cada três quadros
    blit(image, castle, at.x + (Math.floor(time / 3) % 2 ? 2 : -2), at.y + sunk);
    if (time >= FALL) blit(image, time < LAND + 16 ? scene.falling : scene.turned, feet.x, feet.y - Math.max(0, LAND - time) * 4);
    if (drop >= 0) blit(image, fossil, 128, Math.min(drop, FOSSIL_FALLS) - 16 - 8 - LIFT);
    frames.push(image);
  }
  return { frames, step };
}

/** FieldCB_ShowPortholeView: o S.S. Tidal parado no meio e o mar passando, dois pixels por quadro. */
function porthole({ sea, ship: heading, west }: Extract<FilmScene, { film: "porthole" }>): Reel {
  const step = 3;
  const ship = west ? heading : flipHorizontal(heading);
  const travel = sea.width - WIDTH;
  const frames: RgbaImage[] = [];
  for (let gone = 0; gone <= travel; gone += 2 * step) {
    const image = createImage(WIDTH, HEIGHT);
    blit(image, sea, west ? gone - travel : -gone, 0);
    blit(image, ship, 112 - ship.width / 2, 80 - ship.height / 2);
    frames.push(image);
  }
  return { frames, step };
}

function shoot(scene: FilmScene): Reel | Promise<Reel> {
  switch (scene.film) {
    case "groudon-kyogre": return sootopolis(false);
    case "rayquaza": return sootopolis(true);
    case "orb": return orb(scene);
    case "ceiling": return ceiling(scene);
    case "tower": return tower(scene);
    case "porthole": return porthole(scene);
  }
}

export async function renderFilmBody(scene: FilmScene, scale: number): Promise<Buffer> {
  const { frames, step } = await shoot(scene);
  return encodeGifFrames(frames, frames.map((_, index) => (index === frames.length - 1 ? END_HOLD : step)), scale);
}
