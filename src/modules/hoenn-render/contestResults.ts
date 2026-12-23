import { encodeGifFrames } from "../battle-anim/gif.js";
import { blit, cloneImage, createImage, cropImage, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { random16, seededRng } from "../../domain/pokemon/rng.js";
import type { Rng } from "../../domain/pokemon/types.js";
import { CONTEST_CATEGORIES, playerOf, totalPoints, type Contest } from "../campaign/emerald/contestRules.js";
import { contestPic, FINAL_HOLD } from "./contest.js";
import { emeraldKit, fitFont, frameOf, hoennImage, hoennManifest, print, rightX, sine, textWidth, type EmeraldKit } from "./kit.js";
import { blendImage, PaletteFade } from "./palette.js";

/** A tela de resultado dos Contests (contest_util.c, de CB2_StartShowContestResults em diante). */

export interface ContestResultsScene {
  contest: Pick<Contest, "category" | "rank" | "mons" | "round1" | "status" | "standings" | "players" | "me">;
  /** As falas da caixa que desliza: o anúncio, a primeira avaliação, a segunda e quem venceu. */
  texts: { announcing: string; preliminary: string; round2: string; winner: string };
  /** O sorteio dos confetes: cada pedaço do GIF refaz a animação do começo, e todos precisam ser iguais. */
  seed: number;
}

/** Quadros do jogo por quadro do GIF: o fundo anda sem parar, e com 2 o arquivo passaria do limite do Discord. */
const STEP = 3;
/** Quadros do jogo por pedaço do GIF. */
const CHUNK = 240;
const RANKS = ["normal", "super", "hyper", "master"] as const;
const MARKS = 10;
/** MAX_BAR_LENGTH: 11 tiles. */
const MAX_BAR = 88;
const SLIDE = 1088;
const MON_SLIDE = 6;
const MARK = { starEmpty: 0, star: 1, starCounted: 2, heartEmpty: 3, heart: 4, heartCounted: 5, black: 6, blackCounted: 7 };

/** Uma conta em ponto fixo do jogo: a metade ou mais arredonda para cima. */
const round = (value: number, one: number): number => Math.floor(value / one) + (value % one > one / 2 - 1 ? 1 : 0);

interface MonResult {
  stars: number;
  hearts: number;
  lost: boolean;
  preliminary: number;
  round2: number;
}

/** CalculateContestantsResultData: as estrelas, os corações e o comprimento das barras. */
export function contestResultData(contest: ContestResultsScene["contest"]): MonResult[] {
  const totals = totalPoints(contest);
  const highest = Math.max(...totals) < 0 ? Math.min(...totals) : Math.max(...totals);
  const length = (points: number): number => round(Math.floor(round(Math.floor((points * 1000) / Math.abs(highest || 1)), 10) * 0x5800 / 100), 0x100);
  return contest.round1.map((points, who) => {
    const second = contest.status[who]!.total * 2;
    const result = { stars: Math.min(MARKS, Math.ceil(points / 63)), hearts: Math.min(MARKS, Math.ceil(Math.abs(second) / 80)), lost: second < 0, preliminary: length(points), round2: length(Math.abs(second)) };
    // só a barra de quem venceu fica cheia
    if (contest.standings![who] && result.preliminary + (result.lost ? -result.round2 : result.round2) === MAX_BAR) {
      if (!result.lost && result.round2 > 0) result.round2--;
      else if (result.preliminary > 0) result.preliminary--;
    }
    return result;
  });
}

const loadArt = async (contest: ContestResultsScene["contest"]) => {
  const category = CONTEST_CATEGORIES[contest.category]!;
  const [bg, board, title, lit, marks, marksLit, bar, barLit, places, placesLit, banner, window, confetti] = await Promise.all(
    ["bg", category, "title-" + category + "-" + (contest.players ? "link" : RANKS[contest.rank]), "lit", "marks", "marks-lit", "bar", "bar-lit", "places", "places-lit", "banner", "window"]
      .map((name) => "results-" + name)
      .concat("confetti")
      .map((name) => hoennImage("contest/" + name + ".png")),
  );
  return { bg: bg!, board: board!, title: title!, lit: lit!, marks: marks!, marksLit: marksLit!, bar: bar!, barLit: barLit!, places: places!, placesLit: placesLit!, banner: banner!, window: window!, confetti: confetti! };
};
type Art = Awaited<ReturnType<typeof loadArt>>;

const palettes = () => hoennManifest<{ results: Rgb[]; window: Rgb[] }>("contest");

/** O ícone de um competidor sem a primeira linha de tiles, nos dois quadros (LoadContestMonIcon). */
async function contestIcons(kit: EmeraldKit, mon: Contest["mons"][number]): Promise<RgbaImage[]> {
  const file = "assets/pc/icons/" + String(mon.species).padStart(4, "0");
  const icon = await kit.battle.image(file + (mon.look?.form ? "-" + mon.look.form : "") + ".png").catch(() => kit.battle.image(file + ".png")).catch(() => undefined);
  return [8, 40].map((top) => (icon ? cropImage(icon, 0, top, 32, 24) : createImage(32, 24)));
}

/** Cada pixel anda level/16 da primeira imagem até a segunda (BlendPalette numa cor só). */
function mixImages(from: RgbaImage, to: RgbaImage, level: number): RgbaImage {
  if (!level) return from;
  const out = cloneImage(from);
  const [a, b] = [new Uint32Array(from.data.buffer, from.data.byteOffset, from.data.byteLength >> 2), new Uint32Array(to.data.buffer, to.data.byteOffset, to.data.byteLength >> 2)];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    for (let c = i * 4; c < i * 4 + 3; c++) {
      const start = from.data[c]! >> 3;
      const value = start + ((((to.data[c]! >> 3) - start) * level) >> 4);
      out.data[c] = (value << 3) | (value >> 2);
    }
  }
  return out;
}

