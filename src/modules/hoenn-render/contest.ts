import { encodeGifFrames } from "../battle-anim/gif.js";
import { loadBattleAnimPacks } from "../battle-anim/assets.js";
import { BattleAnimMachine, type ContestMachineMon } from "../battle-anim/runtime/machine.js";
import { blit, cloneImage, createImage, cropImage, encodePng, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { spindaPic } from "../sprites/spinda.js";
import { statusSymbol, type Contest, type ContestLook, type ContestStep, type StatusSymbol } from "../campaign/emerald/contestRules.js";
import { emeraldKit, fitFont, frameOf, hoennImage, hoennManifest, print, rightX, wrap, type EmeraldFont, type EmeraldKit } from "./kit.js";
import { drawAffineSprite } from "./monAnim.js";
import { BLACK5, blendImage, type Rgb5 } from "./palette.js";

/** A tela das apresentações dos Contests (contest.c). */

const part = (file: string) => hoennImage("contest/" + file + ".png");
const manifest = () => hoennManifest<{ text: Rgb[]; audience: Rgb[]; applause: Rgb }>("contest");

export interface ContestPicMon {
  species: number;
  look?: ContestLook | undefined;
}

/** A figura de um competidor (frente ou costas), com o desenho próprio de cada Spinda e Unown. */
export async function contestPic(kit: EmeraldKit, mon: ContestPicMon, facing: "front" | "back", sprites?: SpriteRepository): Promise<RgbaImage> {
  const repository = sprites ?? (await loadDefaultSprites());
  const pokemon = repository.getPokemon(mon.species);
  const form = pokemon && ((mon.look?.form ? repository.findForm(pokemon, mon.look.form) : undefined) ?? repository.findForm(pokemon));
  const resolved = pokemon && form && repository.resolve({ pokemon, form }, { facing, shiny: mon.look?.shiny ?? false, gender: "male", animated: false, versionGroup: "emerald" });
  if (!resolved) return createImage(64, 64);
  return cropImage(await kit.battle.image(mon.look ? spindaPic(resolved.path, { species: mon.species, ...mon.look }, facing) : resolved.path), 0, 0, 64, 64);
}

const loadArt = async () => {
  const [audience, cheer, judge, symbols, choose, curtain, star, status, slider, nextTurn, numbers, applause, meter, categories, moveHearts, cursor] = await Promise.all(
    ["audience", "audience-cheer", "judge", "judge-symbols", "choose", "curtain", "star", "status", "slider-heart", "next-turn", "next-turn-numbers", "applause", "applause-meter", "categories", "move-hearts", "cursor"].map(part),
  );
  const boxes = await Promise.all([0, 1, 2, 3].map((who) => part("interface-" + who)));
  const eyes = await Promise.all([0, 1, 2, 3].map((who) => part("interface-" + who + "-eye")));
  const hearts = await Promise.all([0, 1, 2, 3].map((who) => part("hearts-" + who)));
  return { audience: audience!, cheer: cheer!, judge: judge!, symbols: symbols!, choose: choose!, curtain: curtain!, star: star!, status: status!, slider: slider!, nextTurn: nextTurn!, numbers: numbers!, applause: applause!, meter: meter!, categories: categories!, moveHearts: moveHearts!, cursor: cursor!, boxes, eyes, hearts };
};
type Art = Awaited<ReturnType<typeof loadArt>>;

/** A altura de uma caixa e onde elas começam (a coluna 18 tem a borda). */
const BOX = 40;
const BOX_LEFT = 144;
const SYMBOLS: StatusSymbol[] = ["circle", "wave", "x"];
const JUDGE = { x: 112 - 32, y: 36 - 32 };
const BUBBLE = { x: 96 - 8, y: 10 - 8 };
const JUDGE_SYMBOLS = ["swirl", "one-exclamation", "two-exclamations", "first", "last", "random", "star"] as const;
/** WIN_GENERAL_TEXT */
const TEXT = { x: 8, y: 120, width: 136, height: 32 };

/** O que as caixas mostram de cada competidor. */
interface BoxState {
  hearts: number;
  stars: number;
  symbol: StatusSymbol | "swirl" | undefined;
  /** O olho do juiz: a força do brilho (0 a 16), ou undefined parado. */
  eye: number | undefined;
}

interface View {
  contest: Pick<Contest, "mons">;
  order: readonly number[];
  boxes: BoxState[];
  text: string;
}

/** O texto em até duas linhas da caixa: na letra menor se precisar, e o que sobrar em outra página. */
export function contestPages(kit: EmeraldKit, text: string): { font: EmeraldFont; pages: string[] } {
  const flat = text.replace(/\\[nlp]|\s*\n\s*/g, " ").trim();
  const lines = (font: EmeraldFont) => wrap(kit, font, flat, TEXT.width, 99).split("\n");
  const font = (["normal", "narrow"] as const).find((each) => lines(each).length <= 2) ?? "narrow";
  const all = lines(font);
  return { font, pages: Array.from({ length: Math.ceil(all.length / 2) }, (_, page) => all.slice(page * 2, page * 2 + 2).join("\n")) };
}

const boxInk = () => {
  const { text } = manifest();
  return { fg: text[1]!, shadow: text[8]! };
};

/** DrawContestantWindows e o que vai nas caixas: nomes, corações, estrelas e símbolos (BG0 e BG2). */
function drawFront(art: Art, kit: EmeraldKit, view: View): RgbaImage {
  const target = cloneImage(art.boxes[0]!);
  view.order.forEach((turn, who) => {
    const top = turn * BOX;
    blit(target, art.boxes[who]!, BOX_LEFT, top, { sx: BOX_LEFT, sy: top, width: 240 - BOX_LEFT, height: BOX });
    const mon = view.contest.mons[who]!;
    print(target, kit, "narrow", mon.name, BOX_LEFT + 5, top + 1, boxInk());
    const trainer = "/" + mon.trainer;
    print(target, kit, "narrow", trainer, BOX_LEFT + Math.min(55, rightX(kit, "narrow", trainer, 96)), top + 1, boxInk());
    const { hearts, stars, symbol } = view.boxes[who]!;
    for (let i = 0; i < Math.abs(hearts); i++) blit(target, art.hearts[who]!, (22 + (i % 8)) * 8, top + (i < 8 ? 16 : 24), { sx: 0, sy: hearts > 0 ? 0 : 8, width: 8, height: 8 });
    for (let i = 0; i < stars; i++) blit(target, art.star, 19 * 8, top + 16 + i * 8);
    if (symbol) blit(target, art.status, 160, top + 16, { sx: 0, sy: (symbol === "swirl" ? 3 : SYMBOLS.indexOf(symbol)) * 16, width: 16, height: 16 });
  });
  if (view.text) {
    const { font } = contestPages(kit, view.text);
    print(target, kit, font, view.text, TEXT.x, TEXT.y + 1, boxInk(), { clip: TEXT });
  }
  return target;
}

/** BlendPalette nas cores 6 e 7 da caixa: o olho do juiz brilha em quem começou uma combinação. */
function drawEyes(target: RgbaImage, art: Art, view: Pick<View, "order" | "boxes">): void {
  view.order.forEach((turn, who) => {
    const level = view.boxes[who]!.eye;
    if (!level) return;
    const [from, to] = [art.boxes[who]!.data, art.eyes[who]!.data];
    for (let y = turn * BOX; y < turn * BOX + BOX; y++) {
      for (let x = BOX_LEFT; x < 240; x++) {
        const k = (y * 240 + x) * 4;
        if (from[k] === to[k] && from[k + 1] === to[k + 1] && from[k + 2] === to[k + 2]) continue;
        for (let c = 0; c < 3; c++) target.data[k + c] = from[k + c]! + (((to[k + c]! - from[k + c]!) * level) >> 4);
      }
    }
  });
}

/** O medidor de aplausos (64x32 em volta de (30, 44)); cheio, as marcas piscam até o branco. */
function drawMeter(target: RgbaImage, art: Art, level: number, x2: number, blink = 0): void {
  const image = cloneImage(art.applause);
  for (let i = 0; i < 5; i++) blit(image, art.meter, 8 + i * 8, 16, { sx: 0, sy: i < level ? 16 : 0, width: 8, height: 16 });
  if (blink) {
    const color = manifest().applause;
    for (let k = 0; k < image.data.length; k += 4) if (image.data[k + 3] && color.every((value, c) => image.data[k + c] === value)) for (let c = 0; c < 3; c++) image.data[k + c] = color[c]! + (((255 - color[c]!) * blink) >> 4);
  }
  blit(target, image, 30 - 32 + x2, 44 - 16);
}

/** sSliderHeartYPositions, que também vale para o NEXT TURN. */
const sliderY = (turn: number): number => 36 + turn * BOX;
/** UpdateHeartSlider */
const sliderTarget = (points: number): number => Math.max(0, Math.min(56, Math.trunc(points / 10) * 2));

function initialBoxes(contest: Contest): BoxState[] {
  return contest.status.map((status) => ({ hearts: 0, stars: Math.trunc(status.condition / 10), symbol: statusSymbol(status), eye: status.attention ? 0 : undefined }));
}

export interface ContestChoice {
  contest: Contest;
  /** O texto da caixa, quando o jogador não pode se apresentar (sem isto, a escolha do golpe). */
  message?: string | undefined;
  moves: { name: string; hint?: "combo" | "repeated" | undefined }[];
  cursor: number;
  /** O golpe marcado: categoria, apelo, quanto atrapalha (em pontos) e a descrição. */
  info: { category: number; appeal: number; jam: number; text: string };
}

/** Task_ShowMoveSelectScreen */
export async function composeContestChoice(screen: ContestChoice): Promise<RgbaImage> {
  const [kit, art] = await Promise.all([emeraldKit(), loadArt()]);
  const { contest } = screen;
  const target = cloneImage(art.audience);
  blit(target, art.judge, JUDGE.x, JUDGE.y);
  const boxes = initialBoxes(contest).map((box) => ({ ...box, ...(box.eye === undefined ? {} : { eye: 16 }) }));
  const view: View = { contest, order: contest.order, boxes, text: "" };
  if (screen.message) view.text = contestPages(kit, screen.message).pages[0]!;
  const front = drawFront(art, kit, view);
  drawEyes(front, art, view);
  const choosing = !screen.message;
  if (choosing) {
    front.data.set(art.choose.data.subarray(80 * 240 * 4), 80 * 240 * 4);
    const { text } = manifest();
    const { info } = screen;
    blit(front, art.cursor, 0, 88 + screen.cursor * 16);
    screen.moves.forEach(({ name, hint }, index) => {
      const colors = hint === "combo" ? { fg: [255, 139, 255] as Rgb, shadow: text[2]! } : { fg: hint === "repeated" ? text[8]! : text[15]!, shadow: hint === "repeated" ? text[1]! : text[8]! };
      print(front, kit, fitFont(kit, name, 66, ["narrow", "small"]), name, 13, 89 + index * 16, colors);
    });
    blit(front, art.categories, 88, 88, { sx: 0, sy: info.category * 16, width: 40, height: 16 });
    const white = { fg: text[15]!, shadow: text[8]! };
    print(front, kit, "normal", "/", 128, 89, white);
    for (const [row, points] of [info.appeal, info.jam].entries()) for (let i = 0; i < 8; i++) blit(front, art.moveHearts, 168 + i * 8, 88 + row * 8, { sx: 0, sy: (row * 2 + (i < Math.min(8, Math.trunc(points / 10)) ? 0 : 1)) * 8, width: 8, height: 8 });
    const flat = info.text.replace(/\\[nlp]|\s*\n\s*/g, " ");
    const font = (["normal", "narrow", "small"] as const).find((each) => wrap(kit, each, flat, 144, 99).split("\n").length <= 2) ?? "small";
    print(front, kit, font, wrap(kit, font, flat, 144, 2), 88, 121, white);
  }
  blit(target, front, 0, 0);
  contest.order.forEach((turn, who) => {
    if (!choosing || turn < 2) blit(target, art.slider, 180 - 4 + sliderTarget(contest.status[who]!.total), sliderY(turn) - 4);
  });
  drawMeter(target, art, contest.applause, 0);
  return target;
}

export const renderContestChoice = async (screen: ContestChoice, scale = 3): Promise<Buffer> => encodePng(await composeContestChoice(screen), scale);

/** SetMoveSpecificAnimData e SetMoveTargetPosition */
export interface ContestMoveAnim {
  id: number;
  /** O alvo é o próprio Pokémon. */
  self: boolean;
  /** gAnimMoveTurn de cada vez que a animação roda. */
  turns: number[];
  friendship: number;
}

export interface ContestRoundScene {
  /** Como o Contest estava antes da rodada. */
  contest: Contest;
  steps: ContestStep[];
  /** A fala de cada passo de texto, na mesma posição de steps. */
  texts: (string | undefined)[];
  /** O golpe de cada passo "move", na mesma posição de steps. */
  moves: (ContestMoveAnim | undefined)[];
}

/** Quadros do jogo por quadro do GIF. */
const STEP = 2;
const MAX_MOVE_FRAMES = 1200;
/** A parada no último quadro, que gifEnding desconta. */
export const FINAL_HOLD = 180;
/** RGB(30, 27, 8): a plateia empolgada. */
const EXCITED: Rgb5 = [30, 27, 8];

/** Onde cada parte da rodada começa: cada apresentação e o fim. */
export function contestChunks(steps: readonly ContestStep[]): number[] {
  const starts = steps.flatMap((step, index) => (step.kind === "enter" || step.kind === "totals" || (step.kind === "text" && step.label === "gText_MonWasWatchingOthers") ? [index] : []));
  return starts.map((start, index) => (index ? start : 0));
}

class RoundPlayer {
  readonly frames: RgbaImage[] = [];
  readonly durations: number[] = [];
  /** Os passos antes do pedaço desta thread só mudam o estado, sem desenhar. */
  muted = false;

  private order: number[];
  private boxes: BoxState[];
  private text = "";
  private eyeDown = [false, false, false, false];
  private eyeStopping = [false, false, false, false];
  private next: (number | "random" | undefined)[] = [];
  private bubble: number | undefined;
  private slider: { x: number[]; scale: number; angle: number } | undefined;
  private meter: number | undefined = 0;
  private level: number;
  private overflow = 0;
  private overflowDown = false;
  private blend: { color: Rgb5; level: number; target: number } = { color: EXCITED, level: 0, target: 0 };
  /** Quadros que faltam da plateia pulando (9 idas e voltas de 7 quadros cada). */
  private cheering = 0;
  private mon: { image: RgbaImage; x: number; y: number } | undefined;
  private blink: { who: number; scale: number } | undefined;
  private curtain: number | undefined;
  private machine: BattleAnimMachine | undefined;
  private front: { key: string; image: RgbaImage; base: string; plain: RgbaImage } | undefined;
  private stage: { key: string; image: RgbaImage } | undefined;
  private lastKey = "";
  private pending = 0;

  constructor(
    private readonly scene: ContestRoundScene,
    private readonly kit: EmeraldKit,
    private readonly art: Art,
    private readonly backs: RgbaImage[],
  ) {
    const { contest } = scene;
    this.order = [...contest.order];
    this.boxes = initialBoxes(contest);
    this.level = contest.applause;
    this.slider = { x: contest.status.map((status) => sliderTarget(status.total)), scale: 256, angle: 0 };
  }

  private stageImage(): RgbaImage {
    const cheer = this.cheering > 0 && Math.floor((this.cheering - 1) / 7) % 2 === 1;
    const key = cheer + " " + this.blend.level + " " + this.blend.color;
    if (this.stage?.key !== key) {
      const image = cloneImage(cheer ? this.art.cheer : this.art.audience);
      if (this.blend.level) {
        const { audience } = manifest();
        const swaps = [1, 10].map((index) => ({ from: audience[index]!, to: blendImage({ width: 1, height: 1, data: Uint8Array.from([...audience[index]!, 255]) }, this.blend.level, this.blend.color).data }));
        const { data } = image;
        for (let k = 0; k < data.length; k += 4) for (const { from, to } of swaps) if (data[k] === from[0] && data[k + 1] === from[1] && data[k + 2] === from[2]) data.set(to, k);
      }
      this.stage = { key, image };
    }
    return this.stage.image;
  }

  /** As caixas com o que tem prioridade 0 e fica parado durante um golpe. */
  private frontImage(): RgbaImage {
    const key = JSON.stringify([this.order, this.boxes, this.text, this.next]);
    if (this.front?.key !== key) {
      const view: View = { contest: this.scene.contest, order: this.order, boxes: this.boxes, text: this.text };
      const base = JSON.stringify([this.order, this.boxes.map((box) => ({ ...box, eye: 0 })), this.text]);
      const plain = this.front?.base === base ? this.front.plain : drawFront(this.art, this.kit, view);
      const image = cloneImage(plain);
      drawEyes(image, this.art, view);
      this.next.forEach((turn, who) => {
        if (turn === undefined) return;
        const y = sliderY(this.order[who]!) - 4;
        blit(image, this.art.nextTurn, 204 - 28, y);
        blit(image, this.art.numbers, 204 - 28 + 48, y, { sx: 0, sy: (turn === "random" ? 4 : turn) * 8, width: 8, height: 8 });
      });
      this.front = { key, image, base, plain };
    }
    return this.front.image;
  }

  /** SpriteCB_BlinkContestantBox: a caixa de quem vai se apresentar cresce e volta duas vezes, translúcida. */
  private drawBlink(target: RgbaImage): void {
    const { who, scale } = this.blink!;
    const top = this.order[who]! * BOX;
    const inverse = Math.trunc(0x10000 / scale);
    const layer = createImage(240, 160);
    for (const left of [152, 216]) {
      const box = createImage(64, 64);
      blit(box, this.art.boxes[who]!, 0, 0, { sx: left, sy: top, width: Math.min(64, 240 - left), height: BOX });
      drawAffineSprite(layer, box, left + 32, top + 32, [inverse, 0, 0, inverse]);
    }
    for (let k = 0; k < layer.data.length; k += 4) if (layer.data[k + 3]) for (let c = 0; c < 3; c++) target.data[k + c] = Math.min(255, (layer.data[k + c]! * 7 + target.data[k + c]! * 9) >> 4);
  }

  private compose(): RgbaImage {
    const { art } = this;
    const target = cloneImage(this.stageImage());
    blit(target, art.judge, JUDGE.x, JUDGE.y);
    if (this.mon) blit(target, this.mon.image, this.mon.x - 32, this.mon.y - 32);
    blit(target, this.frontImage(), 0, 0);
    if (this.blink) this.drawBlink(target);
    if (this.slider) {
      const { x, scale, angle } = this.slider;
      const inverse = 0x10000 / scale;
      const [cos, sin] = [Math.cos((angle * Math.PI) / 128), Math.sin((angle * Math.PI) / 128)];
      const matrix = [inverse * cos, -inverse * sin, inverse * sin, inverse * cos].map(Math.trunc) as unknown as readonly [number, number, number, number];
      this.order.forEach((turn, who) => drawAffineSprite(target, art.slider, 180 + x[who]!, sliderY(turn), matrix));
    }
    if (this.meter !== undefined) drawMeter(target, art, this.level, this.meter, this.overflow);
    if (this.bubble !== undefined) blit(target, frameOf(art.symbols, this.bubble, 16), BUBBLE.x, BUBBLE.y);
    if (this.curtain !== undefined) blit(target, art.curtain, 0, -this.curtain);
    return target;
  }

  private visualKey(): string {
    const { mon, blink, slider, meter, level, overflow, bubble, curtain } = this;
    this.stageImage();
    this.frontImage();
    return [this.stage!.key, this.front!.key, mon && mon.x + "," + mon.y, blink?.scale, JSON.stringify(slider), meter, level, overflow, bubble, curtain].join("|");
  }

  /** O que anda sozinho a cada quadro: o olho do juiz, a plateia e o medidor cheio. */
  private tick(): void {
    this.boxes.forEach((box, who) => {
      if (box.eye === undefined) return;
      box.eye += this.eyeDown[who] ? -1 : 1;
      if (box.eye === 16 || box.eye <= 0) {
        this.eyeDown[who] = box.eye === 16;
        if (box.eye <= 0 && this.eyeStopping[who]) {
          box.eye = undefined;
          this.eyeStopping[who] = false;
        }
      }
    });
    if (this.cheering) this.cheering--;
    if (this.blend.level !== this.blend.target) this.blend.level += Math.sign(this.blend.target - this.blend.level);
    if (this.level > 4 || this.overflow) {
      this.overflow += this.overflowDown ? -1 : 1;
      if (this.overflow === 16 || this.overflow <= 0) this.overflowDown = this.overflow === 16;
    }
  }

  private push(image: RgbaImage, duration: number): void {
    this.frames.push(image);
    this.durations.push(duration);
  }

  /** Fecha o tempo do quadro que está na tela. */
  private settle(): void {
    if (this.pending && this.durations.length) this.durations[this.durations.length - 1]! += this.pending;
    this.pending = 0;
  }

  /** O quadro de agora, se mudou alguma coisa desde o último. */
  private show(): void {
    if (this.muted) return;
    const key = this.visualKey();
    if (key !== this.lastKey) {
      this.settle();
      this.push(this.compose(), 0);
      this.lastKey = key;
    }
  }

  hold(frames: number, each?: (frame: number) => void): void {
    for (let i = 1; i <= frames; i++) {
      each?.(i);
      this.tick();
      if (i % STEP === 1 || i === frames) this.show();
      this.pending++;
    }
  }

  private setText(text: string): void {
    this.text = text;
  }

  private say(text: string, wait = true): void {
    const { pages } = contestPages(this.kit, text);
    pages.forEach((page, index) => {
      this.setText(page);
      if (wait || index < pages.length - 1) this.hold(Math.max(45, page.length * 2));
    });
  }

  private enter(who: number): void {
    this.setText("");
    this.machine = undefined;
    if (!this.muted) {
      const target = this.steps.slice(this.at).find((step) => step.kind === "move" && step.who === who) as Extract<ContestStep, { kind: "move" }> | undefined;
      const mon = (index: number): ContestMachineMon => ({ species: this.packs!.data.nationalToSpecies[this.scene.contest.mons[index]!.species] || this.scene.contest.mons[index]!.species, personality: this.scene.contest.mons[index]!.look?.personality ?? 0, pic: this.backs[index]! });
      const copies = target && (target.move === "transform" || target.move === "role-play");
      this.machine = new BattleAnimMachine(this.packs!, {
        double: false,
        battlers: [],
        background: this.art.audience,
        textboxY: 160,
        contest: { front: this.frontImage(), palette: Uint16Array.from(manifest().audience, ([r, g, b]) => (r >> 3) | ((g >> 3) << 5) | ((b >> 3) << 10)), judge: this.art.judge, mon: mon(who), ...(copies ? { target: mon(target.target) } : {}) },
      });
    }
    const mon = this.machine?.contestMon();
    const grow = (frame: number) => (frame > 60 ? undefined : { who, scale: 256 + 3 * (15 - Math.abs(15 - (frame % 30))) });
    this.hold(91, (frame) => {
      if (mon) this.mon = { ...mon, x: mon.x + Math.max(0, 120 - frame * 2) };
      this.blink = grow(frame);
    });
  }

  packs: Awaited<ReturnType<typeof loadBattleAnimPacks>> | undefined;
  private at = 0;
  private get steps(): ContestStep[] {
    return this.scene.steps;
  }

  /** DoMoveAnim: o golpe na máquina das animações de batalha, no modo de Contest. */
  private move(move: ContestMoveAnim | undefined): void {
    const { machine } = this;
    if (!machine || !move) return;
    this.settle();
    this.lastKey = "";
    const frame = (index: number) => {
      const eyes = this.boxes.some((box) => box.eye !== undefined);
      this.tick();
      if (eyes && index % 4 === 0) machine.setContestFront(this.frontImage());
      if (index % STEP) this.push(brighten(machine.frame()), STEP);
      else machine.skipFrame();
    };
    try {
      machine.setContestFront(this.frontImage());
      move.turns.forEach((turn, index) => {
        // APPEALSTATE_MOVE_ANIM_MULTITURN
        if (index) for (let i = 1; i <= 31; i++) frame(i);
        machine.launchContestMove(move.id, { self: move.self, turn, friendship: move.friendship });
        for (let i = 1; machine.animActive && i <= MAX_MOVE_FRAMES; i++) frame(i);
      });
      this.mon = expandMon(machine.contestMon());
    } catch {
      // um golpe que a máquina não sabe animar fica só na fala
      this.hold(30);
    }
  }

  /** UpdateAppealHearts: um coração a cada 15 quadros. */
  private hearts(who: number, from: number, to: number): void {
    const count = (points: number) => Math.max(-16, Math.min(16, Math.trunc(points / 10)));
    const box = this.boxes[who]!;
    box.hearts = count(from);
    const target = count(to);
    while (box.hearts !== target) {
      this.hold(15);
      box.hearts += Math.sign(target - box.hearts);
    }
    this.hold(15);
  }

  private slideMeter(out: boolean): void {
    if (out && this.meter === undefined) return;
    this.hold(11, (frame) => (this.meter = out ? -Math.floor(frame * 6.5) : Math.min(0, Math.floor(frame * 6.5) - 70)));
    this.meter = out ? undefined : 0;
  }

  /** O que a plateia ainda faz depois dos corações: pular até o fim e voltar à cor de antes. */
  private calmCrowd(): void {
    if (this.cheering) this.hold(this.cheering);
    if (!this.blend.target) return;
    this.blend.target = 0;
    this.hold(this.blend.level + 2);
  }

  private drop(): void {
    this.hold(23, (frame) => (this.curtain = Math.max(0, 160 - frame * 7)));
  }

  private raise(): void {
    this.hold(23, (frame) => (this.curtain = frame * 7));
    this.curtain = undefined;
  }

  /** Antes da primeira apresentação: o medidor sai e os corações das barras giram e somem. */
  start(): void {
    this.setText("");
    this.hold(6);
    const out = this.slider!;
    this.hold(20, (frame) => {
      this.meter = frame > 11 ? undefined : -Math.floor(frame * 6.5);
      this.slider = { ...out, scale: 256 - frame * 10, angle: -frame * 20 };
    });
    this.slider = undefined;
    this.hold(20);
  }

  play(from: number, to: number): void {
    this.muted = from > 0;
    this.start();
    for (this.at = 0; this.at < to; this.at++) {
      if (this.at === from) this.muted = false;
      this.step(this.steps[this.at]!, this.scene.texts[this.at] ?? "");
    }
    if (to === this.steps.length) this.hold(FINAL_HOLD);
    this.settle();
  }

  private step(step: ContestStep, text: string): void {
    const following = this.steps[this.at + 1]?.kind;
    switch (step.kind) {
      case "enter":
        return this.enter(step.who);
      case "text":
        if (step.press) {
          this.say(text);
          return this.hold(60);
        }
        this.say(text, following !== "judge");
        if (step.label === "gText_MonWasWatchingOthers") this.hold(30);
        return;
      case "move":
        return this.move(this.scene.moves[this.at]);
      case "unnerved":
        for (const who of step.who) this.boxes[who]!.symbol = "swirl";
        return;
      case "judge":
        this.bubble = JUDGE_SYMBOLS.indexOf(step.symbol);
        this.hold(85);
        this.bubble = undefined;
        if (step.symbol.endsWith("exclamations") || step.symbol === "one-exclamation") this.hold(50);
        return;
      case "next":
        this.next = [...step.order];
        return;
      case "hearts":
        return this.hearts(step.who, step.from, step.to);
      case "stars":
        this.boxes[step.who]!.stars = step.count;
        return this.hold(21);
      case "status":
        this.boxes[step.who]!.symbol = step.symbol;
        return;
      case "eye": {
        const box = this.boxes[step.who]!;
        if (step.on) {
          box.eye = 0;
          this.eyeDown[step.who] = this.eyeStopping[step.who] = false;
        } else if (box.eye !== undefined) this.eyeStopping[step.who] = true;
        return;
      }
      case "crowd":
        this.blend = { color: step.excited ? EXCITED : BLACK5, level: 0, target: step.excited ? Math.min(16, step.level * 3) : 12 };
        if (step.excited) this.cheering = 9 * 14;
        this.slideMeter(false);
        this.hold(21);
        this.level = step.level;
        return this.hold(30);
      case "exit":
        this.calmCrowd();
        this.setText("");
        this.slideMeter(true);
        if (this.level > 4) this.level = 0;
        this.overflow = 0;
        this.hold(25, () => {
          if (this.mon) this.mon = { ...this.mon, x: this.mon.x - 6 };
        });
        this.mon = undefined;
        return this.hold(30);
      case "totals": {
        this.next = [];
        this.setText("");
        this.hold(21);
        const x = this.scene.contest.status.map((status) => sliderTarget(status.total));
        this.hold(20, (frame) => (this.slider = { x: [...x], scale: 56 + frame * 10, angle: frame * 20 }));
        this.slider = { x, scale: 256, angle: 0 };
        this.hold(21);
        const targets = step.points.map(sliderTarget);
        this.hold(Math.max(...targets.map((target, who) => Math.abs(target - x[who]!))), () => (this.slider = { x: this.slider!.x.map((value, who) => value + Math.sign(targets[who]! - value)), scale: 256, angle: 0 }));
        return this.hold(6);
      }
      case "curtain":
        this.drop();
        this.order = [...step.order];
        for (const box of this.boxes) Object.assign(box, { hearts: 0 });
        step.symbols.forEach((symbol, who) => (this.boxes[who]!.symbol = symbol));
        this.setText("");
        this.hold(55);
        this.raise();
        if (following) return;
        this.slideMeter(false);
        return this.hold(30);
      case "end":
        this.drop();
        return this.hold(50);
    }
  }
}

/** As cores da máquina (5 bits, sem completar) como as das imagens. */
function brighten(image: RgbaImage): RgbaImage {
  const { data } = image;
  for (let k = 0; k < data.length; k++) if (k % 4 !== 3) data[k] = data[k]! | (data[k]! >> 5);
  return image;
}

const expandMon = <T extends { image: RgbaImage }>(mon: T | undefined): T | undefined => mon && { ...mon, image: brighten(mon.image) };

/** Os quadros de um pedaço da rodada (contestChunks), com o estado de antes dele já no lugar. */
export async function composeContestRound(scene: ContestRoundScene, from: number, to: number): Promise<{ frames: RgbaImage[]; durations: number[] }> {
  const [kit, art, packs] = await Promise.all([emeraldKit(), loadArt(), loadBattleAnimPacks("emerald")]);
  const backs = await Promise.all(scene.contest.mons.map((mon) => contestPic(kit, mon, "back")));
  const player = new RoundPlayer(scene, kit, art, backs);
  player.packs = packs;
  player.play(from, to);
  return { frames: player.frames, durations: player.durations };
}

export async function renderContestRoundBody(scene: ContestRoundScene, from: number, to: number, scale: number): Promise<Buffer> {
  const { frames, durations } = await composeContestRound(scene, from, to);
  return encodeGifFrames(frames, durations, scale);
}
