import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import { encodeGif } from "../battle-anim/gif.js";
import { blit, cloneImage, createImage, cropImage, encodePng, fillRect, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { SpriteRepository } from "../sprites/SpriteRepository.js";
import { drawDialogue, drawDialogueFrame, drawMenu, emeraldKit, frameOf, hoennImage, sine, type EmeraldKit, type EmeraldMenu } from "./kit.js";
import { drawAffineSprite, frontPictures, monEntrance, STILL } from "./monAnim.js";
import { BLACK5, blendImage, PaletteFade, WHITE5, type Rgb5 } from "./palette.js";

/**
 * A abertura do novo jogo do Emerald (main_menu.c, Task_NewGameBirchSpeech_*): o Prof. Birch com o Lotad, o chão que
 * desliza, o Brendan ou a May em (180, 60) com MENINO/MENINA e, com o nome escolhido, a despedida em que o jogador
 * encolhe e entra no jogo.
 */
export type NewGameGender = "male" | "female";

const LOTAD = 270;
const BIRCH = { x: 136, y: 60 };
const LOTAD_AT = { x: 100, y: 75 };
const BALL = { x: 112, y: 58 };
const PLAYER = { x: 180, y: 60 };
const FAREWELL_X = 120;
const PLATFORM_LEFT = -60;
/** gBallOpenFadeColors[BALL_POKE]. */
const BALL_COLOR: Rgb5 = [31, 22, 30];
/** sNewGameBirchSpeechTextWindows[1] e CreateYesNoMenuParameterized(2, 1). */
const GENDER_MENU: Omit<EmeraldMenu, "cursor"> = { left: 3, top: 5, width: 6, options: ["MENINO", "MENINA"] };
const NAME_MENU: Omit<EmeraldMenu, "cursor"> = { left: 3, top: 2, width: 5, options: ["SIM", "NÃO"] };
/** Um quadro do GIF a cada dois do jogo. */
const STEP = 2;

let speech: Record<string, { pt: string }> | undefined;
/** As falas de data/text/birch_speech.inc em português, uma por gText_Birch_*. */
function birchText(name: string, player = ""): string {
  speech ??= JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "hoenn", "prof-birch.json"), "utf8")) as Record<string, { pt: string }>;
  return speech["gText_Birch_" + name]!.pt.replaceAll("{PLAYER}", player).replaceAll("{KUN}", "");
}

/** As caixas de uma fala: \p limpa a caixa e \l sobe uma linha. */
export function speechBoxes(text: string): string[] {
  return text.split("\\p").flatMap((page) => {
    const lines = page.split(/\\n|\\l/).filter((line) => line.trim());
    return lines.length ? Array.from({ length: Math.max(1, lines.length - 1) }, (_, i) => lines.slice(i, i + 2).join("\n")) : [];
  });
}

/** O tempo de ler uma caixa, em quadros do jogo. */
const reading = (text: string) => 60 + text.length * 3;

interface Actor {
  image: RgbaImage;
  x: number;
  y: number;
  /** A parte do sprite na mistura com o fundo (BLDALPHA), de 0 a 16. */
  alpha: number;
  size?: number;
}

interface Stage {
  /** O ponto do degradê do chão: 0 aceso, 8 apagado. */
  platform: number;
  slide: number;
  actors: Actor[];
  /** null: a caixa ainda não apareceu; "": vazia. */
  text: string | null;
  menu?: EmeraldMenu;
  bgFade?: { level: number; color: Rgb5 };
}

