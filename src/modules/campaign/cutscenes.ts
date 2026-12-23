import { readFile } from "node:fs/promises";
import { belialData } from "../../domain/belial.js";
import { paths } from "../../shared/paths.js";
import type { Container } from "../../core/container.js";
import { WildBattle } from "../../domain/battle/index.js";
import type { BattleEvent, BattleView } from "../../domain/battle/types.js";
import { genderFromPersonality } from "../../domain/personality.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { battleSceneFromView } from "../battle-render/view.js";
import { renderSequenceOffThread } from "../battle-anim/pool.js";
import type { AnimationStep } from "../battle-anim/index.js";
import type { BattleScene } from "../battle-render/scene.js";
import { gifEnding, playbackStartDelay, turnAnimationSteps } from "../battle/turnAnimation.js";
import type { TextContext } from "../battle/battleText.js";

/** Cenas de batalha dos scripts que o jogador só assiste (o jogo controla tudo). */
export type CutsceneId = "old-man-catch" | "wally-catch" | "belial";

export interface CutsceneFrame {
  gif: Buffer;
  /** O fim do GIF, para trocar quando ele acabar. */
  png: Buffer;
  swapAfterMs: number;
}

const SPECIES_WEEDLE = 13;
const HOLD = 180;
// o cursor do menu de ação parado em LUTAR e depois em MOCHILA (a entrada simulada do velhinho)
const CURSOR_FRAMES = 48;

/**
 * StartOldManTutorialBattle (battle_setup.c): BATTLE_TYPE_OLD_MAN_TUTORIAL contra um Weedle macho Nv. 5. O velhinho
 * aparece de costas no lugar do jogador (TRAINER_BACK_PIC_OLD_MAN), o cursor vai para MOCHILA, ele usa a Poké Ball e
 * ela sempre balança 3 vezes e pega (BALL_3_SHAKES_SUCCESS, "Peguei! Weedle foi capturado!").
 */
function oldManCatchSteps(container: Container): AnimationStep[] {
  const name = container.gameData.species(SPECIES_WEEDLE)?.displayName ?? "Weedle";
  const weedle = { species: SPECIES_WEEDLE, name, level: 5, gender: "male" as const, hp: 19, maxHp: 19, status: null, shiny: false };
  const context: TextContext = { playerName: "Velhinho", foeName: name + " selvagem", partyNames: [], itemUser: "O velhinho" };
  const start: BattleScene = { versionGroup: "firered-leafgreen", environment: "grass", player: null, foe: weedle, wild: true, textbox: { mode: "empty" } };
  const appeared = { type: "battle-start", foe: { name } } as unknown as BattleEvent;
  const intro = turnAnimationSteps({ container, before: start, events: [appeared], context, intro: { back: "old-man" } });
  const hold = intro.pop();
  const field = (hold?.kind === "still" ? hold.scene : start) as BattleScene;
  const menu = (cursor: number): AnimationStep => ({ kind: "still", scene: { ...field, textbox: { mode: "action", cursor, name: "Velhinho" } }, frames: CURSOR_FRAMES });
  const catchEvents: BattleEvent[] = [
    { type: "item-used", item: "poke-ball", partyIndex: null, side: "player" },
    { type: "ball-thrown", ball: "poke-ball", shakes: 3, caught: true },
  ];
  const thrown = turnAnimationSteps({ container, before: { ...field, textbox: { mode: "empty" } }, events: catchEvents, context });
  const last = thrown.pop();
  return [...intro, menu(0), menu(1), ...thrown, ...(last?.kind === "still" ? [{ ...last, frames: HOLD }] : [])];
}

const SPECIES_ZIGZAGOON = 263;
const SPECIES_RALTS = 280;
/** SpriteCB_TrainerSlideIn: de 96 pixels à esquerda, 2 por quadro. */
const SLIDE_IN_X = -96;
const SLIDE_IN_STEP = 4;
/** wallyMoveFrames: o menu de golpes parado antes de escolher. */
const MOVE_MENU_FRAMES = 80;

/**
 * LoadWallyZigzagoon e StartWallyTutorialBattle: o Zigzagoon Nv. 7 emprestado, só com Tackle, contra um Ralts macho Nv. 5,
 * que só sabe Growl. Os dois turnos saem do motor, sem crítico (Cmd_critcalc); a cena usa a primeira semente em que os
 * dois Tackles acertam e o Ralts continua de pé.
 */
function wallyTurns(container: Container) {
  const data = container.gameData;
  for (let seed = 1; seed < 200; seed++) {
    const rng = seededRng(seed);
    const make = (species: number, level: number, move: string) => ({
      ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 0, shiny: false, heldItem: null }, rng),
      moves: [{ move, pp: data.move(move)!.pp, ppUps: 0 }],
    });
    const zigzagoon = make(SPECIES_ZIGZAGOON, 7, "tackle");
    const ralts = make(SPECIES_RALTS, 5, "growl");
    if (genderFromPersonality(data.species(SPECIES_RALTS)!.genderRate, ralts.personality) !== "male") continue;
    const { battle, result } = WildBattle.start(data, { party: [zigzagoon], wild: ralts, bag: {}, versionGroup: "emerald", environment: "grass", alreadyCaught: () => false, playerOtId: 0, firstBattle: true, seed });
    const turns = [battle.submit({ type: "move", moveIndex: 0 }), battle.submit({ type: "move", moveIndex: 0 })];
    const hits = turns.filter((turn) => turn.events.some((event) => event.type === "damage" && event.side === "foe"));
    if (hits.length === 2 && !turns[1]!.outcome) return { start: result, turns };
  }
  throw new Error("Nenhuma semente serve para a demonstração do Wally");
}

