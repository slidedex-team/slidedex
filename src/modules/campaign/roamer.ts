import { randomCall } from "../../domain/pokemon/rng.js";
import type { PokemonInstance, Rng } from "../../domain/pokemon/types.js";
import type { CampaignState } from "./state.js";

/** roamer.c: sRoamerLocations. Cada linha começa no mapa onde ele está e lista para onde ele pode ir. */
export const ROAMER_LOCATIONS: readonly (readonly string[])[] = [
  ["MAP_ROUTE1", "MAP_ROUTE2", "MAP_ROUTE21_NORTH", "MAP_ROUTE22"],
  ["MAP_ROUTE2", "MAP_ROUTE1", "MAP_ROUTE3", "MAP_ROUTE22"],
  ["MAP_ROUTE3", "MAP_ROUTE2", "MAP_ROUTE4"],
  ["MAP_ROUTE4", "MAP_ROUTE3", "MAP_ROUTE5", "MAP_ROUTE9", "MAP_ROUTE24"],
  ["MAP_ROUTE5", "MAP_ROUTE4", "MAP_ROUTE6", "MAP_ROUTE7", "MAP_ROUTE8", "MAP_ROUTE9", "MAP_ROUTE24"],
  ["MAP_ROUTE6", "MAP_ROUTE5", "MAP_ROUTE7", "MAP_ROUTE8", "MAP_ROUTE11"],
  ["MAP_ROUTE7", "MAP_ROUTE5", "MAP_ROUTE6", "MAP_ROUTE8", "MAP_ROUTE16"],
  ["MAP_ROUTE8", "MAP_ROUTE5", "MAP_ROUTE6", "MAP_ROUTE7", "MAP_ROUTE10", "MAP_ROUTE12"],
  ["MAP_ROUTE9", "MAP_ROUTE4", "MAP_ROUTE5", "MAP_ROUTE10", "MAP_ROUTE24"],
  ["MAP_ROUTE10", "MAP_ROUTE8", "MAP_ROUTE9", "MAP_ROUTE12"],
  ["MAP_ROUTE11", "MAP_ROUTE6", "MAP_ROUTE12"],
  ["MAP_ROUTE12", "MAP_ROUTE10", "MAP_ROUTE11", "MAP_ROUTE13"],
  ["MAP_ROUTE13", "MAP_ROUTE12", "MAP_ROUTE14"],
  ["MAP_ROUTE14", "MAP_ROUTE13", "MAP_ROUTE15"],
  ["MAP_ROUTE15", "MAP_ROUTE14", "MAP_ROUTE18", "MAP_ROUTE19"],
  ["MAP_ROUTE16", "MAP_ROUTE7", "MAP_ROUTE17"],
  ["MAP_ROUTE17", "MAP_ROUTE16", "MAP_ROUTE18"],
  ["MAP_ROUTE18", "MAP_ROUTE15", "MAP_ROUTE17", "MAP_ROUTE19"],
  ["MAP_ROUTE19", "MAP_ROUTE15", "MAP_ROUTE18", "MAP_ROUTE20"],
  ["MAP_ROUTE20", "MAP_ROUTE19", "MAP_ROUTE21_NORTH"],
  ["MAP_ROUTE21_NORTH", "MAP_ROUTE1", "MAP_ROUTE20"],
  ["MAP_ROUTE22", "MAP_ROUTE1", "MAP_ROUTE2", "MAP_ROUTE23"],
  ["MAP_ROUTE23", "MAP_ROUTE22", "MAP_ROUTE2"],
  ["MAP_ROUTE24", "MAP_ROUTE4", "MAP_ROUTE5", "MAP_ROUTE9"],
  ["MAP_ROUTE25", "MAP_ROUTE24", "MAP_ROUTE9"],
];

/** NUM_LOCATIONS_PER_SET: as linhas têm 7 posições, as vazias são MAP_UNDEFINED. */
const LOCATIONS_PER_SET = 7;
export const ROAMER_LEVEL = 50;

