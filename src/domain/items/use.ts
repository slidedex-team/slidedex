import { evolutionTarget, holdEffectOf } from "../evolution/evolution.js";
import { learnMoves, levelUpMovesAt } from "../evolution/moves.js";
import { calculateMonStats, maxHpOf, requireSpecies } from "../evolution/stats.js";
import { MAX_FRIENDSHIP, type EvolutionDataSource, type EvolutionMethod, type LevelUpContext } from "../evolution/types.js";
import { MAX_LEVEL, SPECIES_SHEDINJA, type MajorStatus, type MoveSlot, type PokemonDataSource, type PokemonInstance } from "../pokemon/types.js";
import { STAT_KEYS, type StatKey } from "../stats.js";
import {
  EV_ITEM_RAISE_LIMIT,
  FLUTES,
  ITEM0_SACRED_ASH,
  ITEM3_BURN,
  ITEM3_CONFUSION,
  ITEM3_FREEZE,
  ITEM3_LEVEL_UP,
  ITEM3_PARALYSIS,
  ITEM3_POISON,
  ITEM3_SLEEP,
  ITEM3_STATUS_ALL,
  ITEM4_EV_ATK,
  ITEM4_EV_HP,
  ITEM4_EVO_STONE,
  ITEM4_HEAL_HP,
  ITEM4_HEAL_PP,
  ITEM4_HEAL_PP_ONE,
  ITEM4_PP_UP,
  ITEM4_REVIVE,
  ITEM5_EV_DEF,
  ITEM5_EV_SPATK,
  ITEM5_EV_SPDEF,
  ITEM5_EV_SPEED,
  ITEM5_PP_MAX,
  ITEM6_HEAL_HP_FULL,
  ITEM6_HEAL_HP_HALF,
  ITEM6_HEAL_HP_LVL_UP,
  ITEM_EFFECT_ARG_START,
  MAX_TOTAL_EVS,
  fieldItem,
  type ItemEffectBytes,
} from "./effects.js";

export interface UseItemOptions {
  /** Índice do golpe para Ether/Max Ether/Leppa Berry/PP Up/PP Max. */
  moveIndex?: number;
  /** Mapa atual: amizade ganha +1 quando é o mesmo `metLocation` (GetCurrentRegionMapSectionId). */
  currentLocation?: string;
  /** Contexto da checagem de evolução (Rare Candy usa tudo; as pedras só `nationalDex`). */
  evolution?: LevelUpContext;
}

export type ItemUseFailure =
  | "unknown-item"
  | "cannot-use"
  | "no-effect"
  | "needs-move"
  | "invalid-move"
  | "national-dex-required";

export type ItemMessage =
  | { key: "hp-restored"; amount: number }
  | { key: "cured-poison" | "woke-up" | "burn-healed" | "thawed-out" | "cured-paralysis" | "became-healthy" | "pp-restored" }
  | { key: "base-stat-raised"; stat: StatKey }
  | { key: "pp-increased"; move: string }
  | { key: "level-up"; level: number }
  | { key: "move-learned"; move: string }
  | { key: "friendly-base-stat-fell" | "friendly-base-stat-cant-fall" | "adores-base-stat-fell"; stat: StatKey };

export interface PendingEvolution {
  species: number;
  method: EvolutionMethod;
  /** Rare Candy deixa cancelar (B na cena); pedra não. */
  cancelable: boolean;
  /**
   * Sem a National Dex, para depois do Mew: a cena começa ("O quê? X está evoluindo!") e para sozinha com "……?"
   * (Task_EvolutionScene, evolution_scene.c:641, e gText_EllipsisQuestionMark).
   */
  nationalDexStop?: boolean;
}

export interface ItemUseResult {
  ok: boolean;
  consumed: boolean;
  pokemon: PokemonInstance;
  reason: ItemUseFailure | null;
  messages: ItemMessage[];
  learnedMoves: string[];
  /** Golpes do novo nível que esperam decisão (`decidePendingMove`). */
  pendingMoves: string[];
  /** Evolução a aplicar com `evolvePokemon` depois de resolver os golpes pendentes. */
  evolution: PendingEvolution | null;
}