/** DrawResultsTextWindow: a caixa do tamanho da fala e onde ela para, no meio da tela. */
function textWindow(kit: EmeraldKit, art: Art, text: string): { image: RgbaImage; x: number } {
  const { window } = palettes();
  const font = fitFont(kit, text, 215);
  const width = textWidth(kit, font, text);
  const tiles = Math.min(28, Math.floor((width + 9) / 8));
  const image = createImage((tiles + 2) * 8, 32);
  const tile = (index: number, x: number, y: number) => blit(image, art.window, x * 8, y * 8, { sx: 0, sy: index * 8, width: 8, height: 8 });
  const right = tiles + 1;
  tile(0, 0, 0);
  tile(1, right, 0);
  tile(2, 0, 3);
  tile(3, right, 3);
  for (const y of [1, 2]) {
    tile(4, 0, y);
    tile(5, right, y);
  }
  for (let x = 1; x < right; x++) {
    tile(6, x, 0);
    tile(7, x, 3);
  }
  fillRect(image, 8, 8, tiles * 8, 16, window[1]!);
  print(image, kit, font, text, 8 + Math.trunc((tiles * 8 - width) / 2), 9, { fg: window[15]!, shadow: window[14]! });
  return { image, x: (240 - image.width) / 2 };
}

type Slide = "off" | "entering" | "arrived" | "leaving";

interface Confetti {
  x: number;
  y: number;
  x2: number;
  frame: number;
  /** data[0] a data[4] do sprite. */
  sway: number;
  amplitude: number;
  speed: number;
  angle: number;
  carry: number;
}

class ResultsPlayer {
  frame = 0;
  private readonly results: MonResult[];
  private readonly winner: number;
  private readonly rng: Rng;
  private readonly fade = new PaletteFade(16);
  private readonly script = this.main();
  private done = false;

  private scroll = { x: 0, y: 0 };
  private text: ReturnType<typeof textWindow> | undefined;
  /** O canto esquerdo da caixa que desliza. */
  private box = { x: 240, carry: 0, timer: -1, state: "off" as Slide, landed: false };
  private flash: { delay: number; level: number; down: boolean } | undefined;
  private counted = [0, 1, 2, 3].map(() => ({ stars: 0, hearts: 0 }));
  private bars = [0, 0, 0, 0];
  private targets: { who: number; target: number; down: boolean }[] = [];
  private standings: { who: number; wait: number }[] = [];
  private printed = [false, false, false, false];
  private glow: { level: number; down: boolean } | undefined;
  private bounce: { timer: number; next: number; icon: number } | undefined;
  /** gBattle_WIN0V: a metade da altura da faixa de quem venceu. */
  private banner = 0;
  private mon: { x: number; wait: number; state: "entering" | "in" | "leaving" | "gone" } | undefined;
  private confetti: Confetti[] | undefined;
  private confettiTimer = 0;
  private cache = new Map<string, { key: string; image: RgbaImage }>();

