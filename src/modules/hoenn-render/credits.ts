import { encodeGifFrames } from "../battle-anim/gif.js";
import { blit, cloneImage, createImage, cropImage, fillRect, upscale, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import { emeraldKit, frameOf, hoennImage, hoennManifest, centerX, print, sine } from "./kit.js";
import { drawAffineSprite, frontPictures } from "./monAnim.js";
import { BLACK5, blendImage, PaletteFade, type Rgb5 } from "./palette.js";

/**
 * Os créditos do Emerald (credits.c e intro_credits_graphics.c): cinco cenas do jogador e do rival de bicicleta, com
 * quatro intervalos entre elas em que passam os Pokémon capturados, e o "THE END". A cada quadro correm as mesmas tarefas
 * do jogo (Task_CreditsMain, Task_UpdatePage, Task_BikeScene, Task_CycleSceneryPalette e Task_ShowMons).
 */
export interface EmeraldCredits {
  female: boolean;
  /** Quem joga na bicicleta, de lado, nos quatro passos da pedalada (o boneco do mapa, com o visual escolhido no site). */
  rider: RgbaImage[];
  /** Os capturados, pelo número nacional (DeterminePokemonToShow). */
  caught: number[];
  /** O inicial, sempre o último a aparecer. */
  starter: number;
  seed?: number;
}

const TITLES: Record<string, string> = {
  Credits: "Créditos",
  Director: "Direção",
  "Art Director": "Direção de arte",
  "World Director": "Direção do mundo",
  "Lead Programmer": "Líder de programação",
  "Lead Graphic Artist": "Líder de arte gráfica",
  Programmers: "Programação",
  "Graphic Designers": "Design gráfico",
  "Graphic Designer": "Design gráfico",
  "Music Composition": "Composição musical",
  "Sound Effects & POKéMON Voices": "Efeitos sonoros e vozes dos POKéMON",
  "Game Designers": "Game design",
  "Scenario Plot": "Enredo",
  Scenario: "Roteiro",
  "Script Designers": "Design de scripts",
  "Map Designers": "Design de mapas",
  "Battle Frontier Data": "Dados da Battle Frontier",
  "Parametric Designers": "Design de parâmetros",
  "POKéDEX Text": "Textos da POKéDEX",
  "Environment & Tool Programmers": "Programação de ferramentas",
  "POKéMON Designers": "Design de POKéMON",
  "Support Programmers": "Programação de apoio",
  "NCL Product Testing": "Testes NCL",
  "Package & Manual Illustration": "Ilustração da caixa e do manual",
  "Special Thanks": "Agradecimentos especiais",
  "Information Supervisors": "Supervisão de informação",
  Artwork: "Ilustrações",
  Coordinators: "Coordenação",
  "English Version Coordinators": "Coordenação da versão em inglês",
  Translator: "Tradução",
  "Text Editor": "Edição de texto",
  "NCL Coordinator": "Coordenação NCL",
  "NOA Product Testing": "Testes NOA",
  "Braille Code Check": "Revisão do braille",
  "Task Managers": "Gerência de tarefas",
  Producers: "Produção",
  "Executive Director": "Direção executiva",
  "Executive Producers": "Produção executiva",
};

const LIGHT_GREEN: Rgb5 = [13, 20, 12];
const DARK_GREEN: Rgb5 = [7, 11, 6];
/** A janela em 0,9, com BG0VOFS em -4 e a primeira linha em y 5. */
const TEXT_TOP = 72 + 4 + 5;
const SLIDES = 71;
const V_BASE = 34;
const THE_END_HOLD = 240;

type SceneName = "ocean-morning" | "ocean-sunset" | "forest-arrive" | "forest-catch" | "city";
interface Scene {
  art: string;
  player: number;
  rival: number;
  /** CreateBicycleBgAnimationTask: o fundo do meio sobe e desce junto com a grama? */
  sway: boolean;
  near: number;
  passing: "clouds" | "trees" | "houses";
}
const SCENES: Record<SceneName, Scene> = {
  "ocean-morning": { art: "ocean-morning", player: 272, rival: 272, sway: false, near: 0x20, passing: "clouds" },
  "ocean-sunset": { art: "ocean-sunset", player: 120, rival: 272, sway: false, near: 0x20, passing: "clouds" },
  "forest-arrive": { art: "forest", player: 120, rival: 272, sway: true, near: 0x200, passing: "trees" },
  "forest-catch": { art: "forest", player: 120, rival: -32, sway: true, near: 0x200, passing: "trees" },
  city: { art: "city", player: 88, rival: 152, sway: true, near: 0x200, passing: "houses" },
};
const GRASS_SPEED = 0x2000;
const FAR_SPEED = 8;
/** CheckChangeScene: o que vem depois de cada sexto das páginas. */
const PROGRAM: (SceneName | "mons")[] = ["ocean-morning", "mons", "ocean-sunset", "mons", "forest-arrive", "mons", "forest-catch", "mons", "city"];

/** IntroCreditsSpriteMetadata: [quadro, x, y, velocidade em 16.16]. */
type Passing = readonly [picture: number, x: number, y: number, speed: number];
const row = (picture: number, xs: number[], speed: number): Passing[] => xs.map((x) => [picture, x, 88, speed]);
const PASSING: Record<Scene["passing"], readonly Passing[]> = {
  clouds: [
    [0, 72, 32, 0xc00],
    [0, 158, 32, 0xc00],
    [1, 192, 40, 0x800],
    [1, 56, 40, 0x800],
    [2, 100, 44, 0x400],
    [2, 152, 44, 0x400],
    [3, 8, 46, 0x100],
    [3, 56, 46, 0x100],
    [3, 240, 46, 0x100],
  ],
  trees: [...row(0, [16, 80, 144, 208], 0x2000), ...row(1, [40, 104, 168, 232], 0x1000), ...row(2, [56, 120, 184, 248], 0x800)],
  houses: row(0, [24, 64, 104, 144, 184, 224], 0x1000),
};

type Anim = readonly [frames: readonly (readonly [picture: number, duration: number])[], loop: boolean];
const pedal = (duration: number): Anim => [[0, 1, 2, 3].map((picture) => [picture, duration] as const), true];
const SLOW = pedal(8);
const FAST = pedal(4);
const LOOK_BACK: Anim = [[[4, 4], [5, 4], [6, 4]], false];
const LOOK_FORWARD: Anim = [[[6, 30], [5, 30], [4, 30], [4, 30]], false];
const STILL: Anim = [[[0, 4]], false];

/** StartSpriteAnimIfDifferent e AnimateSprite. */
class Rider {
  state = 0;
  y2 = 0;
  steps = 0;
  private anim = SLOW;
  private at = 0;

  constructor(public x: number) {}

  start(anim: Anim): void {
    if (anim === this.anim) return;
    this.anim = anim;
    this.at = -1;
  }

  tick(): void {
    this.at++;
  }

  get picture(): number {
    const [frames, loop] = this.anim;
    const total = frames.reduce((sum, [, duration]) => sum + duration, 0);
    let at = loop ? Math.max(0, this.at) % total : Math.min(Math.max(0, this.at), total - 1);
    return frames.find(([, duration]) => (at -= duration) < 0)![0];
  }
}

interface Mon {
  species: number;
  position: 0 | 1 | 2;
  x: number;
  y: number;
  state: number;
  size: number;
  hold: number;
  steps: number;
  shown: boolean;
}
const MON_START = [104, 120, 136];
const MON_SQUARES: Rgb[] = [[255, 255, 165], [255, 165, 165], [165, 165, 255]];

/** DeterminePokemonToShow: até 71 dos capturados em ordem sorteada, repetindo se forem poucos, e o inicial por último. */
export function creditsMons(caught: number[], starter: number, random: () => number): number[] {
  const left = [...new Set(caught)].sort((a, b) => a - b);
  const show: number[] = [];
  while (left.length && show.length < SLIDES) {
    const at = random() % left.length;
    show.push(left[at]!);
    left[at] = left.at(-1)!;
    left.pop();
  }
  if (!show.length) show.push(starter);
  const count = show.length;
  if (count === SLIDES) {
    const at = show.indexOf(starter);
    if (at >= 0) show[at] = show[SLIDES - 1]!;
  }
  for (let i = count; i < SLIDES; i++) show.push(show[i - count]!);
  show[SLIDES - 1] = starter;
  return show;
}

/** O quadro inteiro de um fundo de 256x256, que dá a volta. */
function wrap(target: RgbaImage, image: RgbaImage, hofs: number, vofs: number): void {
  const x = -(((hofs % 256) + 256) % 256);
  const y = -(((vofs % 256) + 256) % 256);
  for (const top of [y, y + 256]) for (const left of [x, x + 256]) if (left < 240 && top < 160 && left + 256 > 0 && top + 256 > 0) blit(target, image, left, top);
}

/** Passa os créditos, entregando um quadro a cada tantos do jogo (bike e mons). */
export async function playEmeraldCredits(credits: EmeraldCredits, emit: (image: RgbaImage, duration: number) => void, step: { bike: number; mons: number } = { bike: 6, mons: 3 }): Promise<void> {
  const kit = await emeraldKit();
  const sprites = await loadDefaultSprites();
  const data = hoennManifest<{ pages: { text: string; title?: true }[][]; credits: Record<"title" | "name", { fg: Rgb; shadow: Rgb }> }>("ending");
  const art = (name: string) => hoennImage("ending/" + name + ".png");
  const interval = Math.floor(data.pages.length / 9);
  let seed = (credits.seed ?? 1) >>> 0;
  const random = () => ((seed = (Math.imul(seed, 1103515245) + 24691) >>> 0) >>> 16);

  const rivalName = credits.female ? "brendan" : "may";
  const [rivalSheet, rivalBike, field, theEnd] = await Promise.all([art(rivalName), art(rivalName + "-bicycle"), art("mons"), art("the-end")]);
  // o boneco do mapa tem a metade do tamanho dos ciclistas dos créditos
  const riders = credits.rider.map((picture) => upscale(picture, 2));
  const scenery = new Map<string, { far: RgbaImage[]; near: RgbaImage[]; grass: RgbaImage; passing: RgbaImage[] }>();
  for (const { art: name, passing } of Object.values(SCENES)) {
    if (scenery.has(name)) continue;
    const pictures = Math.max(...PASSING[passing].map(([picture]) => picture)) + 1;
    scenery.set(name, {
      far: await Promise.all([0, 1].map((n) => art(name + "-far-" + n))),
      near: await Promise.all([0, 1].map((n) => art(name + "-near-" + n))),
      grass: await art(name + "-grass"),
      passing: await Promise.all(Array.from({ length: pictures }, (_, n) => art(name + "-passing-" + n))),
    });
  }
  const show = creditsMons(credits.caught, credits.starter, random);
  const pictures = new Map<number, RgbaImage>();
  for (const species of new Set(show)) {
    const pair = await frontPictures(kit.battle, sprites, { species, gender: "male" });
    if (pair) pictures.set(species, pair[0]);
  }
  const squares = MON_SQUARES.map((color) => {
    const square = createImage(64, 64);
    for (let i = 0; i < square.data.length; i += 4) square.data.set([...color, 255], i);
    return square;
  });
  const pageImage = (page: number) => {
    const image = createImage(240, 160);
    data.pages[page]!.forEach(({ text, title }, line) => {
      const value = title ? (TITLES[text] ?? text) : text;
      if (value) print(image, kit, "normal", value, centerX(kit, "normal", value, 240), TEXT_TOP + line * 16, data.credits[title ? "title" : "name"]);
    });
    return image;
  };

  const fade = new PaletteFade(16);
  let fadesText = false;
  let level = 16;
  let textLevel = 0;
  let textColor = BLACK5;
  const begin = (textOnly: boolean, delay: number, from: number, to: number, color: Rgb5) => {
    if (fade.active) return;
    fadesText = textOnly;
    fade.begin(delay, from, to, color);
    applyFade();
  };
  const applyFade = () => {
    textLevel = fade.bg;
    textColor = fade.color;
    if (!fadesText) level = fade.bg;
  };

  const black = createImage(240, 160);
  fillRect(black, 0, 0, 240, 160, [0, 0, 0]);
  let clock = 0;
  let mode: SceneName | "mons" = PROGRAM[0]!;
  let part = 0;
  let next = false;
  /** Task_CreditsMain está no comando (a tela já apareceu)? */
  let ready = false;
  let loading = 0;
  let page = 0;
  let text: RgbaImage | undefined;
  let printed = false;
  let pageState = 0;
  let pageDelay = 0;
  let ended = false;

  let player = new Rider(0);
  let rival = new Rider(0);
  let hofs = { grass: 0, near: 0, far: 0 };
  let passing: { picture: number; x: number; y: number; speed: number; rest: number }[] = [];
  const bike = { state: 0, angle: 0, delay: 0, sway: 0 };
  let timer = 0;
  let bicycle = 0;

  let mons: Mon[] = [];
  const slides = { state: 1, delay: 0, position: 0 as 0 | 1 | 2, count: 0 };

  const load = () => {
    if (mode === "mons") {
      mons = [];
      slides.state = 1;
      return;
    }
    const scene = SCENES[mode];
    player = new Rider(scene.player);
    rival = new Rider(scene.rival);
    hofs = { grass: 0, near: 0, far: 8 * 0x10000 };
    passing = PASSING[scene.passing].map(([picture, x, y, speed]) => ({ picture, x, y, speed, rest: 0 }));
    Object.assign(bike, { state: mode === "ocean-morning" ? 40 : 0, angle: mode === "forest-arrive" ? 69 : 0, delay: 0, sway: 0 });
    timer = 0;
    bicycle = 0;
  };

  const sin = (index: number, amplitude: number) => (amplitude * sine(index & 0x7f)) >> 8;
  const runBike = () => {
    const scene = SCENES[mode as SceneName];
    hofs.grass -= GRASS_SPEED << 4;
    hofs.near -= scene.near << 4;
    hofs.far -= FAR_SPEED << 4;
    if (timer >= 0) {
      if (mode === "ocean-morning" && page === 2) (bike.state = 20), (timer = -1);
      else if (mode === "forest-arrive" && (bike.angle & -128) === 640) (bike.state = 1), (timer = -1);
      else if (mode === "forest-catch" && timer++ === 584) (bike.state = 10), (timer = -1);
    }
    switch (bike.state) {
      case 0:
        bike.sway = sin(bike.angle++ >> 1, 12);
        break;
      case 1:
        if (bike.sway) bike.sway = sin(bike.angle++ >> 1, 12);
        else {
          player.state = 2;
          bike.angle = 0;
          bike.state = 2;
        }
        break;
      case 2:
        if (bike.angle < 64) bike.sway = sin(++bike.angle, 20);
        else bike.state = 3;
        break;
      case 3:
        player.state = 3;
        rival.state = 1;
        bike.delay = 120;
        bike.state = 4;
        break;
      case 4:
        if (bike.delay) bike.delay--;
        else {
          bike.angle = 64;
          bike.state = 5;
        }
        break;
      case 5:
        if (bike.angle > 0) bike.sway = sin(--bike.angle, 20);
        else {
          player.state = 1;
          bike.state = 6;
        }
        break;
      case 6:
        bike.state = 50;
        break;
      case 10:
        rival.state = 2;
        bike.state = 50;
        break;
      case 20:
        player.state = 4;
        bike.state = 50;
        break;
      case 30:
        player.state = 5;
        rival.state = 3;
        bike.state = 50;
        break;
      case 50:
        bike.state = 0;
        break;
    }
    // SpriteCB_Player e SpriteCB_Rival
    player.start(([SLOW, FAST, LOOK_BACK, LOOK_FORWARD] as const)[player.state] ?? SLOW);
    if ((player.state === 1 || player.state === 5) && player.x > -32) player.x--;
    if (player.state === 4 && player.x > 120) player.x--;
    rival.start(rival.state === 1 ? (rival.x > 200 ? FAST : STILL) : SLOW);
    rival.y2 = rival.state === 1 ? -bike.sway : rival.state === 0 ? 0 : rival.y2;
    if (rival.state === 1 && rival.x > -32) rival.x -= 2;
    if (rival.state === 2 && (++rival.steps & 3) === 0) rival.x++;
    if (rival.state === 3 && rival.x > -32) rival.x--;
    player.tick();
    rival.tick();
    bicycle++;
    for (const sprite of passing) {
      sprite.rest += sprite.speed;
      sprite.x += sprite.rest >> 16;
      sprite.rest &= 0xffff;
      if (sprite.x > 255) sprite.x = -32;
    }
  };

  const runMons = () => {
    if (slides.state === 1) {
      if (slides.position !== 0 || printed) slides.state = 2;
    } else if (slides.state === 2) {
      if (slides.count < SLIDES && ready) {
        const last = slides.count === SLIDES - 1;
        mons.push({ species: show[slides.count]!, position: slides.position, x: MON_START[slides.position]!, y: 36, state: 0, size: 16, hold: last ? 512 : 50, steps: 0, shown: false });
        slides.count++;
        slides.position = ((slides.position + 1) % 3) as 0 | 1 | 2;
        slides.delay = 50;
        slides.state = 3;
      }
    } else if (slides.delay) slides.delay--;
    else slides.state = 1;
    for (const mon of mons) {
      mon.steps++;
      if (mon.state === 0) {
        mon.shown = true;
        mon.state = 1;
      } else if (mon.state === 1) {
        if (mon.size < 256) mon.size += 8;
        else mon.state = 2;
        if (mon.position !== 1) {
          if ((mon.steps & 3) === 0) mon.y++;
          mon.x += mon.position === 0 ? -2 : 2;
        }
      } else if (mon.state === 2) {
        if (mon.hold) mon.hold--;
        else {
          mon.hold = 16;
          mon.state = 3;
        }
      } else if (mon.hold) mon.hold--;
      else mon.state = 9;
    }
    mons = mons.filter((mon) => mon.state !== 9);
  };

  const runPage = () => {
    switch (pageState) {
      case 0:
        if (!fade.active) {
          pageState = 1;
          pageDelay = 72;
          printed = false;
        }
        break;
      case 1:
        if (pageDelay) pageDelay--;
        else pageState = 2;
        break;
      case 2:
        if (!ready) {
          printed = false;
          break;
        }
        if (page >= data.pages.length) {
          ended = true;
          break;
        }
        text = pageImage(page++);
        printed = true;
        pageState = 3;
        begin(true, 0, 16, 0, mode === "mons" ? DARK_GREEN : LIGHT_GREEN);
        break;
      case 3:
        if (!fade.active) {
          pageDelay = 115;
          pageState = 4;
        }
        break;
      case 4:
        if (pageDelay) {
          pageDelay--;
          break;
        }
        pageState = 5;
        if (page % interval === 0 && page / interval < PROGRAM.length) next = true;
        else begin(true, 0, 0, 16, mode === "mons" ? DARK_GREEN : LIGHT_GREEN);
        break;
      case 5:
        if (!fade.active) {
          text = undefined;
          pageState = 2;
        }
        break;
    }
  };

  const drawBike = (): RgbaImage => {
    const scene = SCENES[mode as SceneName];
    const { far, near, grass, passing: images } = scenery.get(scene.art)!;
    const variant = (clock >> (scene.passing === "clouds" ? 3 : 2)) & 1;
    const target = createImage(240, 160);
    const sway = V_BASE + bike.sway;
    wrap(target, far[variant]!, hofs.far >> 16, V_BASE);
    for (const sprite of [...passing].reverse()) {
      const image = images[sprite.picture]!;
      blit(target, image, sprite.x - image.width / 2, sprite.y - image.height / 2 - (scene.passing === "clouds" ? V_BASE : sway));
    }
    wrap(target, near[variant]!, hofs.near >> 16, scene.sway ? sway : V_BASE);
    wrap(target, grass, hofs.grass >> 16, sway);
    const wheel = (bicycle >> 3) & 3;
    blit(target, frameOf(rivalBike!, wheel, 64, 32), rival.x - 32, 46 + 8 + rival.y2 - 16);
    blit(target, frameOf(rivalSheet!, rival.picture, 64), rival.x - 32, 46 + rival.y2 - 32);
    const rider = riders[player.picture & 3]!;
    blit(target, rider, player.x - rider.width / 2, 70 - rider.height);
    return target;
  };

  const drawMons = (): RgbaImage => {
    const target = cloneImage(field!);
    const visible = mons.filter((mon) => mon.shown && pictures.has(mon.species)).sort((a, b) => a.y - b.y);
    const layer = createImage(64, 64);
    for (const mon of visible) {
      const inverse = Math.trunc(0x10000 / mon.size);
      const matrix = [inverse, 0, 0, inverse] as const;
      if (mon.state !== 3) {
        drawAffineSprite(target, squares[mon.position]!, mon.x, mon.y, matrix);
        drawAffineSprite(target, pictures.get(mon.species)!, mon.x, mon.y, matrix);
        continue;
      }
      // ST_OAM_OBJ_BLEND: o de cima se mistura com a grama, não com o quadrado
      blit(layer, squares[mon.position]!, 0, 0);
      blit(layer, pictures.get(mon.species)!, 0, 0);
      const under = cropImage(field!, mon.x - 32, mon.y - 32, 64, 64);
      for (let i = 0; i < layer.data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const value = Math.min(31, ((layer.data[i + c]! >> 3) * mon.hold + (under.data[i + c]! >> 3) * (16 - mon.hold)) >> 4);
          layer.data[i + c] = (value << 3) | (value >> 2);
        }
      }
      blit(target, layer, mon.x - 32, mon.y - 32);
    }
    return target;
  };

  const tick = (every: number) => {
    if (loading) {
      if (!--loading) {
        load();
        begin(false, 0, 16, 0, BLACK5);
      }
    } else {
      if (!ended && ready && next) {
        next = ready = false;
        begin(false, 0, 0, 16, BLACK5);
      } else if (!ready && !fade.active) {
        if (level === 16) {
          mode = PROGRAM[++part]!;
          loading = mode === "mons" ? 2 : 4;
        } else ready = true;
      }
      if (!loading) {
        if (mode === "mons") runMons();
        else runBike();
      }
    }
    if (!ended) runPage();
    fade.update();
    if (fade.active) applyFade();
    if (clock++ % every) return;
    if (loading || level === 16) {
      emit(black, every);
      return;
    }
    let image = mode === "mons" ? drawMons() : drawBike();
    if (level) image = blendImage(image, level, BLACK5);
    if (text) blit(image, blendImage(text, textLevel, textColor), 0, 0);
    emit(image, every);
  };

  load();
  begin(false, 0, 16, 0, BLACK5);
  while (!ended) tick(mode === "mons" ? step.mons : step.bike);
  // Task_CreditsTheEnd1 a 6
  text = undefined;
  bike.state = 30;
  for (let i = 0; i < 256; i++) tick(step.bike);
  begin(false, 12, 0, 16, BLACK5);
  while (fade.active) tick(step.bike);
  const idle = new PaletteFade(16);
  let dark = 235;
  for (const [delay, from, to] of [[8, 16, 0], [6, 0, 16]] as const) {
    idle.begin(delay, from, to, BLACK5);
    for (; idle.active; dark++) idle.update();
  }
  emit(black, dark);
  emit(theEnd!, THE_END_HOLD);
}

/** Quantos quadros por pedaço do GIF: cada pedaço começa com a tela inteira, e a memória fica pequena. */
const CHUNK = 120;

/** Os pedaços do GIF dos créditos, um atrás do outro (gifContainer junta). */
export async function renderEmeraldCreditsBody(credits: EmeraldCredits, scale: number): Promise<Buffer> {
  const bodies: Buffer[] = [];
  let frames: RgbaImage[] = [];
  let durations: number[] = [];
  const flush = () => {
    if (frames.length) bodies.push(encodeGifFrames(frames, durations, scale));
    frames = [];
    durations = [];
  };
  await playEmeraldCredits(credits, (image, duration) => {
    frames.push(image);
    durations.push(duration);
    if (frames.length === CHUNK) flush();
  });
  flush();
  return Buffer.concat(bodies);
}