/**
 * StartWallyTutorialBattle (battle_setup.c) e battle_controller_wally.c: o Wally escolhe Tackle duas vezes, chama o
 * Zigzagoon de volta (BattleScript_ActionWallyThrow), entra em cena, vai em MOCHILA e joga a Poké Ball do lugar dele
 * (B_ANIM_BALL_THROW_WITH_TRAINER), que sempre balança 3 vezes e pega.
 */
export function wallyCatchSteps(container: Container): AnimationStep[] {
  const { start, turns } = wallyTurns(container);
  const nameOf = (species: number) => container.gameData.species(species)!.displayName;
  const zigzagoon = nameOf(SPECIES_ZIGZAGOON);
  const context: TextContext = { playerName: zigzagoon, foeName: nameOf(SPECIES_RALTS) + " selvagem", partyNames: [zigzagoon], itemUser: "O Wally" };
  const sceneOf = (view: BattleView, textbox: BattleScene["textbox"] = { mode: "empty" }) => battleSceneFromView(view, { versionGroup: "emerald", environment: "grass", data: container.gameData, textbox });
  const still = (scene: BattleScene, frames: number): AnimationStep => ({ kind: "still", scene, frames });
  // cada trecho sem a cena parada do fim, que aqui é o menu seguinte
  const play = (input: Omit<Parameters<typeof turnAnimationSteps>[0], "container" | "context">) => {
    const steps = turnAnimationSteps({ container, context, ...input });
    return steps.at(-1)?.kind === "still" ? steps.slice(0, -1) : steps;
  };
  const steps = play({ before: sceneOf(start.view), roster: sceneOf(start.view), events: start.events, intro: { back: "wally" } });
  let view = start.view;
  for (const turn of turns) {
    const moves = battleSceneFromView(view, { versionGroup: "emerald", environment: "grass", data: container.gameData, textbox: { mode: "moves", cursor: 0 } });
    steps.push(still(sceneOf(view, { mode: "action", cursor: 0, name: "Wally" }), CURSOR_FRAMES), still(moves, MOVE_MENU_FRAMES));
    steps.push(...play({ before: sceneOf(view), events: turn.events }));
    view = turn.view;
  }
  steps.push(still(sceneOf(view, { mode: "action", cursor: 0, name: "Wally" }), CURSOR_FRAMES));
  steps.push(...play({ before: sceneOf(view), events: [{ type: "withdraw", side: "player", partyIndex: 0, name: zigzagoon }] }));
  const alone: BattleScene = { ...sceneOf(view), player: null, playerTrainer: "wally", healthboxes: { player: false } };
  const callback = { mode: "message", text: zigzagoon + ", volte!" } as const;
  for (let x = SLIDE_IN_X; x < 0; x += SLIDE_IN_STEP) steps.push(still({ ...alone, playerTrainerX: x, textbox: callback }, 2));
  steps.push(still({ ...alone, textbox: { mode: "message", text: "É agora que eu jogo uma bola, não é? Eu… vou fazer o meu melhor!" } }, HOLD));
  steps.push(still({ ...alone, textbox: { mode: "action", cursor: 0, name: "Wally" } }, CURSOR_FRAMES), still({ ...alone, textbox: { mode: "action", cursor: 1, name: "Wally" } }, CURSOR_FRAMES));
  const thrown = turnAnimationSteps({ container, before: alone, events: [{ type: "item-used", item: "poke-ball", partyIndex: null, side: "player" }, { type: "ball-thrown", ball: "poke-ball", shakes: 3, caught: true }], context });
  const last = thrown.pop();
  return [...steps, ...thrown, ...(last?.kind === "still" ? [{ ...last, frames: HOLD }] : [])];
}

const SCENES: Record<Exclude<CutsceneId, "belial">, (container: Container) => AnimationStep[]> = { "old-man-catch": oldManCatchSteps, "wally-catch": wallyCatchSteps };

const cache = new Map<CutsceneId, Promise<CutsceneFrame>>();

/** O GIF da cena (o mesmo para todo mundo, feito uma vez). */
export function cutsceneFrame(container: Container, id: CutsceneId): Promise<CutsceneFrame> {
  let frame = cache.get(id);
  if (!frame) {
    frame = (async () => {
      if (id === "belial") {
        const { scene } = belialData();
        const [gif, png] = await Promise.all([readFile(paths.resolve(scene.gif)), readFile(paths.resolve(scene.png))]);
        return { gif, png, swapAfterMs: scene.ms + playbackStartDelay(gif.length) };
      }
      const gif = await renderSequenceOffThread(SCENES[id](container), { scale: 3, loop: 1 });
      const ending = await gifEnding(gif);
      return { gif, png: ending.png, swapAfterMs: ending.durationMs + playbackStartDelay(gif.length) };
    })();
    frame.catch(() => cache.delete(id));
    cache.set(id, frame);
  }
  return frame;
}
