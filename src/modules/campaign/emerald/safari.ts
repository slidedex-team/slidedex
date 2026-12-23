import { flavorRelation } from "../../../domain/battle/held-items.js";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { NATURES, type Nature } from "../../../domain/stats.js";
import { random16 } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { CampaignState, Facing } from "../state.js";

/** safari_zone.c do Emerald: os 500 passos e os comedouros de Pokéblock. Sem importar o motor, que usa este arquivo. */

/** NUM_POKEBLOCK_FEEDERS e o stepCounter de cada um. */
const FEEDERS = 10;
const FEEDER_STEPS = 100;
/** MAP_OFFSET: as coordenadas do save contam a borda do mapa, e um comedouro vazio fica em 0,0. */
const MAP_OFFSET = 7;

/** Os passos de um jogo Safari: 500 em Hoenn, 600 em Kanto. */
export const safariSteps = (state: Pick<CampaignState, "region">): number => (state.region ? 500 : 600);

const front = ({ x, y, facing }: { x: number; y: number; facing: Facing }) => ({ x: x + (facing === "left" ? -1 : facing === "right" ? 1 : 0), y: y + (facing === "up" ? -1 : facing === "down" ? 1 : 0) });

/** GetPokeblockFeederInFront: o Pokéblock do comedouro da frente. */
export function feederInFront(state: CampaignState): Pokeblock | undefined {
  const { x, y } = front(state.player);
  return state.feeders?.find((feeder) => feeder && feeder.map === state.map && feeder.x === x && feeder.y === y)?.block;
}

/** SafariZoneActivatePokeblockFeeder: no primeiro espaço livre dos 10. */
export function fillFeeder(state: CampaignState, block: Pokeblock): void {
  const feeders = (state.feeders ??= []);
  const free = Array.from({ length: FEEDERS }, (_, index) => index).find((index) => !feeders[index]);
  if (free === undefined) return;
  while (feeders.length < free) feeders.push(null);
  feeders[free] = { map: state.map, ...front(state.player), steps: FEEDER_STEPS, block };
}

/** DecrementFeederStepCounters */
export function stepFeeders(state: CampaignState, steps: number): void {
  if (!state.feeders) return;
  state.feeders = state.feeders.map((feeder) => (feeder && feeder.steps > steps ? { ...feeder, steps: feeder.steps - steps } : null));
  if (!state.feeders.some(Boolean)) delete state.feeders;
}

/**
 * GetPokeblockFeederWithinRange: um comedouro a até 5 blocos. O jogo guarda a distância do comedouro em cima da posição
 * do jogador e segue a conta com ela, então com vários no mesmo mapa só o primeiro mede a distância certa.
 */
export function activeFeeder(state: CampaignState): Pokeblock | undefined {
  let [x, y] = [state.player.x + MAP_OFFSET, state.player.y + MAP_OFFSET];
  for (const feeder of state.feeders ?? []) {
    if (!feeder || feeder.map !== state.map) continue;
    x = Math.abs(x - feeder.x - MAP_OFFSET);
    y = Math.abs(y - feeder.y - MAP_OFFSET);
    if (x + y <= 5) return feeder.block;
  }
  return undefined;
}

const FLAVORS = ["spicy", "dry", "sweet", "bitter", "sour"] as const;

/** PickWildMonNature no jogo Safari: 80% das vezes, perto de um comedouro, uma natureza que gosta do Pokéblock dele. */
export function feederNature(state: CampaignState, rng: Rng): Nature | undefined {
  if (random16(rng) % 100 >= 80) return undefined;
  const block = activeFeeder(state);
  if (!block) return undefined;
  const natures = [...NATURES];
  for (let i = 0; i < natures.length - 1; i++)
    for (let j = i + 1; j < natures.length; j++) if (random16(rng) & 1) [natures[i], natures[j]] = [natures[j]!, natures[i]!];
  return natures.find((nature) => FLAVORS.reduce((gain, flavor) => gain + block[flavor] * flavorRelation(nature, flavor), 0) > 0);
}