type ItemEffectType =
  | "sacred-ash"
  | "raise-level"
  | "cure-sleep"
  | "cure-poison"
  | "cure-burn"
  | "cure-freeze"
  | "cure-paralysis"
  | "cure-confusion"
  | "cure-all-status"
  | "heal-hp"
  | "ev"
  | "evo-stone"
  | "pp-up"
  | "pp-max"
  | "heal-pp"
  | "none";

/** GetItemEffectType (src/pokemon.c / party_menu.c), sem os casos de batalha. */
function itemEffectType(effect: ItemEffectBytes): { type: ItemEffectType; stat?: StatKey } {
  const [e0 = 0, , , e3 = 0, e4 = 0, e5 = 0] = effect;
  if (e0 & ITEM0_SACRED_ASH) return { type: "sacred-ash" };
  if (e3 & ITEM3_LEVEL_UP) return { type: "raise-level" };
  const statusCure = e3 & ITEM3_STATUS_ALL;
  if (statusCure) {
    if (statusCure === ITEM3_SLEEP) return { type: "cure-sleep" };
    if (statusCure === ITEM3_POISON) return { type: "cure-poison" };
    if (statusCure === ITEM3_BURN) return { type: "cure-burn" };
    if (statusCure === ITEM3_FREEZE) return { type: "cure-freeze" };
    if (statusCure === ITEM3_PARALYSIS) return { type: "cure-paralysis" };
    if (statusCure === ITEM3_CONFUSION) return { type: "cure-confusion" };
    return { type: "cure-all-status" };
  }
  if (e4 & (ITEM4_REVIVE | ITEM4_HEAL_HP)) return { type: "heal-hp" };
  if (e4 & ITEM4_EV_ATK) return { type: "ev", stat: "attack" };
  if (e4 & ITEM4_EV_HP) return { type: "ev", stat: "hp" };
  if (e5 & ITEM5_EV_SPATK) return { type: "ev", stat: "spAttack" };
  if (e5 & ITEM5_EV_SPDEF) return { type: "ev", stat: "spDefense" };
  if (e5 & ITEM5_EV_SPEED) return { type: "ev", stat: "speed" };
  if (e5 & ITEM5_EV_DEF) return { type: "ev", stat: "defense" };
  if (e4 & ITEM4_EVO_STONE) return { type: "evo-stone" };
  if (e4 & ITEM4_PP_UP) return { type: "pp-up" };
  if (e5 & ITEM5_PP_MAX) return { type: "pp-max" };
  if (e4 & (ITEM4_HEAL_PP | ITEM4_HEAL_PP_ONE)) return { type: "heal-pp" };
  return { type: "none" };
}

/** CalculatePPWithBonus: PP base + PP base * 20% por PP Up. */
export function maxPpOf(data: Pick<PokemonDataSource, "move">, slot: MoveSlot): number {
  const base = data.move(slot.move)?.pp ?? 0;
  return base + Math.floor((base * 20 * slot.ppUps) / 100);
}

interface Working {
  mon: PokemonInstance;
  hp: number;
  maxHp: number;
  levelUpHp: number;
}

interface EffectOutcome {
  noEffect: boolean;
  evolution: PendingEvolution | null;
  nationalDexBlocked: boolean;
}

const BYTE4_EV_STATS: readonly StatKey[] = ["hp", "attack"];
const BYTE5_EV_STATS: readonly StatKey[] = ["defense", "speed", "spDefense", "spAttack"];
const STATUS_MASKS: readonly [number, readonly MajorStatus[]][] = [
  [ITEM3_SLEEP, ["sleep"]],
  [ITEM3_POISON, ["poison", "toxic"]],
  [ITEM3_BURN, ["burn"]],
  [ITEM3_FREEZE, ["freeze"]],
  [ITEM3_PARALYSIS, ["paralysis"]],
];

/**
 * PokemonUseItemEffects fora da batalha (gMain.inBattle = FALSE), byte a byte. Muta `work`.
 * As duas versões seguem o mesmo fluxo; a diferença é que só o Emerald tem o `friendshipOnly`
 * (frutas que baixam EV mexem na amizade mesmo com EV 0).
 */