/** ST_OAM_OBJ_BLEND sobre o BG1. */
function drawBlended(target: RgbaImage, image: RgbaImage, x: number, y: number, alpha: number): void {
  const under = cropImage(target, x, y, image.width, image.height);
  const mixed = cloneImage(image);
  for (let i = 0; i < mixed.data.length; i += 4) {
    if (!mixed.data[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const value = Math.min(31, ((mixed.data[i + c]! >> 3) * alpha + (under.data[i + c]! >> 3) * (16 - alpha)) >> 4);
      mixed.data[i + c] = (value << 3) | (value >> 2);
    }
  }
  blit(target, mixed, x, y);
}

async function loadStage(sprites?: SpriteRepository) {
  const kit = await emeraldKit();
  const art = (name: string) => hoennImage("new-game/" + name + ".png");
  const trainer = async (name: string) => cropImage(await kit.battle.image("assets/battle/emerald/trainers/front/" + name + ".png"), 0, 0, 64, 64);
  const [platforms, birch, particles, ball, male, female, lotad] = await Promise.all([
    Promise.all(Array.from({ length: 9 }, (_, step) => art("platform-" + step))),
    art("birch"),
    art("particles"),
    kit.battle.image("assets/battle/emerald/balls/poke-ball.png"),
    trainer("brendan"),
    trainer("may"),
    frontPictures(kit.battle, sprites ?? (await loadDefaultSprites()), { species: LOTAD, gender: "male" }),
  ]);
  return { kit, platforms, birch, particles, ball, players: { male, female }, lotad: lotad! };
}

type Loaded = Awaited<ReturnType<typeof loadStage>>;

async function drawStage(loaded: Loaded, stage: Stage, frame?: number): Promise<RgbaImage> {
  const { kit, platforms } = loaded;
  let target = createImage(240, 160);
  const platform = platforms[stage.platform]!;
  const left = -(((stage.slide % 256) + 256) % 256);
  blit(target, platform, left, 0);
  blit(target, platform, left + 256, 0);
  if (stage.text !== null) {
    if (stage.text) await drawDialogue(target, kit, stage.text);
    else await drawDialogueFrame(target, kit);
  }
  if (stage.menu) await drawMenu(target, kit, stage.menu, frame);
  if (stage.bgFade?.level) target = blendImage(target, stage.bgFade.level, stage.bgFade.color);
  for (const actor of stage.actors) {
    if (actor.alpha <= 0) continue;
    const x = actor.x - actor.image.width / 2;
    const y = actor.y - actor.image.height / 2;
    if (actor.size !== undefined && actor.size !== 256) {
      const inverse = Math.trunc(0x10000 / actor.size);
      drawAffineSprite(target, actor.image, actor.x, actor.y, [inverse, 0, 0, inverse]);
    } else if (actor.alpha >= 16) blit(target, actor.image, x, y);
    else drawBlended(target, actor.image, x, y, actor.alpha);
  }
  return target;
}

export type EmeraldBirchScreen = { frame?: number } & (
  | { step: "speech"; text: string; lotad?: boolean }
  | { step: "gender"; gender: NewGameGender }
  | { step: "name"; gender: NewGameGender }
  | { step: "confirm-name"; gender: NewGameGender; name: string; cursor?: number }
);

/** Uma parada da abertura: a fala do Birch, MENINO/MENINA, "Qual é o seu nome?" e "Então é ...?" com SIM/NÃO. */
export async function composeEmeraldBirchScreen(screen: EmeraldBirchScreen, sprites?: SpriteRepository): Promise<RgbaImage> {
  const loaded = await loadStage(sprites);
  if (screen.step === "speech") {
    const actors: Actor[] = [{ image: loaded.birch, ...BIRCH, alpha: 16 }];
    if (screen.lotad) actors.push({ image: loaded.lotad[0], ...LOTAD_AT, alpha: 16 });
    return drawStage(loaded, { platform: 0, slide: 0, actors, text: screen.text }, screen.frame);
  }
  const base = { platform: 0, slide: PLATFORM_LEFT, actors: [{ image: loaded.players[screen.gender], ...PLAYER, alpha: 16 }] };
  if (screen.step === "gender") return drawStage(loaded, { ...base, text: boxOf("BoyOrGirl"), menu: { ...GENDER_MENU, cursor: screen.gender === "male" ? 0 : 1 } }, screen.frame);
  if (screen.step === "name") return drawStage(loaded, { ...base, text: boxOf("WhatsYourName") }, screen.frame);
  // CB2_NewGameBirchSpeech_ReturnFromNamingScreen volta com o chão um ponto mais apagado
  return drawStage(loaded, { ...base, platform: 1, text: boxOf("SoItsPlayer", screen.name), menu: { ...NAME_MENU, cursor: screen.cursor ?? 0 } }, screen.frame);
}

const boxOf = (name: string, player?: string) => speechBoxes(birchText(name, player)).join("\n");

export interface NewGameClip {
  gif: Buffer;
  png: Buffer;
  durationMs: number;
}

/** O palco andando quadro a quadro, com as tarefas que correm juntas (o degradê do chão e a mistura dos sprites). */
class Play {
  readonly frames: RgbaImage[] = [];
  readonly durations: number[] = [];
  readonly stage: Stage = { platform: 8, slide: 0, actors: [], text: null };
  private clock = 0;

  constructor(
    readonly loaded: Loaded,
    private readonly frame?: number,
  ) {}

  async hold(duration: number): Promise<void> {
    this.frames.push(await drawStage(this.loaded, this.stage, this.frame));
    this.durations.push(duration);
  }

  /** Roda o passo a cada quadro do jogo enquanto ele devolver true. */
  async run(step: (at: number) => boolean): Promise<void> {
    for (let at = 0; step(at); at++) if (this.clock++ % STEP === 0) await this.hold(STEP);
  }

  /** NewGameBirchSpeech_StartFadeInTarget1OutTarget2 (ou o contrário) com o chão acendendo (ou apagando) e o que mais andar junto. */
  async fade(actors: Actor[], show: boolean, delay: number, platformDelay: number, along: (at: number) => boolean = () => false): Promise<void> {
    await this.run((at) => {
      const alpha = Math.min(16, Math.floor(at / (delay + 1)));
      const lit = Math.max(0, Math.min(8, Math.floor((at - 8) / (platformDelay + 1))));
      for (const actor of actors) actor.alpha = show ? alpha : 16 - alpha;
      this.stage.platform = show ? 8 - lit : lit;
      const moving = along(at);
      return alpha < 16 || lit < 8 || moving;
    });
  }

  async say(name: string, player?: string): Promise<void> {
    for (const box of speechBoxes(birchText(name, player))) {
      this.stage.text = box;
      await this.hold(reading(box));
    }
  }

  async clip(scale: number, loop: number): Promise<NewGameClip> {
    const total = this.durations.slice(0, -1).reduce((sum, count) => sum + count, 0);
    return { gif: await encodeGif(this.frames, this.durations, scale, loop), png: await encodePng(this.frames.at(-1)!, scale), durationMs: Math.round((total * 1000) / 60) };
  }
}

/** CreatePokeballSpriteToReleaseMon: a Poké Ball abre, o Lotad cresce até o lugar dele e faz a própria entrada. */
async function releaseLotad(play: Play): Promise<Actor> {
  const { stage, loaded } = play;
  const others = stage.actors;
  const ball: Actor = { image: frameOf(loaded.ball, 0, 16), ...BALL, alpha: 16 };
  stage.actors = [ball, ...others];
  await play.hold(32);
  const lotad: Actor = { image: loaded.lotad[0], x: BALL.x, y: BALL.y, alpha: 16 };
  const flash = new PaletteFade();
  flash.begin(0, 0, 16, WHITE5);
  let fading = false;
  let tint = 16;
  await play.run((at) => {
    const index = Math.min(128, at * 4);
    const arc = index < 128 ? -Math.trunc(sine(index) / 8) : 0;
    lotad.x = Math.trunc(((LOTAD_AT.x - BALL.x) * index) / 128) + BALL.x + arc;
    lotad.y = Math.trunc(((LOTAD_AT.y - BALL.y) * index) / 128) + BALL.y + arc;
    lotad.size = Math.min(256, 0x28 + 0x12 * Math.min(12, at));
    if (!flash.active && !fading) {
      fading = true;
      flash.begin(0, 16, 0, WHITE5);
    } else if (fading && tint) tint--;
    flash.update();
    lotad.image = blendImage(loaded.lotad[0], tint, BALL_COLOR);
    stage.bgFade = { level: flash.bg, color: WHITE5 };
    // PokeBallOpenParticleAnimation: 16 faíscas, uma por quadro, a 32 passos uma da outra
    const sparks: Actor[] = [];
    for (let n = 0; n < 16; n++) {
      const radius = (at - n - 1) * 2;
      if (radius < 0 || radius >= 50) continue;
      const angle = (n * 32) & 0xff;
      sparks.push({ image: frameOf(loaded.particles, [0, 1, 2, 0, 2, 1][(at - n) % 6]!, 8), x: BALL.x + ((sine(angle) * radius) >> 8), y: BALL.y - 5 + ((sine((angle + 64) & 0xff) * radius) >> 8), alpha: 16 });
    }
    stage.actors = [...(at < 10 ? [{ ...ball, image: frameOf(loaded.ball, at < 5 ? 1 : 2, 16) }] : []), ...sparks, ...others, lotad];
    return index < 128 || flash.active || tint > 0 || sparks.length > 0;
  });
  delete stage.bgFade;
  delete lotad.size;
  stage.actors = [...others, lotad];
  const entrance = monEntrance(LOTAD);
  await play.run((at) => {
    const pose = at < entrance.frames ? entrance.pose(at) : STILL;
    lotad.image = loaded.lotad[pose.picture];
    lotad.x = LOTAD_AT.x + pose.x;
    lotad.y = LOTAD_AT.y + pose.y;
    return at < entrance.frames;
  });
  return lotad;
}

export interface NewGameClipOptions {
  /** Moldura das janelas (OPTION, de 1 a 20). */
  frame?: number;
  scale?: number;
  sprites?: SpriteRepository;
}

/** A fala inteira do Birch, da tela apagada até "Você é menino? Ou é menina?" com o Brendan. */
export async function renderEmeraldBirchIntro(options: NewGameClipOptions = {}): Promise<NewGameClip> {
  const loaded = await loadStage(options.sprites);
  const play = new Play(loaded, options.frame);
  const { stage } = play;
  await play.hold(30);
  const birch: Actor = { image: loaded.birch, ...BIRCH, alpha: 0 };
  stage.actors = [birch];
  await play.fade([birch], true, 10, 20);
  await play.hold(80);
  await play.say("Welcome");
  await play.say("Pokemon");
  const lotad = await releaseLotad(play);
  await play.say("MainSpeech");
  await play.say("AndYouAre");
  await play.fade([birch, lotad], false, 2, 1, () => {
    if (stage.slide > PLATFORM_LEFT) stage.slide -= 2;
    return stage.slide > PLATFORM_LEFT;
  });
  await play.hold(64);
  const player: Actor = { image: loaded.players.male, ...PLAYER, alpha: 0 };
  stage.actors = [player];
  await play.fade([player], true, 2, 1);
  stage.text = boxOf("BoyOrGirl");
  await play.hold(reading(stage.text));
  stage.menu = { ...GENDER_MENU, cursor: 0 };
  await play.hold(60);
  return play.clip(options.scale ?? 2, 1);
}

let intro: Promise<NewGameClip> | undefined;

/** A abertura é a mesma para todos: desenhada uma vez. */
export function birchIntro(): Promise<NewGameClip> {
  intro ??= renderEmeraldBirchIntro().catch((error: unknown) => {
    intro = undefined;
    throw error;
  });
  return intro;
}

/** O menu MENINO/MENINA com o cursor indo e voltando: quem estava sai para a direita e o outro entra (repete). */
export async function renderEmeraldGenderClip(options: NewGameClipOptions = {}): Promise<NewGameClip> {
  const loaded = await loadStage(options.sprites);
  const play = new Play(loaded, options.frame);
  const { stage } = play;
  Object.assign(stage, { platform: 0, slide: PLATFORM_LEFT, text: boxOf("BoyOrGirl") });
  for (const [cursor, gender] of (["male", "female"] as const).entries()) {
    const other = gender === "male" ? "female" : "male";
    stage.actors = [{ image: loaded.players[gender], ...PLAYER, alpha: 16 }];
    stage.menu = { ...GENDER_MENU, cursor };
    await play.hold(120);
    stage.menu = { ...GENDER_MENU, cursor: 1 - cursor };
    const [actor] = stage.actors as [Actor];
    await play.run((at) => {
      actor.alpha = 16 - at;
      actor.x += 4;
      return at < 16;
    });
    Object.assign(actor, { image: loaded.players[other], x: 240, alpha: 0 });
    await play.run((at) => {
      actor.alpha = Math.min(16, at);
      actor.x = Math.max(PLAYER.x, 240 - at * 4);
      return at < 16;
    });
  }
  return play.clip(options.scale ?? 3, 0);
}

/** sSpriteAffineAnim_PlayerShrink: o jogador perde 2/256 do tamanho por quadro, por 48 quadros, e desce 0,75 pixel. */
const SHRINK = 48;

/** Da confirmação do nome até o jogador encolher e a tela apagar. */
export async function renderEmeraldBirchFarewell(player: { gender: NewGameGender; name: string }, options: NewGameClipOptions = {}): Promise<NewGameClip> {
  const loaded = await loadStage(options.sprites);
  const play = new Play(loaded, options.frame);
  const { stage } = play;
  const hero: Actor = { image: loaded.players[player.gender], ...PLAYER, alpha: 16 };
  Object.assign(stage, { platform: 0, slide: PLATFORM_LEFT, actors: [hero], text: boxOf("SoItsPlayer", player.name) });
  await play.hold(60);
  await play.fade([hero], false, 2, 1, () => {
    if (stage.slide) stage.slide += 2;
    return stage.slide !== 0;
  });
  const birch: Actor = { image: loaded.birch, ...BIRCH, alpha: 0 };
  const lotad: Actor = { image: loaded.lotad[0], ...LOTAD_AT, alpha: 0 };
  const boxes = speechBoxes(birchText("YourePlayer", player.name));
  stage.text = boxes[0]!;
  stage.actors = [birch, lotad];
  await play.fade([birch, lotad], true, 2, 1);
  await play.say("YourePlayer", player.name);
  await play.fade([birch, lotad], false, 2, 1);
  await play.hold(64);
  Object.assign(hero, { x: FAREWELL_X, alpha: 0 });
  stage.actors = [hero];
  stage.text = speechBoxes(birchText("AreYouReady"))[0]!;
  await play.fade([hero], true, 2, 1);
  await play.say("AreYouReady");

  const dark = new PaletteFade();
  dark.begin(0, 0, 16, BLACK5);
  const base = await drawStage(loaded, { ...stage, actors: [] }, options.frame);
  const shrink = (at: number, background: RgbaImage, white = 0) => {
    const target = cloneImage(background);
    const frames = Math.min(SHRINK, at);
    const inverse = Math.trunc(0x10000 / (256 - 2 * frames));
    drawAffineSprite(target, blendImage(hero.image, white, WHITE5), FAREWELL_X, PLAYER.y + Math.floor(frames * 0.75), [inverse, 0, 0, inverse]);
    return target;
  };
  for (let at = 0; at < SHRINK || dark.active; at++) {
    if (at % STEP === 0) {
      play.frames.push(shrink(at, blendImage(base, dark.bg, BLACK5)));
      play.durations.push(STEP);
    }
    dark.update();
  }
  const black = createImage(240, 160);
  fillRect(black, 0, 0, 240, 160, [0, 0, 0]);
  const white = new PaletteFade();
  white.begin(0, 0, 16, WHITE5);
  for (let at = 0; white.active; at++) {
    if (at % STEP === 0) {
      play.frames.push(shrink(SHRINK, black, white.obj));
      play.durations.push(STEP);
    }
    white.update();
  }
  play.frames.push(black);
  play.durations.push(30);
  return play.clip(options.scale ?? 2, 1);
}
