import { levelUpOf } from "../pokemon/deoxys.js";
import { gainExperience } from "../pokemon/experience.js";
import { pokemonStats } from "../pokemon/stats.js";
import { MAX_LEVEL, MAX_MON_MOVES, SPECIES_DEOXYS, type PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import { currentHp, maxHpOf, speciesOf } from "./combatant.js";
import type { BattleCore } from "./core.js";
import { holdEffectOf } from "./data.js";
import { adjustFriendship } from "./friendship.js";
import { raidExpMultiplier } from "./raid.js";
import { MULTI_PARTY_SIZE, type PendingMoveLearn } from "./state.js";
import type { SpeciesData } from "../gamedata.js";
import type { BattlerId } from "./types.js";

/** Quem recebe EXP: a equipe do jogador, a fila de golpes a aprender e o OT dele. */
export interface ExpRecipient {
  party: PokemonInstance[];
  /** BATTLE_TYPE_INGAME_PARTNER: a metade de trás de gPlayerParty (índices a partir de MULTI_PARTY_SIZE), que também ganha EXP. */
  partner?: PokemonInstance[];
  pendingMoves: PendingMoveLearn[];
  playerOtId: number | null;
  /** EXP em Dobro (evento do SlideDex): toda EXP da batalha vale isto vezes (ausente = 1). */
  expBonus?: number;
}

/** Membro de gPlayerParty pelo índice (partySlot). */
export function expMember(recipient: Pick<ExpRecipient, "party" | "partner">, index: number): PokemonInstance {
  return recipient.partner && index >= MULTI_PARTY_SIZE ? recipient.partner[index - MULTI_PARTY_SIZE]! : recipient.party[index]!;
}

export const MAX_TOTAL_EVS = 510;
export const MAX_PER_STAT_EVS = 255;
const EV_ORDER = ["hp", "attack", "defense", "speed", "spAttack", "spDefense"] as const;

export interface ExperienceShare {
  participant: number;
  expShare: number;
}

export function baseExperience(expYield: number, level: number): number {
  return Math.trunc((expYield * level) / 7) & 0xffff;
}

export function splitExperience(calculated: number, viaSentIn: number, viaExpShare: number): ExperienceShare {
  if (viaExpShare > 0) {
    const half = Math.trunc(calculated / 2);
    return {
      participant: Math.max(viaSentIn ? Math.trunc(half / viaSentIn) : 0, 1),
      expShare: Math.max(Math.trunc(half / viaExpShare), 1),
    };
  }
  return { participant: Math.max(viaSentIn ? Math.trunc(calculated / viaSentIn) : 0, 1), expShare: 0 };
}

export function gainEvs(core: BattleCore, instance: PokemonInstance, yields: StatBlock): Partial<StatBlock> {
  const machoBrace = holdEffectOf(core.data, instance.heldItem).effect === "MACHO_BRACE";
  const evs = instance.evs;
  const before = { ...evs };
  // GetDeoxysStat (pokemon.c:6157) já leria os EVs novos, mas gBattleMons tem a cópia de quando ele entrou
  const side = instance.species === SPECIES_DEOXYS ? core.battlers().find((battler) => core.instance(battler) === instance) : undefined;
  if (side) {
    const { hp: _hp, ...stats } = core.combatant(side).stats;
    core.state.volatile[side].heldStats = stats;
  }
  let total = EV_ORDER.reduce((sum, stat) => sum + evs[stat], 0);
  const gained: Partial<StatBlock> = {};
  for (const stat of EV_ORDER) {
    if (total >= MAX_TOTAL_EVS) break;
    let increase = yields[stat] * (machoBrace ? 2 : 1);
    if (total + increase > MAX_TOTAL_EVS) increase = MAX_TOTAL_EVS - total;
    if (evs[stat] + increase > MAX_PER_STAT_EVS) increase = MAX_PER_STAT_EVS - evs[stat];
    evs[stat] += increase;
    total += increase;
    if (increase !== 0) gained[stat] = increase;
  }
  // MonGainEVs (pokemon.c:5512) não chama CalculateMonStats
  if (Object.keys(gained).length > 0) instance.statEvs ??= before;
  return gained;
}

/**
 * Cmd_getexp, caso 4 (battle_script_commands.c:3317-3346): gBattleMons recebe os atributos novos da equipe, mesmo de quem
 * está transformado. No segundo Pokémon do jogador o Sp. Def ficou de fora: o de antes vale até ele sair de campo.
 */
function refreshBattler(core: BattleCore, side: BattlerId, stats: StatBlock, oldSpDefense: number): void {
  const volatile = core.state.volatile[side];
  const { hp: _hp, ...own } = stats;
  if (volatile.transform) volatile.transform.stats = own;
  delete volatile.heldStats;
  if (side === "player2") volatile.heldStats = { spDefense: oldSpDefense };
}

export function isTraded(instance: PokemonInstance, playerOtId: number | null): boolean {
  return playerOtId !== null && instance.otId !== playerOtId;
}

export function awardExperience(core: BattleCore): void {
  const state = core.wildState;
  if (state.expGiven) return;
  state.expGiven = true;
  const foe = state.wild;
  // a raid paga pela parte de cada um; os golpes a aprender e a equipe são os do próprio estado
  const recipient = state.raid ? { ...state, expBonus: (state.expBonus ?? 1) * raidExpMultiplier(state.raid.dealt, maxHpOf(core.data, foe)) } : state;
  distributeExperience(core, recipient, speciesOf(core.data, foe), foe.level, state.participants, false);
}

/**
 * Cmd_getexp: divide a EXP do derrotado entre quem participou (gSentPokesToOpponent) e quem segura Exp. Share;
 * Lucky Egg, batalha contra treinador e Pokémon trocado multiplicam por 1,5 cada, nessa ordem.
 */
export function distributeExperience(
  core: BattleCore,
  recipient: ExpRecipient,
  foeSpecies: SpeciesData,
  foeLevel: number,
  participants: readonly number[],
  trainer: boolean,
): void {
  const alive = (instance: PokemonInstance) => currentHp(core.data, instance) > 0;
  const holdsExpShare = (instance: PokemonInstance) => holdEffectOf(core.data, instance.heldItem).effect === "EXP_SHARE";

  const members = [...recipient.party.map((instance, index) => ({ instance, index })), ...(recipient.partner ?? []).map((instance, index) => ({ instance, index: index + MULTI_PARTY_SIZE }))];

  let viaSentIn = 0;
  let viaExpShare = 0;
  members.forEach(({ instance, index }) => {
    if (!alive(instance)) return;
    if (participants.includes(index)) viaSentIn++;
    if (holdsExpShare(instance)) viaExpShare++;
  });
  const share = splitExperience(baseExperience(foeSpecies.expYield, foeLevel), viaSentIn, viaExpShare);

  members.forEach(({ instance, index }) => {
    const participant = participants.includes(index);
    const expShare = holdsExpShare(instance);
    if (!participant && !expShare) return;
    if (instance.level === MAX_LEVEL || !alive(instance)) return;
    let amount = participant ? share.participant : 0;
    if (expShare) amount += share.expShare;
    if (holdEffectOf(core.data, instance.heldItem).effect === "LUCKY_EGG") amount = Math.trunc((amount * 150) / 100);
    if (trainer) amount = Math.trunc((amount * 150) / 100);
    const boosted = !recipient.partner?.includes(instance) && isTraded(instance, recipient.playerOtId);
    if (boosted) amount = Math.trunc((amount * 150) / 100);
    if (recipient.expBonus && recipient.expBonus > 1) amount = Math.trunc(amount * recipient.expBonus);
    core.emit({ type: "exp-gained", partyIndex: index, amount });
    if (boosted) core.message("exp-boosted", { partyIndex: index });
    const evs = gainEvs(core, instance, foeSpecies.evYield);
    if (Object.keys(evs).length > 0) core.emit({ type: "evs-gained", partyIndex: index, evs });
    grantExperience(core, index, amount, recipient);
  });
}

export function grantExperience(core: BattleCore, partyIndex: number, amount: number, recipient: ExpRecipient = core.wildState): void {
  const instance = expMember(recipient, partyIndex);
  const species = speciesOf(core.data, instance);
  const side = recipient.partner && partyIndex >= MULTI_PARTY_SIZE ? core.battlerHolding("player2", partyIndex - MULTI_PARTY_SIZE) : core.battlerHolding("player", partyIndex);
  const gain = gainExperience(core.data, instance, amount);
  const fromLevel = instance.level;
  instance.experience = gain.pokemon.experience;
  const levelUp = levelUpOf(core.data, species, instance.versionGroup, instance.form);
  for (let level = fromLevel + 1; level <= gain.pokemon.level; level++) {
    const oldMaxHp = maxHpOf(core.data, instance);
    const oldSpDefense = side ? core.combatant(side).stats.spDefense : 0;
    instance.level = level;
    delete instance.statEvs;
    const stats = pokemonStats(instance, species);
    if (side) refreshBattler(core, side, stats, oldSpDefense);
    if (instance.hp !== null && instance.hp > 0) instance.hp = Math.min(instance.hp + stats.hp - oldMaxHp, stats.hp);
    adjustFriendship(core.data, instance, "grow-level", core.state.location);
    core.emit({ type: "level-up", partyIndex, level, stats });
    for (const entry of levelUp) {
      if (entry.level === level) tryLearnMove(core, partyIndex, entry.move, recipient);
    }
  }
}

export function tryLearnMove(core: BattleCore, partyIndex: number, move: string, recipient: ExpRecipient = core.wildState): void {
  const instance = expMember(recipient, partyIndex);
  if (instance.moves.some((slot) => slot.move === move)) return;
  if (recipient.pendingMoves.some((pending) => pending.partyIndex === partyIndex && pending.move === move)) return;
  const data = core.data.move(move);
  if (!data) return;
  if (instance.moves.length < MAX_MON_MOVES) {
    instance.moves.push({ move, pp: data.pp, ppUps: 0 });
    core.emit({ type: "move-learned", partyIndex, move });
    return;
  }
  recipient.pendingMoves.push({ partyIndex, move });
  core.emit({ type: "move-learn-pending", partyIndex, move });
}