function executeItemEffect(
  data: EvolutionDataSource,
  work: Working,
  item: string,
  effect: ItemEffectBytes,
  moveIndex: number,
  options: UseItemOptions,
): EffectOutcome {
  const arg = (index: number): number => effect[index] ?? 0;
  const holdEffect = holdEffectOf(data, work.mon.heldItem);
  const emeraldRules = work.mon.versionGroup !== "firered-leafgreen";
  const moves = work.mon.moves.map((slot) => ({ ...slot }));
  work.mon = { ...work.mon, moves, evs: { ...work.mon.evs } };
  let noEffect = true;
  let idx = ITEM_EFFECT_ARG_START;
  let friendshipChange = 0;
  let friendshipOnly = false;
  const done = (value: boolean): EffectOutcome => ({ noEffect: value, evolution: null, nationalDexBlocked: false });

  const recalc = (): void => {
    const result = calculateMonStats(data, { ...work.mon, hp: work.hp }, work.maxHp);
    work.mon = { ...result.pokemon, moves, evs: work.mon.evs };
    work.maxHp = maxHpOf(data, result.pokemon);
    work.hp = result.pokemon.hp ?? work.maxHp;
    work.levelUpHp = result.levelUpHp;
  };

  const updateFriendship = (): void => {
    if ((!noEffect || (emeraldRules && friendshipOnly)) && friendshipChange === 0) {
      friendshipChange = arg(idx);
      let friendship = work.mon.friendship;
      friendship += friendshipChange > 0 && holdEffect === "FRIENDSHIP_UP" ? Math.trunc((150 * friendshipChange) / 100) : friendshipChange;
      if (friendshipChange > 0) {
        if (work.mon.ball === "luxury-ball") friendship++;
        if (options.currentLocation !== undefined && work.mon.metLocation === options.currentLocation) friendship++;
      }
      work.mon.friendship = Math.min(Math.max(friendship, 0), MAX_FRIENDSHIP);
      noEffect = false;
    }
  };

  const changeEv = (stat: StatKey): "abort" | void => {
    const evCount = STAT_KEYS.reduce((sum, key) => sum + work.mon.evs[key], 0);
    const evChange = arg(idx);
    let value = work.mon.evs[stat];
    if (evChange > 0) {
      if (evCount >= MAX_TOTAL_EVS) return "abort";
      if (value >= EV_ITEM_RAISE_LIMIT) return;
      let delta = value + evChange > EV_ITEM_RAISE_LIMIT ? EV_ITEM_RAISE_LIMIT - value : evChange;
      if (evCount + delta > MAX_TOTAL_EVS) delta = MAX_TOTAL_EVS - evCount;
      value += delta;
    } else {
      if (value === 0) {
        friendshipOnly = true;
        idx++;
        return;
      }
      value = Math.max(0, value + evChange);
    }
    work.mon.evs[stat] = value;
    recalc();
    idx++;
    noEffect = false;
  };

  const [, , , e3 = 0, e4 = 0, e5 = 0] = effect;

  if (e3 & ITEM3_LEVEL_UP && work.mon.level !== MAX_LEVEL) {
    const species = requireSpecies(data, work.mon.species);
    work.mon.experience = data.experienceForLevel(species.growthRate, work.mon.level + 1);
    recalc();
    noEffect = false;
  }
  for (const [mask, statuses] of STATUS_MASKS) {
    if (e3 & mask && work.mon.status !== null && statuses.includes(work.mon.status)) {
      work.mon.status = null;
      noEffect = false;
    }
  }

  let flags = e4;
  if (flags & ITEM4_PP_UP) {
    flags &= ~ITEM4_PP_UP;
    const slot = moves[moveIndex];
    if (slot && slot.ppUps <= 2 && maxPpOf(data, slot) > 4) {
      const before = maxPpOf(data, slot);
      slot.ppUps++;
      slot.pp += maxPpOf(data, slot) - before;
      noEffect = false;
    }
  }
  for (let bit = 0; bit < 8; bit++) {
    if (!((flags >> bit) & 1)) continue;
    if (bit === 0 || bit === 1) {
      if (changeEv(BYTE4_EV_STATS[bit]!) === "abort") return done(true);
    } else if (bit === 2) {
      const revive = (e4 & ITEM4_REVIVE) !== 0;
      if (revive ? work.hp !== 0 : work.hp === 0) {
        idx++;
        continue;
      }
      const param = arg(idx++);
      const amount =
        param === ITEM6_HEAL_HP_FULL
          ? work.maxHp - work.hp
          : param === ITEM6_HEAL_HP_HALF
            ? Math.max(1, Math.floor(work.maxHp / 2))
            : param === ITEM6_HEAL_HP_LVL_UP
              ? work.levelUpHp
              : param;
      if (work.maxHp !== work.hp) {
        work.hp = Math.min(work.hp + amount, work.maxHp);
        noEffect = false;
      }
    } else if (bit === 3) {
      if (!(e4 & ITEM4_HEAL_PP_ONE)) {
        for (const slot of moves) {
          const max = maxPpOf(data, slot);
          if (slot.pp !== max) {
            slot.pp = Math.min(slot.pp + arg(idx), max);
            noEffect = false;
          }
        }
        idx++;
      } else {
        const slot = moves[moveIndex];
        if (slot && slot.pp !== maxPpOf(data, slot)) {
          slot.pp = Math.min(slot.pp + arg(idx++), maxPpOf(data, slot));
          noEffect = false;
        }
      }
    } else if (bit === 7) {
      const check = evolutionTarget(data, work.mon, { kind: "item", item, nationalDex: options.evolution?.nationalDex });
      if (check.evolves) return { noEffect: false, evolution: { species: check.species, method: check.method, cancelable: false }, nationalDexBlocked: false };
      if (check.reason === "national-dex-required") return { noEffect: false, evolution: null, nationalDexBlocked: true };
    }
  }

  for (let bit = 0; bit < 8; bit++) {
    if (!((e5 >> bit) & 1)) continue;
    if (bit <= 3) {
      if (changeEv(BYTE5_EV_STATS[bit]!) === "abort") return done(true);
    } else if (bit === 4) {
      const slot = moves[moveIndex];
      if (slot && slot.ppUps < 3 && maxPpOf(data, slot) >= 5) {
        const before = maxPpOf(data, slot);
        slot.ppUps = 3;
        slot.pp += maxPpOf(data, slot) - before;
        noEffect = false;
      }
    } else {
      const friendship = work.mon.friendship;
      const tier = bit === 5 ? friendship < 100 : bit === 6 ? friendship >= 100 && friendship < 200 : friendship >= 200;
      if (tier) updateFriendship();
      idx++;
    }
  }
  return done(noEffect);
}

