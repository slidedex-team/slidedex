import { currentHp, maxHpOf, speciesOf, typesOf } from "./combatant.js";
import type { BattleDataSource } from "./data.js";
import { battleMoves, battlerInstance, battlerPartyIndex } from "./battlemon.js";
import { lockedMoveOf, moveRestriction } from "./effects/multiturn-state.js";
import type { AnyBattleState, BattleState } from "./state.js";
import type { BattlerId, BattlerView, BattlerViewOf, BattleView, Side } from "./types.js";
import { SPECIES_SPINDA, SPECIES_UNOWN, type PokemonInstance } from "../pokemon/types.js";

/** A personalidade que a tela usa: as manchas do Spinda e a do Unown, que a Pokédex guarda ao ver (HandleSetPokedexFlag). */
function picPersonality(species: number, personality: number | undefined): { personality?: number } {
  return (species === SPECIES_SPINDA || species === SPECIES_UNOWN) && personality !== undefined ? { personality } : {};
}

export function displayName(data: BattleDataSource, instance: PokemonInstance): string {
  return instance.nickname ?? speciesOf(data, instance).displayName;
}

export function battlerView(data: BattleDataSource, state: BattleState, side: Side): BattlerView;
export function battlerView(data: BattleDataSource, state: AnyBattleState, side: BattlerId): BattlerViewOf<BattlerId>;
export function battlerView(data: BattleDataSource, state: AnyBattleState, side: BattlerId): BattlerViewOf<BattlerId> {
  const instance = battlerInstance(state, side);
  const species = speciesOf(data, instance);
  const volatile = state.volatile[side];
  const transform = volatile.transform ?? null;
  const shown = transform ? (data.species(transform.species) ?? species) : species;
  const types = volatile.types ?? typesOf(shown, transform?.form ?? instance.form);
  return {
    side,
    partyIndex: battlerPartyIndex(state, side),
    species: transform?.species ?? instance.species,
    form: volatile.formOverride ?? transform?.form ?? instance.form,
    name: displayName(data, instance),
    level: instance.level,
    gender: instance.gender,
    shiny: transform?.shiny ?? instance.shiny,
    ...picPersonality(transform?.species ?? instance.species, transform ? transform.personality : instance.personality),
    ...(side === "player" || side === "player2" ? { nature: instance.nature } : {}),
    ball: instance.ball,
    types: types[0] === types[1] ? [types[0]] : [...types],
    hp: currentHp(data, instance),
    maxHp: maxHpOf(data, instance),
    status: instance.status,
    statStages: { ...volatile.stages },
    confused: volatile.confusion > 0,
    ...((volatile.substituteHp ?? 0) > 0 ? { substitute: true } : {}),
    experience: instance.experience,
    moves: battleMoves(data, state, side).map((slot, index) => ({
      move: slot.move,
      pp: slot.pp,
      maxPp: slot.maxPp,
      disabled: moveDisabled(data, state, side, index),
    })),
    ...ghostView(state, side),
  };
}

/** DoGhostBattle: o apelido vira GHOST e o pic é o do Fantasma até a Silph Scope revelar quem é. */
function ghostView(state: AnyBattleState, side: BattlerId): Partial<BattlerViewOf<BattlerId>> {
  const ghost = state.kind === undefined && side === "foe" ? state.ghost : undefined;
  if (!ghost) return {};
  // UpdateNickInHealthbox: o Fantasma não mostra gênero
  return ghost === "hidden" ? { ghost, name: GHOST_NAME, gender: "genderless" } : { ghost };
}

export const GHOST_NAME = "Fantasma";

function moveDisabled(data: BattleDataSource, state: AnyBattleState, side: BattlerId, index: number): boolean {
  const locked = lockedMoveOf(state, side);
  if (locked) return locked.slot !== index;
  return moveRestriction(data, state, side, index) !== null;
}

export function buildView(data: BattleDataSource, state: BattleState): BattleView {
  const view: BattleView = {
    turn: state.turn + 1,
    player: battlerView(data, state, "player"),
    foe: battlerView(data, state, "foe"),
    party: state.party.map((instance, partyIndex) => {
      const hp = currentHp(data, instance);
      return {
        partyIndex,
        species: instance.species,
        name: displayName(data, instance),
        level: instance.level,
        hp,
        maxHp: maxHpOf(data, instance),
        status: instance.status,
        active: partyIndex === state.active,
        fainted: hp === 0,
      };
    }),
    weather: state.weather?.kind ?? null,
    bag: { ...state.bag },
    awaiting: state.awaiting,
  };
  const pending = state.pendingMoves[0];
  if (pending) view.pendingMoveLearn = { partyIndex: pending.partyIndex, move: pending.move, known: state.party[pending.partyIndex]!.moves.map((slot) => slot.move) };
  if (state.safari) view.safari = { balls: state.safari.balls, ...(state.safari.pokeblocks ? { pokeblocks: structuredClone(state.safari.pokeblocks) } : {}) };
  if (state.frontier === "pike" || state.frontier === "pyramid") view.frontier = state.frontier;
  if (state.pyramid) view.battleBag = state.pyramid.open ? "open" : "50";
  if (state.raid) view.raid = { id: state.raid.id, bars: state.raid.bars };
  return view;
}
