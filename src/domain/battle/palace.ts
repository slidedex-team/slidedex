import { aiChooseMove } from "./ai/index.js";
import { AiWorld, BATTLER_AT, BATTLER_INDEX } from "./ai/view.js";
import { battleMoves } from "./battlemon.js";
import type { BattleCore } from "./core.js";
import { requireMove } from "./data.js";
import { isMoveUsable } from "./effects/multiturn.js";
import { multiTurnOf, selectionBlock, uproarKeepsAwake } from "./effects/multiturn-state.js";
import { choiceLockedMove } from "./held-items.js";
import { sideOf, type NpcState, type QueuedAction } from "./state.js";
import type { BattlerId } from "./types.js";
import type { MoveData } from "../gamedata.js";

/**
 * Battle Palace (BATTLE_TYPE_PALACE): os dois lados lutam sozinhos. A natureza sorteia o grupo do golpe (ataque, defesa ou
 * apoio), a IA escolhe dentro do grupo e, sem golpe do grupo, metade das vezes o Pokémon não consegue agir.
 */

type MoveGroup = "attack" | "defense" | "support";
const GROUPS: readonly MoveGroup[] = ["attack", "defense", "support"];

/** gBattlePalaceNatureToMoveGroupLikelihood, na ordem das naturezas: ataque e defesa com 50% do HP ou mais, e abaixo disso (o resto é apoio). */
const LIKELIHOOD: readonly (readonly [attack: number, defense: number, lowAttack: number, lowDefense: number])[] = [
  [61, 7, 61, 7], // Hardy
  [20, 25, 84, 8], // Lonely
  [70, 15, 32, 60], // Brave
  [38, 31, 70, 15], // Adamant
  [20, 70, 70, 22], // Naughty
  [30, 20, 32, 58], // Bold
  [56, 22, 56, 22], // Docile
  [25, 15, 75, 15], // Relaxed
  [69, 6, 28, 55], // Impish
  [35, 10, 29, 6], // Lax
  [62, 10, 30, 20], // Timid
  [58, 37, 88, 6], // Hasty
  [34, 11, 29, 11], // Serious
  [35, 5, 35, 60], // Jolly
  [56, 22, 56, 22], // Naive
  [35, 45, 34, 60], // Modest
  [44, 50, 34, 6], // Mild
  [56, 22, 56, 22], // Quiet
  [30, 58, 30, 58], // Bashful
  [30, 13, 27, 6], // Rash
  [40, 50, 25, 62], // Calm
  [18, 70, 90, 5], // Gentle
  [88, 6, 22, 20], // Sassy
  [42, 50, 42, 5], // Careful
  [56, 22, 56, 22], // Quirky
];

/** gBattlePalaceNatureToMoveTarget: na dupla, o oponente com mais HP, o com menos ou qualquer um. */
const TARGETS = "stronger stronger weaker stronger weaker weaker random stronger stronger stronger weaker weaker weaker stronger random weaker stronger weaker weaker stronger stronger stronger weaker weaker stronger".split(" ") as readonly ("stronger" | "weaker" | "random")[];

/** sBattlePalaceNatureToFlavorTextId: o que aparece quando o HP cai para a metade. */
const FLAVORS = "eager glint position glint glint position eager glint position growl growl glint eager position eager position growl eager eager growl position glint growl growl eager".split(" ");

export const natureIndex = (personality: number): number => (personality >>> 0) % 25;

const natureOf = (core: BattleCore, battler: BattlerId): number => natureIndex(core.instance(battler).personality);

/** GetBattlePalaceMoveGroup. */
export function palaceMoveGroup(move: Pick<MoveData, "target" | "power">): MoveGroup {
  if (move.target === "USER") return "defense";
  if (move.target === "DEPENDS" || move.target === "OPPONENTS_FIELD") return "support";
  return move.power === 0 ? "support" : "attack";
}

/** O grupo sorteado pela natureza (percent = Random() % 100). */
export function palaceGroup(nature: number, low: boolean, percent: number): MoveGroup {
  const [attack, defense, lowAttack, lowDefense] = LIKELIHOOD[nature]!;
  const [first, second] = low ? [lowAttack, lowDefense] : [attack, defense];
  return percent < first ? "attack" : percent < first + second ? "defense" : "support";
}

/** GetBattlePalaceTarget: o alvo de um golpe de alvo único. */
function palaceTarget(core: BattleCore, battler: BattlerId): BattlerId {
  const opposing = (BATTLER_INDEX[battler] & 1) ^ 1;
  if (!core.isDouble) return BATTLER_AT[opposing]!;
  const left = BATTLER_AT[opposing]!;
  const right = BATTLER_AT[opposing + 2]!;
  const hp = (foe: BattlerId) => (core.isPresent(foe) ? core.hp(foe) : 0);
  const preference = TARGETS[natureOf(core, battler)]!;
  if (hp(left) === hp(right) || preference === "random") return BATTLER_AT[opposing + (core.random() & 2)]!;
  return hp(left) > hp(right) === (preference === "stronger") ? left : right;
}

