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

/** roamer.c do Emerald: as rotas do Latias ou do Latios, da mesma forma. */
export const HOENN_ROAMER_LOCATIONS: readonly (readonly string[])[] = [
  [110, 111, 117, 118, 134], [111, 110, 117, 118], [117, 111, 110, 118], [118, 117, 110, 111, 119, 123], [119, 118, 120], [120, 119, 121], [121, 120, 122, 123], [122, 121, 123], [123, 122, 118], [124, 121, 125, 126],
  [125, 124, 127], [126, 124, 127], [127, 125, 126, 128], [128, 127, 129], [129, 128, 130], [130, 129, 131], [131, 130, 132], [132, 131, 133], [133, 132, 134], [134, 133, 110],
].map((set) => set.map((route) => "MAP_ROUTE" + route));
export const HOENN_ROAMER_LEVEL = 40;

/** As linhas do jogo do save e NUM_LOCATIONS_PER_SET: 7 posições no FireRed e 6 no Emerald, as vazias são MAP_UNDEFINED. */
const routes = (state: CampaignState) => (state.region ? { sets: HOENN_ROAMER_LOCATIONS, size: 6 } : { sets: ROAMER_LOCATIONS, size: 7 });
type Routes = ReturnType<typeof routes>;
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
  const { sets } = routes(state);
  const map = sets[randomCall(rng) % sets.length]![0]!;
  state.roamer = { pokemon, active: true, map, history: [] };
}

/** UpdateLocationHistoryForRoamer: os três últimos mapas em que o jogador entrou. */
function updateHistory(roamer: RoamerState, map: string): void {
  roamer.history = [map, ...roamer.history].slice(0, 3);
}

/** RoamerMoveToOtherLocationSet: vai para o começo de outra linha. */
function moveToOtherLocationSet(roamer: RoamerState, rng: Rng, { sets }: Routes): void {
  if (!roamer.active) return;
  for (;;) {
    const map = sets[randomCall(rng) % sets.length]![0]!;
    if (map !== roamer.map) {
      roamer.map = map;
      return;
    }
  }
}

/** RoamerMove: 1 em 16 de pular para outra linha; senão um vizinho da linha atual que não seja de onde o jogador veio há dois mapas. */
function roamerMove(roamer: RoamerState, rng: Rng, where: Routes): void {
  if (randomCall(rng) % 16 === 0) return moveToOtherLocationSet(roamer, rng, where);
  if (!roamer.active) return;
  const set = where.sets.find((entry) => entry[0] === roamer.map);
  if (!set) return;
  for (;;) {
    const map = set[(randomCall(rng) % (where.size - 1)) + 1];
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
  if (connection) roamerMove(roamer, rng, routes(state));
  else moveToOtherLocationSet(roamer, rng, routes(state));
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
  moveToOtherLocationSet(roamer, rng, routes(state));
  if (outcome & 1) roamer.active = false;
}