  constructor(
    private readonly scene: ContestResultsScene,
    private readonly kit: EmeraldKit,
    private readonly art: Art,
    private readonly icons: RgbaImage[][],
    private readonly pic: RgbaImage,
  ) {
    this.results = contestResultData(scene.contest);
    this.winner = scene.contest.standings!.indexOf(0);
    this.rng = seededRng(scene.seed);
    this.fade.begin(0, 16, 0, [0, 0, 0]);
  }

  /** Um quadro do jogo; false quando a tela só espera o jogador. */
  advance(): boolean {
    if (this.done) return false;
    this.moveSprites();
    if (this.script.next().done) this.done = true;
    this.runTasks();
    this.fade.update();
    this.frame++;
    return !this.done;
  }

  private slideIn(text: string, timer: number): void {
    this.text = textWindow(this.kit, this.art, text);
    this.box = { x: 240, carry: 0, timer, state: "entering", landed: false };
  }

  private slideOut(): void {
    this.box.carry = 0;
    this.box.state = "leaving";
  }

  private moveSprites(): void {
    const { box } = this;
    if (box.state === "entering" || box.state === "leaving") {
      if (box.landed && box.state === "entering") box.state = "arrived";
      else {
        const delta = box.carry + SLIDE;
        box.x -= delta >> 8;
        box.carry = delta & 0xff;
        if (box.state === "entering") {
          box.x = Math.max(box.x, this.text!.x);
          box.landed = box.x === this.text!.x;
        } else if (box.x + 32 < -224) box.state = "off";
      }
    }
    if (box.state === "arrived" && box.timer >= 0 && --box.timer === -1) this.slideOut();
    const { mon } = this;
    if (mon?.state === "entering") {
      if (mon.wait) mon.wait--;
      else {
        mon.x = Math.max(120, mon.x - MON_SLIDE);
        if (mon.x === 120) mon.state = "in";
      }
    } else if (mon?.state === "leaving") {
      mon.x -= MON_SLIDE;
      if (mon.x < -32) mon.state = "gone";
    }
    this.confetti = this.confetti?.filter((bit) => {
      bit.angle += bit.sway;
      bit.x2 = (sine((bit.angle >> 8) & 0xff) * bit.amplitude) >> 8;
      const delta = bit.carry + bit.speed;
      bit.x += delta >> 8;
      bit.carry = delta & 0xff;
      bit.y++;
      return bit.x <= 248 && bit.y <= 116;
    });
  }

  private runTasks(): void {
    const { bounce, glow, flash } = this;
    if (bounce && bounce.timer++ === 14) {
      bounce.timer = 0;
      bounce.icon = bounce.next;
      bounce.next ^= 1;
    }
    this.standings = this.standings.filter((standing) => {
      if (standing.wait-- > 0) return true;
      this.printed[standing.who] = true;
      return false;
    });
    this.targets = this.targets.filter(({ who, target, down }) => {
      if (this.bars[who] === target) return false;
      this.bars[who] = (down ? this.bars[who]! <= 0 : this.bars[who]! >= MAX_BAR) ? target : this.bars[who]! + (down ? -1 : 1);
      return true;
    });
    if (glow) {
      glow.level += glow.down ? -1 : 1;
      if (glow.level === 16 || glow.level === 0) glow.down = glow.level === 16;
    }
    if (this.confetti && ++this.confettiTimer === 5) {
      this.confettiTimer = 0;
      const random = (count: number) => random16(this.rng) % count;
      if (this.confetti.length < 40) this.confetti.push({ x: random(240) - 20, y: 44, sway: random(512), amplitude: random(24) + 16, speed: random(256) + 48, frame: random(17), x2: 0, angle: 0, carry: 0 });
    }
    if (flash && ++flash.delay === 2) {
      flash.delay = 0;
      flash.level += flash.down ? -1 : 1;
      if (flash.level === 16 || flash.level === 0) flash.down = flash.level === 16;
    }
    this.scroll.x += 2;
    this.scroll.y += 1;
    if (this.scroll.x > 255) this.scroll.x -= 255;
    if (this.scroll.y > 255) this.scroll.y -= 255;
  }

