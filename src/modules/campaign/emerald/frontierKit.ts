import assert from "node:assert/strict";
import type { Container } from "../../../core/container.js";
import { lcgRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { currentHpOf, maxHpOf } from "../../../domain/evolution/stats.js";
import { abilityOf } from "../../../domain/pokemon/stats.js";
import { towerPokemon } from "../../battle/npcBattle.js";
import { GameData } from "../../gamedata/GameData.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { answerScript, startScript, type ScriptHost } from "../script.js";
import { newGame, type CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { loadWorld } from "../world.js";
import { withPyramid } from "./pyramid.js";
import { withTrainerHill } from "./trainerHill.js";

/** O jogador dos testes do Battle Frontier, que anda pelos scripts de verdade dos prédios. */
export const world = loadWorld("hoenn");
export const data = await GameData.load();
const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_LOBBY";
const ATTENDANT = "BattleFrontier_BattleTowerLobby_EventScript_SinglesAttendant";

const noStats = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
export const mon = (species: number, level: number, heldItem: string | null = null) => ({ species, level, heldItem, hp: 1, status: null, moves: [{ move: "tackle", pp: 1, ppUps: 0 }], ivs: noStats, evs: noStats }) as unknown as PokemonInstance;

export function host(party = [mon(254, 50, "leftovers"), mon(257, 48), mon(260, 47), mon(150, 40)]): ScriptHost & { heals: number } {
  const state: CampaignState = { ...newGame(), region: "hoenn" };
  const player = {
    heals: 0,
    world: withTrainerHill(withPyramid(world, state), state),
    state,
    playerName: "Ash",
    rivalName: "May",
    female: false,
    rng: lcgRng(0x1234),
    itemName: (constant: string) => constant,
    speciesDex: () => undefined,
    speciesName: (dex: number) => (dex === 150 ? "Mewtwo" : "#" + dex),
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => party.map((data, index) => ({ id: index + 1, dex: data.species, level: data.level, fainted: false, heldItem: data.heldItem })),
    partyPokemon: async () => party.map((data, index) => ({ id: index + 1, data })),
    otId: 0x12345678,
    gameData: data,
    speciesTypes: (dex: number) => data.species(dex)?.types ?? [],
    towerPokemon: (tower: TowerMon, level: number) => towerPokemon({ gameData: data } as unknown as Container, tower, level, "emerald"),
    healedPokemon: (pokemon: PokemonInstance) => ({ ...pokemon, hp: null, status: null, sleepTurns: null, moves: pokemon.moves.map((slot) => ({ ...slot, pp: data.move(slot.move)?.pp ?? slot.pp })) }),
    fieldMon: (pokemon: PokemonInstance) => ({ hp: currentHpOf(data, pokemon), maxHp: maxHpOf(data, pokemon), ability: abilityOf(pokemon, data.species(pokemon.species)!) }),
    caughtSpecies: async () => new Set([150]),
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {
      player.heals++;
    },
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
  return player as unknown as ScriptHost & { heals: number };
}

export const texts = (player: ScriptHost) => player.state.frames.map((frame) => frame.text ?? "").join("\n");
export const pauseOf = (player: ScriptHost) => player.state.script?.pause;

/** Responde a opção pelo nome; falha se ela não está no menu. */
export async function choose(player: ScriptHost, option: string): Promise<void> {
  const pause = pauseOf(player);
  const options = pause?.kind === "choice" ? pause.options : pause?.kind === "yesno" ? (pause.multichoice ? ["Sim", "Não"] : ["Não", "Sim"]) : [];
  assert.ok(options.includes(option), option + " em " + JSON.stringify(pause));
  await answerScript(player, options.indexOf(option), mapEntry);
  await settle(player);
}

export async function enterLobby(player: ScriptHost, lobby = LOBBY): Promise<void> {
  await mapEntry.enterMap(player, lobby, 6, 6, "up");
  await settle(player);
  player.state.frames = [];
}

/** Da atendente até a sala de batalha. */
export async function startChallenge(player: ScriptHost, level = "Nível 50", lobby = LOBBY, attendant = ATTENDANT): Promise<void> {
  await enterLobby(player, lobby);
  await startScript(player, attendant, mapEntry);
  await choose(player, "Desafiar");
  await choose(player, level);
  const pause = pauseOf(player);
  assert.deepEqual(pause, { kind: "party", purpose: "half", frontier: { size: 3, lvl: level === "Nível 50" ? 0 : 1 } });
  player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2,3";
  await answerScript(player, 1, mapEntry);
  await choose(player, "Sim");
  await choose(player, "Sim");
}

export const foe = (player: ScriptHost) => {
  const pause = pauseOf(player);
  assert.ok(pause?.kind === "battle" && pause.frontier, "esperava a batalha: " + JSON.stringify(pause) + " em " + player.state.map);
  return pause.frontier;
};

export async function finish(player: ScriptHost, outcome: number): Promise<void> {
  player.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
  await resumeScript(player);
}
