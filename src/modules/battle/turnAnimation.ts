import type { Container } from "../../core/container.js";
import type { BattleStat, BattlerId, FieldEvent } from "../../domain/battle/types.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import type { AnimationStep, StatName, StatusAnimation } from "../battle-anim/index.js";
import { renderSequenceOffThread } from "../battle-anim/pool.js";
import type { BattleScene, DoubleBattleScene, SceneMon } from "../battle-render/index.js";
import { battleLines, type TextContext } from "./battleText.js";

type AnyScene = BattleScene | DoubleBattleScene;

/** Passos animados por turno no máximo (cada um leva de 0,3 a 1,8 s para rodar). */
const MAX_ANIMATED = 6;
/**
 * Quadros do jogo com uma mensagem na caixa de texto (golpe crítico, efetividade, desmaio): B_WAIT_TIME_LONG, a
 * espera do waitmessage depois desses textos nos scripts de batalha.
 */
const MESSAGE_FRAMES = 64;
/**
 * A cena final fica parada no fim do GIF por esse tempo (quadros do jogo). Se algum cliente do Discord repetir o GIF
 * mesmo com loop = 1, a repetição só começaria depois disso, e até lá a mensagem já trocou para a imagem parada.
 */
const FINAL_HOLD_FRAMES = 180;
/** Tempo da parada final em ms, para descontar da duração do GIF. */
export const TURN_GIF_HOLD_MS = Math.round((FINAL_HOLD_FRAMES * 1000) / 60);

const STAT_ANIM: Record<BattleStat, StatName> = {
  attack: "attack",
  defense: "defense",
  speed: "speed",
  spAttack: "sp-attack",
  spDefense: "sp-defense",
  accuracy: "accuracy",
  evasion: "evasion",
};

const STATUS_ANIM: Record<MajorStatus | "confusion", StatusAnimation> = {
  sleep: "sleep",
  poison: "poison",
  toxic: "poison",
  paralysis: "paralysis",
  burn: "burn",
  freeze: "freeze",
  confusion: "confusion",
};

/** Eventos que trocam quem está em campo ou encerram a cena: a animação do turno para antes deles. */
const STOP = new Set<FieldEvent["type"]>(["send-out", "withdraw", "ball-thrown", "run", "forfeit", "battle-start"]);

function isDouble(scene: AnyScene): scene is DoubleBattleScene {
  return "mons" in scene;
}

function monAt(scene: AnyScene, side: BattlerId): SceneMon | null | undefined {
  if (isDouble(scene)) return scene.mons[side];
  return side === "player" ? scene.player : side === "foe" ? scene.foe : undefined;
}

function withMon(scene: AnyScene, side: BattlerId, mon: SceneMon | null): AnyScene {
  if (isDouble(scene)) return { ...scene, mons: { ...scene.mons, [side]: mon } };
  if (side === "player") return { ...scene, player: mon && { ...scene.player, ...mon } };
  if (side === "foe") return { ...scene, foe: mon };
  return scene;
}

function opposite(side: BattlerId): BattlerId {
  return side === "player" || side === "player2" ? "foe" : "player";
}

function plain(line: string | undefined): string | undefined {
  return line?.replace(/\*\*/g, "").replace(/<@!?\d+>/g, "").trim() || undefined;
}

export interface TurnAnimationInput {
  container: Container;
  /** Cena no começo do turno (os mesmos Pokémon e HP de antes das ações). */
  before: AnyScene;
  /** Cena parada do fim do turno (a mesma da imagem estática). */
  after: AnyScene;
  events: FieldEvent[];
  context: TextContext;
}

