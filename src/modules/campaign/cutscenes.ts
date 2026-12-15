import type { Container } from "../../core/container.js";
import type { BattleEvent } from "../../domain/battle/types.js";
import { renderSequenceOffThread } from "../battle-anim/pool.js";
import type { AnimationStep } from "../battle-anim/index.js";
import type { BattleScene } from "../battle-render/scene.js";
import { gifEnding, playbackStartDelay, turnAnimationSteps } from "../battle/turnAnimation.js";
import type { TextContext } from "../battle/battleText.js";

/** Cenas de batalha dos scripts que o jogador só assiste (o jogo controla tudo). */
export type CutsceneId = "old-man-catch";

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

const cache = new Map<CutsceneId, Promise<CutsceneFrame>>();

/** O GIF da cena (o mesmo para todo mundo, feito uma vez). */
export function cutsceneFrame(container: Container, id: CutsceneId): Promise<CutsceneFrame> {
  let frame = cache.get(id);
  if (!frame) {
    frame = (async () => {
      const gif = await renderSequenceOffThread(oldManCatchSteps(container), { scale: 3, loop: 1 });
      const ending = await gifEnding(gif);
      return { gif, png: ending.png, swapAfterMs: ending.durationMs + playbackStartDelay(gif.length) };
    })();
    frame.catch(() => cache.delete(id));
    cache.set(id, frame);
  }
  return frame;
}
