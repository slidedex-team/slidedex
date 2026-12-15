import type { Container } from "../../core/container.js";
import { WildBattle } from "../../domain/battle/engine.js";
import type { BattleEvent } from "../../domain/battle/types.js";
import { renderSequenceOffThread } from "../battle-anim/pool.js";
import type { AnimationStep } from "../battle-anim/index.js";
import { messageBoxes } from "../battle-render/dialogue.js";
import { loadDefaultBattleAssets, renderBattleScene, type BattleScene } from "../battle-render/scene.js";
import { battleSceneFromView } from "../battle-render/view.js";
import { gifEnding, playbackStartDelay, turnAnimationSteps } from "../battle/turnAnimation.js";
import type { TextContext } from "../battle/battleText.js";
import { loadWorld } from "../campaign/world.js";
import { closingFrames, intoGrassFrames, openingFrames, renderTvAnimation, renderTvScreen, type TvScreen } from "../teachy-tv-render/index.js";
import { TEACHY_TV_HELLO, type TeachyTvProgram } from "./teachyTv.js";
import { TEACHY_TV_DEMOS, teachyTvDemo, type DemoAnchor, type DemoRun, type TeachyTvDemoId } from "./teachyTvDemo.js";

/**
 * Um programa da Teachy TV como uma sequência de telas (cada clique em "Continuar" é um A): a abertura com o chiado e o
 * logo, as falas do Poké Dude na TV, ele entrando na grama, a batalha de exemplo com a narração e o "THE END".
 */
export interface TvFrame {
  /** Imagem parada (o fim do GIF, quando houver). */
  png: Buffer;
  gif?: Buffer;
  /** Quando o GIF termina de tocar (ms), para trocar pela imagem parada. */
  swapAfterMs?: number;
}

type Beat =
  | { kind: "tv"; screen: TvScreen }
  | { kind: "tv-animation"; frames: { screen: TvScreen; duration: number }[] }
  | { kind: "battle"; steps: AnimationStep[]; still: BattleScene };

/** sDude: onde o Poké Dude para depois de entrar (TTVcmd_NpcMoveAndSetupTextPrinter). */
const DUDE = { x: 120, y: 56 } as const;
/** Quanto o BG3 andou quando ele entra na grama (DudeMoveUp e DudeMoveRight). */
const IN_GRASS = { x: 48, y: -48 } as const;
const AT_HOME = { x: 0, y: 0 } as const;

const FADE_HOLD = 180;