/** Golpes, mudanças de atributo e status do turno, em ordem, como passos de animação. */
export function turnAnimationSteps({ container, before, after, events, context }: TurnAnimationInput): AnimationStep[] {
  const steps: AnimationStep[] = [];
  let scene: AnyScene = { ...before, textbox: { mode: "empty" } };
  let animated = 0;
  const text = (event: FieldEvent) => plain(battleLines(container, [event], structuredClone(context)).filter((line) => !line.startsWith("-# ")).at(-1));
  // a última mensagem continua na caixa de texto durante as animações seguintes, como no jogo
  const say = (event: FieldEvent): AnyScene => {
    const message = text(event);
    if (message) scene = { ...scene, textbox: { mode: "message", text: message } };
    return scene;
  };
  const message = (line: string) => {
    scene = { ...scene, textbox: { mode: "message", text: line } };
    steps.push({ kind: "still", scene, frames: MESSAGE_FRAMES });
  };
  for (let i = 0; i < events.length && animated < MAX_ANIMATED; i++) {
    const event = events[i]!;
    if (STOP.has(event.type)) break;
    switch (event.type) {
      case "move-used": {
        const attacker = event.side;
        if (!monAt(scene, attacker)) break;
        const rest = events.slice(i + 1);
        const nextMove = rest.findIndex((entry) => entry.type === "move-used");
        const own = nextMove < 0 ? rest : rest.slice(0, nextMove);
        // Errou ou falhou: o jogo não toca a animação (só a mensagem).
        if (own.some((entry) => (entry.type === "move-missed" || entry.type === "move-failed" || entry.type === "no-pp") && entry.side === attacker)) {
          const used = text(event);
          if (used) message(used);
          break;
        }
        const hit = own.find((entry): entry is Extract<FieldEvent, { side: BattlerId }> => "side" in entry && entry.side !== attacker && (entry.type === "damage" || entry.type === "status" || entry.type === "stat-change" || entry.type === "effectiveness"));
        const target = hit?.side && monAt(scene, hit.side) ? hit.side : opposite(attacker);
        const damage = own.find((entry): entry is Extract<FieldEvent, { type: "damage" }> => entry.type === "damage" && entry.side === target);
        steps.push({ kind: "move", scene: say(event), move: event.move, attacker, target: monAt(scene, target) ? target : attacker, damage: damage?.amount ?? 0, turn: 1 });
        animated++;
        // Transform: dali em diante o atacante aparece com a pic do alvo (HandleSpeciesGfxDataChange).
        const user = monAt(scene, attacker);
        const copied = monAt(scene, target);
        if (event.move === "transform" && user && copied && target !== attacker) {
          scene = withMon(scene, attacker, { ...user, species: copied.species, form: copied.form });
        }
        break;
      }
      case "damage":
      case "heal": {
        const mon = monAt(scene, event.side);
        if (!mon) break;
        // hitanimation (o alvo pisca) só no dano de golpe; depois healthbarupdate leva a barra até o HP novo
        const blink = event.type === "damage" && (event.cause === "move" || event.cause === "confusion") && event.amount > 0;
        if (mon.hp !== event.hp) steps.push({ kind: "hp", scene, side: event.side, from: mon.hp, to: event.hp, blink });
        scene = withMon(scene, event.side, { ...mon, hp: event.hp });
        if (event.type === "damage" && event.critical) message("Um golpe crítico!");
        break;
      }
      case "move-missed":
      case "move-failed": {
        const line = text(event);
        if (line) message(line);
        break;
      }
      case "effectiveness": {
        const line = text(event);
        if (line && monAt(scene, event.side)) message(line);
        break;
      }
      case "stat-change": {
        if (event.capped || !monAt(scene, event.side)) break;
        const same = [event];
        while (events[i + 1]?.type === "stat-change") {
          const next = events[i + 1] as Extract<FieldEvent, { type: "stat-change" }>;
          if (next.side !== event.side || next.capped || Math.sign(next.stages) !== Math.sign(event.stages)) break;
          same.push(next);
          i++;
        }
        const stages = (event.stages > 0 ? 1 : -1) * (Math.abs(event.stages) >= 2 ? 2 : 1);
        const stat = same.length > 1 ? "multiple" : STAT_ANIM[event.stat];
        steps.push({ kind: "general", scene: say(same.at(-1)!), animation: { kind: "stat", stat, stages: stages as 1 | 2 | -1 | -2 }, attacker: event.side });
        animated++;
        break;
      }
      case "status": {
        const mon = monAt(scene, event.side);
        if (!mon) break;
        scene = withMon(scene, event.side, { ...mon, status: event.status });
        steps.push({ kind: "general", scene: say(event), animation: { kind: "status", status: STATUS_ANIM[event.status] }, attacker: event.side });
        animated++;
        break;
      }
      case "status-cured": {
        const mon = monAt(scene, event.side);
        if (mon) scene = withMon(scene, event.side, { ...mon, status: null });
        break;
      }
      case "status-tick": {
        if (!monAt(scene, event.side)) break;
        steps.push({ kind: "general", scene: say(event), animation: { kind: "status", status: STATUS_ANIM[event.status] }, attacker: event.side });
        animated++;
        break;
      }
      case "faint": {
        if (!monAt(scene, event.side)) break;
        steps.push({ kind: "faint", scene, side: event.side });
        scene = withMon(scene, event.side, null);
        const line = text(event);
        if (line) message(line);
        break;
      }
    }
  }
  if (!animated) return [];
  return [...steps, { kind: "still", scene: after, frames: FINAL_HOLD_FRAMES }];
}

/** GIF do turno (toca uma vez e para na cena final) ou undefined quando não houve nada para animar. */
export async function renderTurnAnimation(input: TurnAnimationInput): Promise<Buffer | undefined> {
  const steps = turnAnimationSteps(input);
  if (!steps.length) return undefined;
  return renderSequenceOffThread(steps, { scale: 3, loop: 1 });
}