function result(pokemon: PokemonInstance, fields: Partial<ItemUseResult> = {}): ItemUseResult {
  return { ok: true, consumed: true, pokemon, reason: null, messages: [], learnedMoves: [], pendingMoves: [], evolution: null, ...fields };
}

function failure(pokemon: PokemonInstance, reason: ItemUseFailure): ItemUseResult {
  return result(pokemon, { ok: false, consumed: false, reason });
}

const CURE_MESSAGES: Partial<Record<ItemEffectType, ItemMessage>> = {
  "cure-poison": { key: "cured-poison" },
  "cure-sleep": { key: "woke-up" },
  "cure-burn": { key: "burn-healed" },
  "cure-freeze": { key: "thawed-out" },
  "cure-paralysis": { key: "cured-paralysis" },
  "cure-all-status": { key: "became-healthy" },
  "heal-pp": { key: "pp-restored" },
};

/**
 * Usa um item da mochila num Pokémon fora da batalha, como os ItemUseCB_* de party_menu.c chamando
 * ExecuteTableBasedItemEffect. A instância de entrada não é alterada. Quando não há efeito (`ok: false`),
 * o item não é gasto e o Pokémon volta igual. Evolução por pedra ou Rare Candy volta pendente em
 * `evolution` para o chamador aplicar com `evolvePokemon` (a cena pode ser cancelada no Rare Candy).
 */