/** ChooseMoveAndTargetInBattlePalace, com o TrySetCantSelectMoveBattleScript que vem depois. */
export function choosePalaceMove(core: BattleCore, npc: NpcState, battler: BattlerId, currentMove: number): QueuedAction {
  const moves = battleMoves(core.data, core.state, battler);
  const data = moves.map((slot) => requireMove(core.data, slot.move));
  const usable = moves.map((slot, index) => isMoveUsable(core, battler, index) && choiceLockedMove(core, battler, slot.move) === null);
  const group = palaceGroup(natureOf(core, battler), npc.palaceLow?.includes(battler) ?? false, core.random() % 100);

  const selected = moves.reduce((bits, slot, index) => (palaceMoveGroup(data[index]!) === group && slot.pp > 0 ? bits | (1 << index) : bits), 0);
  let chosen: number | null = null;
  let unable = false;
  if (selected) {
    const { choice } = aiChooseMove(new AiWorld(core, npc), battler, currentMove, selected);
    if (choice.kind === "move") chosen = choice.slot;
  }
  if (chosen === null) {
    // sem golpe do grupo: um dos outros, de preferência do grupo com dois ou mais; por um erro do jogo o apoio nunca é o preferido
    const count = (wanted: MoveGroup) => data.filter((move, index) => usable[index] && palaceMoveGroup(move) === wanted).length;
    const multiple = GROUPS.filter((wanted) => wanted !== "support" && count(wanted) >= 2);
    const allowed = usable.map((can, index) => can && (multiple.length !== 1 || palaceMoveGroup(data[index]!) === multiple[0]));
    if (allowed.includes(true)) {
      do chosen = core.random() % 4;
      while (!allowed[chosen]);
      unable = core.random() % 100 >= 50;
    } else unable = true;
  }

  const slot = unable ? 0 : chosen!;
  const { move, pp } = moves[slot]!;
  const blocked = selectionBlock(core.data, core.state, battler, slot);
  const action = { side: battler, kind: "move" as const, slot, move };
  if (blocked) return { ...action, target: null, unable: blocked };
  if (unable || pp === 0 || choiceLockedMove(core, battler, move)) return { ...action, target: null, unable: { key: "incapable-of-power", params: { side: battler } } };
  const kind = move === "curse" ? (core.combatant(battler).types.includes("ghost") ? "SELECTED" : "USER") : data[slot]!.target;
  const target = kind === "USER" ? battler : kind === "SELECTED" ? palaceTarget(core, battler) : BATTLER_AT[(BATTLER_INDEX[battler] & 1) ^ 1]!;
  return { ...action, target };
}

/**
 * HandleAction_UseMove de quem não consegue usar o golpe: a mensagem do bloqueio ou, em BattleScript_MoveUsedLoafingAround,
 * a de quem não tem forças, com o sono e o congelamento contando como em um ataque (BattlePalace_TryEscapeStatus).
 */
export function palaceUnable(core: BattleCore, battler: BattlerId, reason: { key: string; params: Record<string, string | number> }): void {
  const volatile = core.state.volatile[battler];
  volatile.lastMove = volatile.lastResultingMove = null;
  if (reason.key === "incapable-of-power" && !escapesStatus(core, battler)) return;
  core.message(reason.key, reason.params);
}

/** false = continua dormindo ou congelado. */
function escapesStatus(core: BattleCore, battler: BattlerId): boolean {
  const { instance, ability } = core.combatant(battler);
  if (instance.status === "sleep") {
    const uproar = uproarKeepsAwake(core.state, ability);
    const turns = uproar ? 0 : Math.max(0, core.sleepTurns(battler) - (ability === "early-bird" ? 2 : 1));
    if (turns > 0) {
      core.setSleepTurns(battler, turns);
      core.emit({ type: "status-tick", side: battler, status: "sleep" });
      return false;
    }
    core.cureStatus(battler);
    multiTurnOf(core.state, battler).nightmare = false;
    core.message(uproar ? "woke-up-uproar" : "woke-up", { side: battler });
  } else if (instance.status === "freeze") {
    if (core.random() % 5) {
      core.emit({ type: "status-tick", side: battler, status: "freeze" });
      return false;
    }
    core.cureStatus(battler);
    core.message("defrosted", { side: battler });
  }
  return true;
}

/** palaceFlags: com metade do HP ou menos (e acordado), o Pokémon passa a escolher pelo segundo conjunto. */
function goesLow(core: BattleCore, npc: NpcState, battler: BattlerId): boolean {
  if (npc.palaceLow?.includes(battler) || !core.isPresent(battler)) return false;
  const { instance, hp, stats } = core.combatant(battler);
  if (hp === 0 || hp > Math.floor(stats.hp / 2) || instance.status === "sleep") return false;
  (npc.palaceLow ??= []).push(battler);
  return true;
}

/** BattleScript_PalacePrintFlavorText, no começo de cada turno depois do primeiro. */
export function palaceTurnStart(core: BattleCore, npc: NpcState): void {
  for (const battler of BATTLER_AT) if (goesLow(core, npc, battler)) core.message("palace-" + FLAVORS[natureOf(core, battler)], { side: battler });
}

/** SwitchInClearSetData e Cmd_switchindataupdate: quem entra já machucado muda de conjunto sem avisar. */
export function palaceSwitchIn(core: BattleCore, npc: NpcState, battler: BattlerId): void {
  npc.palaceLow = npc.palaceLow?.filter((other) => other !== battler) ?? [];
  goesLow(core, npc, battler);
}