  /** Task_ShowPreliminaryResults e Task_ShowRound2Results: cada marca contada empurra as barras, no compasso do brilho. */
  private *count(second: boolean): Generator<undefined> {
    for (let turn = 0; ; turn++) {
      while (this.flash!.level) yield;
      this.results.forEach(({ stars, hearts, lost, preliminary, round2 }, who) => {
        const marks = second ? hearts : stars;
        if (turn >= marks) return;
        this.counted[who]![second ? "hearts" : "stars"]++;
        const step = round(Math.floor(((second ? round2 : preliminary) * 0x10000) / marks) * (turn + 1), 0x10000);
        this.targets.push({ who, target: !second ? step : preliminary + (lost ? -step : step), down: second && lost });
      });
      if (!this.targets.length) return;
      yield;
      while (this.targets.length) yield;
    }
  }

  private *wait(frames: number): Generator<undefined> {
    for (let i = 0; i < frames; i++) yield;
  }

  private *until(state: Slide): Generator<undefined> {
    while (this.box.state !== state) yield;
    yield;
  }

  private *main(): Generator<undefined> {
    const { texts, contest } = this.scene;
    while (this.fade.active) yield;
    yield;
    this.flash = { delay: 0, level: 0, down: false };
    this.slideIn(texts.announcing, 120);
    yield* this.until("off");
    yield* this.wait(21);
    this.slideIn(texts.preliminary, -1);
    yield* this.until("arrived");
    yield* this.count(false);
    this.slideOut();
    yield* this.until("off");
    yield* this.wait(20);
    this.slideIn(texts.round2, -1);
    yield* this.until("arrived");
    yield* this.count(true);
    this.slideOut();
    yield* this.until("off");
    yield* this.wait(31);
    this.standings = contest.standings!.map((place, who) => ({ who, wait: (3 - place) * 40 + 1 }));
    while (this.standings.length) yield;
    yield* this.wait(31);
    this.glow = { level: 0, down: false };
    this.bounce = { timer: 0, next: 0, icon: 0 };
    yield* this.wait(21);
    this.slideIn(texts.winner, -1);
    yield* this.wait(2);
    this.mon = { x: 272, wait: 10, state: "entering" };
    this.confetti = [];
    while (this.banner < 32) {
      yield;
      this.banner += 2;
    }
    while (this.mon.state === "entering") yield;
    yield* this.wait(121);
    this.mon.state = "leaving";
    while (this.mon.state === "leaving") yield;
    while (this.banner > 0) {
      yield;
      this.banner -= 2;
    }
    this.confetti = undefined;
    // o jogo fica aqui até apertarem A; o último quadro é o da caixa de quem venceu acesa
    do yield;
    while (this.glow.down || this.glow.level !== 15);
  }

  private cached(name: string, key: string, draw: () => RgbaImage): RgbaImage {
    const known = this.cache.get(name);
    if (known?.key === key) return known.image;
    const image = draw();
    this.cache.set(name, { key, image });
    return image;
  }

  /** BG2: as caixas, as barras e as colocações, com as cores de sempre ou com as do brilho. */
  private board(lit: boolean): RgbaImage {
    const { art } = this;
    return this.cached("board" + lit, this.bars + "|" + this.printed, () => {
      const target = cloneImage(lit ? art.lit : art.board);
      for (let who = 0; who < 4; who++) {
        const top = who * 24 + 40;
        for (let i = 0; i < 11; i++) blit(target, lit ? art.barLit : art.bar, (7 + i) * 8, top + 8, { sx: 0, sy: Math.max(0, Math.min(8, this.bars[who]! - i * 8)) * 8, width: 8, height: 8 });
        if (this.printed[who]) blit(target, frameOf(lit ? art.placesLit : art.places, this.scene.contest.standings![who]!, 16), 8, top);
      }
      return target;
    });
  }

  /** BG1: os ícones e os nomes. */
  private labels(): RgbaImage {
    return this.cached("labels", String(this.bounce?.icon), () => {
      const { kit } = this;
      const { results } = palettes();
      const target = createImage(240, 160);
      this.scene.contest.mons.forEach((mon, who) => {
        const top = who * 24 + 32;
        blit(target, this.icons[who]![who === this.winner ? (this.bounce?.icon ?? 0) : 0]!, 24, top);
        const colors = { fg: results[who === playerOf(this.scene.contest) ? 2 : 1]!, shadow: results[8]! };
        const trainer = "/" + mon.trainer;
        const font = fitFont(kit, trainer, 96, ["narrow", "small"]);
        const left = Math.min(50, rightX(kit, font, trainer, 96));
        print(target, kit, fitFont(kit, mon.name, left, ["narrow", "small"]), mon.name, 56, top + 2, colors);
        print(target, kit, font, trainer, 56 + left, top + 2, colors);
      });
      return target;
    });
  }