/** gSaveBlock1Ptr->roamer, mais o sRoamerLocation e o sLocationHistory (que no jogo ficam na EWRAM). */
export interface RoamerState {
  pokemon: PokemonInstance;
  active: boolean;
  map: string;
  history: string[];
}

/** GetRoamerSpecies: Entei com Bulbasaur, Suicune com Charmander e Raikou com Squirtle (VAR_STARTER_MON). */
export function roamerSpeciesName(starter: number): string {
  return starter === 0 ? "SPECIES_ENTEI" : starter === 2 ? "SPECIES_SUICUNE" : "SPECIES_RAIKOU";
}

/** CreateInitialRoamerMon: o Pokémon já criado (nível 50) começa no primeiro mapa de uma linha sorteada. */
export function initRoamer(state: CampaignState, pokemon: PokemonInstance, rng: Rng): void {
  const map = ROAMER_LOCATIONS[randomCall(rng) % ROAMER_LOCATIONS.length]![0]!;
  state.roamer = { pokemon, active: true, map, history: [] };
}

/** UpdateLocationHistoryForRoamer: os três últimos mapas em que o jogador entrou. */
function updateHistory(roamer: RoamerState, map: string): void {
  roamer.history = [map, ...roamer.history].slice(0, 3);
}

/** RoamerMoveToOtherLocationSet: vai para o começo de outra linha. */
function moveToOtherLocationSet(roamer: RoamerState, rng: Rng): void {
  if (!roamer.active) return;
  for (;;) {
    const map = ROAMER_LOCATIONS[randomCall(rng) % ROAMER_LOCATIONS.length]![0]!;
    if (map !== roamer.map) {
      roamer.map = map;
      return;
    }
  }
}

/** RoamerMove: 1 em 16 de pular para outra linha; senão um vizinho da linha atual que não seja de onde o jogador veio há dois mapas. */
function roamerMove(roamer: RoamerState, rng: Rng): void {
  if (randomCall(rng) % 16 === 0) return moveToOtherLocationSet(roamer, rng);
  if (!roamer.active) return;
  const set = ROAMER_LOCATIONS.find((entry) => entry[0] === roamer.map);
  if (!set) return;
  for (;;) {
    const map = set[(randomCall(rng) % (LOCATIONS_PER_SET - 1)) + 1];
    if (map !== undefined && roamer.history[2] !== map) {
      roamer.map = map;
      return;
    }
  }
}

/**
 * overworld.c: andando para o mapa vizinho (LoadMapFromCameraTransition) ele dá um passo pela linha (RoamerMove);
 * por warp, porta, Fly ou desmaio (LoadMapFromWarp) ele pula para outra linha.
 */
export function roamerOnMapChange(state: CampaignState, connection: boolean, rng: Rng): void {
  const roamer = state.roamer;
  if (!roamer) return;
  updateHistory(roamer, state.map);
  if (connection) roamerMove(roamer, rng);
  else moveToOtherLocationSet(roamer, rng);
}

/** TryStartRoamerEncounter: ele está neste mapa e 1 em 4. */
export function tryRoamerEncounter(state: CampaignState, rng: Rng): boolean {
  const roamer = state.roamer;
  return Boolean(roamer?.active && roamer.map === state.map && randomCall(rng) % 4 === 0);
}

/**
 * UpdateRoamerHPStatus + SetRoamerInactive: o HP e o status ficam como a batalha terminou e ele muda de linha.
 * Vencido ou capturado (gBattleOutcome & B_OUTCOME_WON, como no FireRed 1.0) ele some de vez.
 */
export function roamerAfterBattle(state: CampaignState, outcome: number, foe: { hp: number; status: PokemonInstance["status"]; sleepTurns?: number | null } | undefined, rng: Rng): void {
  const roamer = state.roamer;
  if (!roamer) return;
  if (foe) roamer.pokemon = { ...roamer.pokemon, hp: foe.hp, status: foe.status, sleepTurns: foe.sleepTurns ?? null };
  moveToOtherLocationSet(roamer, rng);
  if (outcome & 1) roamer.active = false;
}
