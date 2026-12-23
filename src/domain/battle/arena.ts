import { hasSubstitute } from "./battlemon.js";
import type { BattleCore } from "./core.js";
import { cancelMultiTurnMoves } from "./effects/multiturn-state.js";
import type { MoveContext } from "./move.js";
import { MAX_STAT_STAGE, frontierOf, isTrainerState, sideOf, type AnyBattleState, type ArenaState, type NpcState } from "./state.js";
import type { BattlerId, FieldEvent } from "./types.js";

/**
 * Battle Arena (BATTLE_TYPE_ARENA, battle_arena.c): ninguém troca, os Pokémon entram na ordem da equipe e, se os dois
 * continuarem de pé depois de três turnos, o árbitro decide pela Mente (golpes ofensivos), pela Técnica (o quanto os golpes
 * funcionaram) e pelo Corpo (quanto do HP sobrou). Só existe na batalha simples.
 */

const SIDES = ["player", "foe"] as const;
const JUDGMENT_TURN = 2;
const sideIndex = (battler: BattlerId): 0 | 1 => (sideOf(battler) === "player" ? 0 : 1);

export const isArena = (state: AnyBattleState): boolean => frontierOf(state) === "arena";

function arenaOf(state: AnyBattleState): ArenaState | undefined {
  return isTrainerState(state) ? state.npc?.arena : undefined;
}

/** BattleArena_InitPoints: na abertura e sempre que alguém entra, com o HP daquele momento. */
function initPoints(core: BattleCore, arena: ArenaState): void {
  arena.mind = [0, 0];
  arena.skill = [0, 0];
  arena.startHp = [core.hp("player"), core.hp("foe")];
}

const commence = (core: BattleCore): void => core.message("arena-commence", { side: "player", foe: "foe" });

/** TryDoEventsBeforeFirstTurn. */
export function arenaStart(core: BattleCore, npc: NpcState): void {
  npc.arena = { turn: 0, mind: [0, 0], skill: [0, 0], startHp: [0, 0], lost: [], judged: [] };
  initPoints(core, npc.arena);
  commence(core);
}

/** Cmd_switchinanim, com o contador que o FaintClearSetData de quem caiu já tinha voltado para 0xFF. */
export function arenaSwitchIn(core: BattleCore, arena: ArenaState): void {
  arena.turn = -1;
  initPoints(core, arena);
}

/** Fim do BattleTurnPassed: arenaTurnCounter++ e, no primeiro turno de cada dupla, "comecem a batalhar". */
export function arenaTurnPassed(core: BattleCore, arena: ArenaState): void {
  arena.judged = [];
  if (++arena.turn === 0) commence(core);
}

/** sMindRatings: 1 ponto por golpe com poder, menos nas exceções. */
const MIND_EXCEPTIONS: Readonly<Record<string, number>> = { counter: 0, "mirror-coat": 0, bide: 0, "fake-out": -1, protect: -1, detect: -1, endure: -1 };
export const mindRating = (move: { name: string; power: number }): number => MIND_EXCEPTIONS[move.name] ?? (move.power ? 1 : 0);

/** BattleArena_AddMindPoints (HandleAction_UseMove): conta o golpe pedido, mesmo que o Pokémon não consiga usar. */
export function arenaMoveStarts(core: BattleCore, battler: BattlerId, move: { name: string; power: number }): void {
  const arena = arenaOf(core.state);
  if (arena) arena.mind[sideIndex(battler)] += mindRating(move);
}

/** BattleArena_DeductSkillPoints: as frases de habilidade que barram o golpe tiram 3 pontos de quem atacou. */
const ABILITY_BLOCKS = new Set(["confusion-prevented", "flinch-prevented", "blocks-move", "stat-loss-prevented", "ohko-prevented", "restored-hp", "prevents-romance", "anchors-itself", "fire-power-raised", "made-ineffective", "made-useless"]);
const isAbilityBlock = (event: FieldEvent): boolean =>
  (event.type === "ability" && ABILITY_BLOCKS.has(event.message ?? "")) ||
  (event.type === "status-blocked" && !event.source) ||
  (event.type === "move-failed" && event.reason === "damp");

/** Os golpes que não deram em nada mas cujo script não marca MOVE_RESULT_FAILED: para o árbitro, funcionaram. */
const UNMARKED_REASONS = new Set(["hp-full", "damp", "not-affected"]);
const UNMARKED_MESSAGES = new Set(["cant-sleep-uproar", "uproar-kept-awake", "substitute-too-weak", "anchored-itself", "failed-to-spit-up", "failed-to-swallow", "lost-focus"]);
const isUnmarked = (event: FieldEvent): boolean =>
  isAbilityBlock(event) || (event.type === "move-failed" && UNMARKED_REASONS.has(event.reason)) || (event.type === "message" && UNMARKED_MESSAGES.has(event.key));

/** setalreadystatusedmoveattempt. */
const isRepeated = (event: FieldEvent): boolean => (event.type === "move-failed" && event.reason.startsWith("already-")) || (event.type === "message" && event.key === "has-substitute");