  /** As estrelas e os corações; os que faltam contar brilham. */
  private marks(): RgbaImage {
    const level = this.flash?.level ?? 0;
    return this.cached("marks", level + "|" + JSON.stringify(this.counted), () => {
      const sheet = mixImages(this.art.marks, this.art.marksLit, level);
      const target = createImage(240, 160);
      this.results.forEach(({ stars, hearts, lost }, who) => {
        const top = who * 24 + 40;
        const done = this.counted[who]!;
        const row = (total: number, counted: number, y: number, [empty, full, dim]: readonly [number, number, number]) => {
          for (let i = 0; i < MARKS; i++) blit(target, sheet, 152 + i * 8, y, { sx: 0, sy: (i >= total ? empty : i >= total - counted ? dim : full) * 8, width: 8, height: 8 });
        };
        row(stars, done.stars, top, [MARK.starEmpty, MARK.star, MARK.starCounted]);
        row(hearts, done.hearts, top + 8, lost ? [MARK.heartEmpty, MARK.black, MARK.blackCounted] : [MARK.heartEmpty, MARK.heart, MARK.heartCounted]);
      });
      return target;
    });
  }

  compose(): RgbaImage {
    const { art, scroll, glow, banner, mon } = this;
    const target = createImage(240, 160);
    for (const y of [-scroll.y, 256 - scroll.y]) for (const x of [-scroll.x, 256 - scroll.x]) blit(target, art.bg, x, y);
    blit(target, this.board(false), 0, 0);
    if (glow) {
      const box = { x: 0, y: this.winner * 24 + 32, width: 240, height: 24 };
      const crop = (image: RgbaImage) => cropImage(image, box.x, box.y, box.width, box.height);
      blit(target, mixImages(crop(this.board(false)), crop(this.board(true)), glow.level), box.x, box.y);
    }
    blit(target, art.title, 0, 0);
    blit(target, this.labels(), 0, 0);
    blit(target, this.marks(), 0, 0);
    if (this.text && this.box.state !== "off") blit(target, this.text.image, this.box.x, 128);
    if (banner) {
      const clip = { x: 0, y: 80 - banner, width: 240, height: banner * 2 };
      blit(target, art.banner, 0, 0, { clip });
      if (mon) blit(target, this.pic, mon.x - 32, 48, { clip });
      for (const bit of this.confetti ?? []) blit(target, art.confetti, bit.x + bit.x2 - 4, bit.y - 4, { sx: 0, sy: bit.frame * 8, width: 8, height: 8, clip });
    }
    return blendImage(target, this.fade.bg, [0, 0, 0]);
  }
}

async function resultsPlayer(scene: ContestResultsScene): Promise<ResultsPlayer> {
  const [kit, art] = await Promise.all([emeraldKit(), loadArt(scene.contest)]);
  const winner = scene.contest.mons[scene.contest.standings!.indexOf(0)]!;
  return new ResultsPlayer(scene, kit, art, await Promise.all(scene.contest.mons.map((mon) => contestIcons(kit, mon))), await contestPic(kit, winner, "front"));
}

/** Onde começa cada pedaço do GIF, em quadros do jogo, e onde a animação acaba. */
export async function contestResultsChunks(scene: ContestResultsScene): Promise<number[]> {
  const player = await resultsPlayer(scene);
  while (player.advance());
  return [...Array.from({ length: Math.ceil(player.frame / CHUNK) }, (_, index) => index * CHUNK), player.frame];
}

/** Os quadros de from até to; o pedaço que chega ao fim termina parado na tela de quem venceu. */
export async function composeContestResults(scene: ContestResultsScene, from: number, to: number): Promise<{ frames: RgbaImage[]; durations: number[] }> {
  const player = await resultsPlayer(scene);
  const frames: RgbaImage[] = [];
  const durations: number[] = [];
  let running = true;
  while (running && player.frame < to) {
    running = player.advance();
    const at = player.frame - 1;
    if (at < from || (at % STEP && running)) continue;
    frames.push(player.compose());
    durations.push(running ? STEP : FINAL_HOLD);
  }
  return { frames, durations };
}

export async function renderContestResultsBody(scene: ContestResultsScene, from: number, to: number, scale: number): Promise<Buffer> {
  const { frames, durations } = await composeContestResults(scene, from, to);
  return encodeGifFrames(frames, durations, scale);
}