export function useItem(data: EvolutionDataSource, pokemon: PokemonInstance, itemQuery: string, options: UseItemOptions = {}): ItemUseResult {
  const item = data.item(itemQuery);
  if (!item) return failure(pokemon, "unknown-item");
  const field = fieldItem(item.name, pokemon.versionGroup);
  if (!field) return failure(pokemon, "cannot-use");
  // num ovo nenhum item faz efeito
  if (pokemon.isEgg) return failure(pokemon, "no-effect");

  const e4 = field.effect[4] ?? 0;
  const needsMove = field.use === "pp-up" || (field.use === "pp-recovery" && (e4 & ITEM4_HEAL_PP_ONE) !== 0);
  const moveIndex = options.moveIndex ?? 0;
  if (needsMove && options.moveIndex === undefined) return failure(pokemon, "needs-move");
  if (needsMove && !pokemon.moves[moveIndex]) return failure(pokemon, "invalid-move");

  const effectType = itemEffectType(field.effect);
  if (field.use === "medicine" && effectType.type === "ev" && effectType.stat === "hp" && pokemon.species === SPECIES_SHEDINJA) {
    return failure(pokemon, "no-effect");
  }
  if (field.use === "rare-candy" && pokemon.level === MAX_LEVEL) return failure(pokemon, "no-effect");

  const maxHp = maxHpOf(data, pokemon);
  const work: Working = { mon: pokemon, hp: pokemon.hp ?? maxHp, maxHp, levelUpHp: 0 };
  const hpBefore = work.hp;
  const outcome = executeItemEffect(data, work, item.name, field.effect, moveIndex, options);
  if (outcome.nationalDexBlocked) return failure(pokemon, "national-dex-required");
  if (outcome.noEffect) return failure(pokemon, "no-effect");
  const updated: PokemonInstance = { ...work.mon, hp: work.hp >= work.maxHp ? null : work.hp };

  switch (field.use) {
    case "medicine": {
      const canHeal = (e4 & ITEM4_HEAL_HP) !== 0 && hpBefore !== maxHp;
      const message: ItemMessage | undefined = canHeal
        ? { key: "hp-restored", amount: work.hp - hpBefore }
        : effectType.type === "ev" && effectType.stat
          ? { key: "base-stat-raised", stat: effectType.stat }
          : CURE_MESSAGES[effectType.type];
      return result(updated, { consumed: !FLUTES.includes(item.name), messages: message ? [message] : [] });
    }
    case "pp-recovery":
      return result(updated, { messages: [{ key: "pp-restored" }] });
    case "pp-up":
      return result(updated, { messages: [{ key: "pp-increased", move: pokemon.moves[moveIndex]!.move }] });
    case "evolution-stone":
      return result(updated, { evolution: outcome.evolution });
    case "reduce-ev": {
      const stat = effectType.stat!;
      const friendshipChanged = updated.friendship !== pokemon.friendship;
      const evChanged = updated.evs[stat] !== pokemon.evs[stat];
      if (!friendshipChanged && !evChanged) return failure(pokemon, "no-effect");
      const key = friendshipChanged ? (evChanged ? "friendly-base-stat-fell" : "friendly-base-stat-cant-fall") : "adores-base-stat-fell";
      return result(updated, { messages: [{ key, stat }] });
    }
    case "rare-candy": {
      const learning = learnMoves(data, updated, levelUpMovesAt(data, updated, updated.level));
      const check = evolutionTarget(data, learning.pokemon, { kind: "level-up", ...options.evolution });
      return result(learning.pokemon, {
        messages: [{ key: "level-up", level: updated.level }, ...learning.learned.map((move) => ({ key: "move-learned" as const, move }))],
        learnedMoves: learning.learned,
        pendingMoves: learning.pending,
        evolution: check.evolves ? { species: check.species, method: check.method, cancelable: true } : check.reason === "national-dex-required" ? { species: check.species, method: check.method, cancelable: true, nationalDexStop: true } : null,
      });
    }
  }
}