/** BattleArena_AddSkillPoints, com o gMoveResultFlags que o script do golpe deixou. */
function skillRating(ctx: MoveContext, events: readonly FieldEvent[]): number {
  const { flags, core, move } = ctx;
  if (events.some(isRepeated)) return -2;
  // BattleScript_SafeguardProtected acaba com end2, sem passar pelo Cmd_end
  if (events.some((event) => event.type === "move-failed" && event.reason === "safeguard")) return 0;
  if (ctx.protectedTarget || (ctx.isDefenderProtected() && !ctx.endSpread)) return 0;
  // ChangeStatBuffs marca MOVE_RESULT_MISSED no atributo que não sobe nem desce mais (o Skull Bash nem avisa)
  if (events.some((event) => event.type === "stat-change" && event.capped)) return -2;
  if (move.effect === "SKULL_BASH" && ctx.endSpread && core.state.volatile[ctx.attacker].stages.defense === MAX_STAT_STAGE && !events.some((event) => event.type === "stat-change")) return -2;
  const dreamless = move.effect === "DREAM_EATER" && hasSubstitute(core.state, ctx.defender);
  const failed = flags.failed && !events.some(isUnmarked);
  if (flags.missed || (flags.doesntAffect && !dreamless) || failed) return -2;
  if (flags.superEffective && !flags.ohko) return 2;
  if (flags.notVeryEffective && !flags.ohko) return -1;
  return core.state.volatile[ctx.attacker].protected ? 0 : 1;
}

/**
 * Cmd_end depois do golpe. `ctx` é o último golpe executado (o do Metronome, ou o de quem roubou com Snatch ou devolveu com
 * Magic Coat) e `from` onde começam os eventos dele; sem ctx (Soundproof), só vale a frase da habilidade.
 */
export function arenaMoveEnds(core: BattleCore, battler: BattlerId, from: number, ctx: MoveContext | null): void {
  const arena = arenaOf(core.state);
  if (!arena) return;
  const events = core.events.slice(from);
  const attacker = sideIndex(ctx?.attacker ?? battler);
  arena.skill[attacker] -= 3 * events.filter(isAbilityBlock).length;
  if (ctx) arena.skill[attacker] += skillRating(ctx, events);
}

/** ShowJudgmentSprite: 2 pontos para quem ganha a categoria e 1 para cada um no empate. */
const compare = (player: number, foe: number): [number, number] => (player > foe ? [2, 0] : player < foe ? [0, 2] : [1, 1]);

/** BattleScript_ArenaDoJudgment, no fim do terceiro turno. true = alguém perdeu e precisa ser substituído. */
export function arenaJudgment(core: BattleCore, npc: NpcState): boolean {
  const { arena } = npc;
  if (!arena || arena.turn !== JUDGMENT_TURN || SIDES.some((side) => !core.isPresent(side) || core.hp(side) === 0)) return false;
  for (const side of SIDES) cancelMultiTurnMoves(core.state, side);
  core.message("arena-thats-it");
  const body = SIDES.map((side, index) => Math.trunc((core.hp(side) * 100) / arena.startHp[index]!));
  const score: [number, number] = [0, 0];
  for (const [category, [player, foe]] of [["mind", arena.mind], ["skill", arena.skill], ["body", [body[0]!, body[1]!]]] as const) {
    const points = compare(player, foe);
    score[0] += points[0];
    score[1] += points[1];
    core.message("arena-" + category, { mark: points[0], ours: score[0], theirs: score[1] });
  }
  const result = score[0] > score[1] ? "won" : score[0] < score[1] ? "lost" : "tied";
  core.message("arena-judged-" + result, { side: result === "lost" ? "foe" : "player", ours: score[0], theirs: score[1], trainer: isTrainerState(core.state) ? core.state.trainers[result === "lost" ? npc.trainer : npc.player]!.name : "" });
  core.message("arena-decision-" + result, { side: "player", foe: "foe" });
  if (result !== "won") loseByJudgment(core, npc, arena, "player");
  if (result !== "lost") loseByJudgment(core, npc, arena, "foe");
  return true;
}

/**
 * VARIOUS_ARENA_*_MON_LOST: o Pokémon sai como se tivesse desmaiado, mas o HP e o status dele na equipe ficam (arenaLost*Mons),
 * e o Beat Up e a IA ainda contam com ele.
 */
function loseByJudgment(core: BattleCore, npc: NpcState, arena: ArenaState, battler: "player" | "foe"): void {
  const instance = core.instance(battler);
  arena.lost.push({ side: battler, partyIndex: core.partyIndex(battler), healthy: !instance.status });
  arena.judged.push(battler);
  instance.hp = 0;
  instance.status = null;
  core.setSleepTurns(battler, 0);
  core.releaseHeldBy(battler);
  core.fainted.add(battler);
  if (battler === "player") npc.playerFainted = true;
  core.emit({ type: "faint", side: battler, partyIndex: core.partyIndex(battler), quiet: true });
}

/** truantSwitchInHack: quem substitui o que perdeu no julgamento já entra depois do fim do turno. */
export const lostByJudgment = (core: BattleCore, battler: BattlerId): boolean => arenaOf(core.state)?.judged.includes(sideOf(battler)) ?? false;

/** arenaLostPlayerMons e arenaLostOpponentMons: fora do jogo, mas com o HP de antes. */
export function judgedOut(state: AnyBattleState, battler: BattlerId, partyIndex: number): { healthy: boolean } | undefined {
  return arenaOf(state)?.lost.find((lost) => lost.side === sideOf(battler) && lost.partyIndex === partyIndex);
}