async function fonts() {
  return (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
}

function tvText(text: string, scroll: { x: number; y: number }): TvScreen {
  return { mode: "show", scroll, dude: { ...DUDE, facing: "down" }, text };
}

const beatCache = new Map<string, Promise<Beat[]>>();

/** As telas do programa (as mesmas para todo mundo). */
export function programBeats(container: Container, program: TeachyTvProgram): Promise<Beat[]> {
  let beats = beatCache.get(program.id);
  if (!beats) {
    beats = buildBeats(container, program);
    beats.catch(() => beatCache.delete(program.id));
    beatCache.set(program.id, beats);
  }
  return beats;
}

export async function programLength(container: Container, program: TeachyTvProgram): Promise<number> {
  return (await programBeats(container, program)).length;
}

async function buildBeats(container: Container, program: TeachyTvProgram): Promise<Beat[]> {
  const font = await fonts();
  const boxes = (messages: readonly string[]) => messageBoxes(font, [...messages]);
  const beats: Beat[] = [];
  const [first, ...hello] = boxes([...TEACHY_TV_HELLO, ...program.intro]);
  const opening = openingFrames();
  const last = opening.pop()!;
  beats.push({ kind: "tv-animation", frames: [...opening, { ...last, screen: tvText(first!, AT_HOME) }] });
  for (const box of hello) beats.push({ kind: "tv", screen: tvText(box, AT_HOME) });
  let scroll: { x: number; y: number } = AT_HOME;
  if (program.demo && program.id in TEACHY_TV_DEMOS) {
    beats.push({ kind: "tv-animation", frames: intoGrassFrames() });
    beats.push(...battleBeats(container, program.id as TeachyTvDemoId, program.demo.narration.map((paragraphs) => messageBoxes(font, paragraphs))));
    scroll = IN_GRASS;
  } else {
    for (const box of boxes(program.middle ?? [])) beats.push({ kind: "tv", screen: tvText(box, scroll) });
  }
  for (const box of boxes(program.outro)) beats.push({ kind: "tv", screen: tvText(box, scroll) });
  beats.push({ kind: "tv-animation", frames: closingFrames(scroll) });
  return beats;
}

/** Onde cada voz do roteiro entra: o turno (-1 é a abertura) e quantos eventos dele já aconteceram. */
function anchorPosition(run: DemoRun, anchor: DemoAnchor): { chunk: number; index: number } {
  const lastTurn = run.turns.length - 1;
  switch (anchor.at) {
    case "turn":
      return { chunk: anchor.turn, index: 0 };
    case "foe-move":
      return { chunk: anchor.turn, index: run.turns[anchor.turn]!.events.findIndex((event) => event.type === "move-used" && event.side === "foe") };
    case "foe-asleep":
      return { chunk: anchor.turn, index: run.turns[anchor.turn]!.events.findIndex((event) => event.type === "status-tick" && event.side === "foe" && event.status === "sleep") };
    case "exp":
      return { chunk: lastTurn, index: run.turns[lastTurn]!.events.findIndex((event) => event.type === "exp-gained") };
    case "end":
      return { chunk: lastTurn, index: run.turns[lastTurn]!.events.length };
  }
}

function battleBeats(container: Container, id: TeachyTvDemoId, narration: string[][]): Beat[] {
  const data = container.gameData;
  const script = TEACHY_TV_DEMOS[id];
  const run = teachyTvDemo(data, id);
  const viewOf = (chunk: number, when: "before" | "after" = "before") => WildBattle.restore(data, chunk < 0 ? run.start.after : run.turns[chunk]![when]).view();
  // como no card de batalha: o nome do Pokémon em campo no começo do turno
  const contextOf = (chunk: number): TextContext => {
    const view = viewOf(chunk);
    return { playerName: view.player.name, foeName: view.foe.name + " selvagem", partyNames: view.party.map((member) => member.name), itemUser: "O Poké Dude" };
  };
  const sceneOf = (chunk: number, when: "before" | "after" = "before"): BattleScene =>
    battleSceneFromView(viewOf(chunk, when), { versionGroup: "firered-leafgreen", environment: "grass", data, wild: true, textbox: { mode: "empty" } });
  const eventsOf = (chunk: number): BattleEvent[] => (chunk < 0 ? run.start.events : run.turns[chunk]!.events);
  let position = { chunk: -1, index: 0 };
  let scene = sceneOf(-1);
  // anda pelos eventos até o ponto pedido: cada turno começa da cena do motor; no meio do turno, de onde a animação parou
  const advance = (target: { chunk: number; index: number }): AnimationStep[] => {
    const steps: AnimationStep[] = [];
    while (position.chunk < target.chunk || (position.chunk === target.chunk && position.index < target.index)) {
      const events = eventsOf(position.chunk);
      const end = position.chunk < target.chunk ? events.length : target.index;
      const slice = events.slice(position.index, end);
      if (slice.length) {
        const intro = position.chunk === -1 && position.index === 0 ? { intro: { back: "pokedude" } } : {};
        const turn = turnAnimationSteps({ container, before: scene, events: slice, context: contextOf(position.chunk), roster: sceneOf(position.chunk, "after"), ...intro });
        const hold = turn.pop();
        steps.push(...turn);
        if (hold?.kind === "still") scene = hold.scene as BattleScene;
      }
      if (position.chunk < target.chunk) {
        position = { chunk: position.chunk + 1, index: 0 };
        scene = sceneOf(position.chunk);
      } else position = { ...position, index: end };
    }
    return steps;
  };
  const beats: Beat[] = [];
  script.anchors.forEach((anchor, index) => {
    const steps = advance(anchorPosition(run, anchor));
    const highlightPlayer = script.highlight?.includes(index) ?? false;
    (narration[index] ?? []).forEach((box, boxIndex) => {
      const still: BattleScene = { ...scene, voiceover: { text: box, ...(highlightPlayer ? { highlightPlayer } : {}) } };
      beats.push({ kind: "battle", steps: boxIndex === 0 ? steps : [], still });
    });
  });
  const lastTurn = run.turns.length - 1;
  const rest = advance({ chunk: lastTurn, index: run.turns[lastTurn]!.events.length });
  if (rest.length) beats.push({ kind: "battle", steps: rest, still: scene });
  return beats;
}

const FRAME_MS = 1000 / 60;

async function renderBeat(beat: Beat): Promise<TvFrame> {
  switch (beat.kind) {
    case "tv":
      return { png: await renderTvScreen(loadWorld(), beat.screen) };
    case "tv-animation": {
      const world = loadWorld();
      const gif = await renderTvAnimation(world, beat.frames);
      const png = await renderTvScreen(world, beat.frames.at(-1)!.screen);
      const playing = beat.frames.slice(0, -1).reduce((sum, frame) => sum + frame.duration, 0) * FRAME_MS;
      return { png, gif, swapAfterMs: Math.round(playing) + playbackStartDelay(gif.length) };
    }
    case "battle": {
      if (!beat.steps.length) return { png: await renderBattleScene(beat.still) };
      const gif = await renderSequenceOffThread([...beat.steps, { kind: "still", scene: beat.still, frames: FADE_HOLD }], { scale: 3, loop: 1 });
      const ending = await gifEnding(gif);
      return { png: ending.png, gif, swapAfterMs: ending.durationMs + playbackStartDelay(gif.length) };
    }
  }
}

const renders = new Map<string, Promise<TvFrame>>();
const MAX_RENDERS = 24;

/** A tela número index do programa (null depois da última). */
export async function programFrame(container: Container, program: TeachyTvProgram, index: number): Promise<TvFrame | null> {
  const beats = await programBeats(container, program);
  const beat = beats[index];
  if (!beat) return null;
  const key = program.id + ":" + index;
  let frame = renders.get(key);
  if (frame) {
    renders.delete(key);
  } else {
    frame = renderBeat(beat);
    frame.catch(() => renders.delete(key));
  }
  renders.set(key, frame);
  if (renders.size > MAX_RENDERS) renders.delete(renders.keys().next().value!);
  return frame;
}
