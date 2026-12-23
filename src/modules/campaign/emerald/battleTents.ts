import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { getVar, pauseScript, scriptValue, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { drawRentals, FACTORY_PARTY_SIZE, rental, rentalMon } from "./factory.js";
import { facilityOf, frontierState, rentalTeam, type FrontierBattle } from "./frontier.js";
import { frontierData, frontierSpeech, type FacilityMon, type TentData } from "./frontierData.js";
import { FRONTIER_LVL, friendshipFor, personalityFor, spreadEvs } from "./frontierParty.js";
import type { EmeraldPart } from "./parts.js";

/**
 * As Battle Tents (battle_tent.c e SetNextBattleTentOpponent, FillTentTrainerParty e FillFactoryTentTrainerParty do
 * battle_tower.c): três batalhas com as regras de um prédio do Battle Frontier. Em Slateport as da Factory, em Verdanturf
 * as do Palace e em Fallarbor as da Arena; o desafio usa o mesmo state.frontier, no nível FRONTIER_LVL_TENT.
 */

export type Tent = "slateport" | "verdanturf" | "fallarbor";

export const TENT_MIN_LEVEL = 30;
export const TENT_STAGES_PER_CHALLENGE = 3;
/** GenerateOpponentMons: em Slateport só entra quem tem mais de oito Pokémon para sortear. */
const MIN_FACTORY_SET = 8;
/** VAR_FRONTIER_FACILITY e SPECIAL_BATTLE_* de cada tenda. */
const TENT_OF: Record<number, Tent> = { 2: "verdanturf", 3: "fallarbor", 4: "slateport" };
const SPECIAL_BATTLES: Record<number, "palace" | "arena" | "factory"> = { 4: "palace", 5: "arena", 6: "factory" };

/** sSlateportTentRewards, sVerdanturfTentRewards e sFallarborTentRewards. */
const PRIZES: Record<Tent, string[]> = { slateport: ["ITEM_FULL_HEAL"], verdanturf: ["ITEM_NEST_BALL"], fallarbor: ["ITEM_HYPER_POTION"] };

export const inTent = (state: CampaignState): boolean => state.frontier?.lvl === FRONTIER_LVL.TENT;

/** SetTentPtrsGetLevel: gFacilityTrainers e gFacilityTrainerMons da tenda. */
const tentOf = (state: CampaignState): TentData => frontierData().tents[TENT_OF[facilityOf(state)]!];

/** gFacilityTrainerMons: a tabela de onde saem os alugados. */
export const facilityMons = (state: CampaignState): readonly FacilityMon[] => (inTent(state) ? tentOf(state).mons : frontierData().mons);

const trainerOf = (state: CampaignState) => tentOf(state).trainers[frontierState(state).opponent]!;

function setOpponentGfx(state: CampaignState): void {
  state.vars.VAR_OBJ_GFX_ID_0 = frontierData().classes[trainerOf(state).facilityClass]?.gfx ?? "OBJ_EVENT_GFX_BOY_1";
}

/** Um treinador da tenda que ainda não apareceu neste desafio. */
function drawTrainer(rng: Rng, state: CampaignState): number {
  const { battle, trainers } = frontierState(state);
  let id: number;
  do id = randomCall(rng) % tentOf(state).trainers.length;
  while (trainers.slice(0, battle).includes(id));
  return id;
}

function setOpponent(state: CampaignState, id: number): void {
  const frontier = frontierState(state);
  frontier.opponent = id;
  if (frontier.battle + 1 < TENT_STAGES_PER_CHALLENGE) frontier.trainers[frontier.battle] = id;
}

/** GenerateOpponentMons: o próximo de Slateport e os três dele, sem as espécies que o jogador tem ou viu por último. */
function generateOpponent(rng: Rng, state: CampaignState): void {
  const frontier = frontierState(state);
  const { mons, trainers } = tentOf(state);
  const setOf = (trainer: number) => frontierData().monSets[trainers[trainer]!.set]!;
  let id: number;
  do id = drawTrainer(rng, state);
  while (setOf(id).length <= MIN_FACTORY_SET);
  setOpponent(state, id);
  const set = setOf(id);
  const rentals = frontier.rentals ?? [];
  const ids: number[] = [];
  while (ids.length < FACTORY_PARTY_SIZE) {
    const drawn = set[randomCall(rng) % set.length]!;
    const { species, item } = mons[drawn]!;
    if (rentals.some((other) => mons[other.id]!.species === species)) continue;
    if (ids.some((other) => mons[other]!.species === species || (item && mons[other]!.item === item))) continue;
    ids.push(drawn);
  }
  frontier.nextFoes = ids;
}

/** FillTentTrainerParty_: três do conjunto do treinador, sem repetir espécie nem item, com os IVs zerados. */
function tentParty(rng: Rng, state: CampaignState): TowerMon[] {
  const { mons } = tentOf(state);
  const set = frontierData().monSets[trainerOf(state).set]!;
  const otId = rng.next32() >>> 0;
  const party: TowerMon[] = [];
  while (party.length < FACTORY_PARTY_SIZE) {
    const mon = mons[set[randomCall(rng) % set.length]!]!;
    if (party.some((other) => other.species === mon.species || (other.heldItem !== null && other.heldItem === mon.item))) continue;
    const personality = personalityFor(rng, (value) => value % 25 === mon.nature);
    party.push({ species: mon.species, heldItem: mon.item, moves: mon.moves, evs: spreadEvs(mon.evs), ivs: [0, 0, 0, 0, 0, 0], abilityNum: personality & 1, personality, otId, nickname: "", friendship: friendshipFor(mon.moves) });
  }
  return party;
}

/** DoSpecialTrainerBattle: em Slateport todos no nível 30; nas outras, no nível mais alto da equipe do jogador, no mínimo 30. */
export function tentBattle(host: ScriptHost, facility: "palace" | "arena" | "factory"): FrontierBattle {
  const { state } = host;
  const frontier = frontierState(state);
  const rng = host.rng ?? cryptoRng;
  const { name, facilityClass, speech } = trainerOf(state);
  const { trainerClass, pic } = frontierData().classes[facilityClass]!;
  const factory = facility === "factory";
  let party: TowerMon[];
  if (factory) {
    frontier.lastFoes = (frontier.nextFoes ?? []).map((id) => rental(rng, id, 0, tentOf(state).mons));
    party = frontier.lastFoes.map((foe) => rentalMon(foe, host.otId ?? 0, tentOf(state).mons));
  } else party = tentParty(rng, state);
  return {
    facility,
    // GetAiScriptsInBattleFactory: em Slateport o adversário joga sem pensar
    ...(factory ? { aiFlags: [] } : {}),
    level: factory ? TENT_MIN_LEVEL : Math.max(TENT_MIN_LEVEL, ...(frontier.team ?? []).map((mon) => mon.level)),
    foes: [{ name, trainerClass, pic, party }],
    playerWon: [frontierSpeech(speech[2])],
    playerLost: [frontierSpeech(speech[1])],
  };
}

/** Os comandos que o Battle Frontier também tem, com as tabelas da tenda. */
const SHARED = new Set(["tower_setopponent", "factory_setopponentgfx", "factory_resethelditems", "factory_setparties"]);

export const TENT_PART: EmeraldPart = {
  async command({ host, state, run }, op, args) {
    const rng = host.rng ?? cryptoRng;
    if (SHARED.has(op)) {
      if (!inTent(state)) return undefined;
      const frontier = frontierState(state);
      if (op === "tower_setopponent") setOpponent(state, drawTrainer(rng, state));
      if (op === "tower_setopponent" || op === "factory_setopponentgfx") setOpponentGfx(state);
      else if (op === "factory_resethelditems") frontier.team?.forEach((mon, index) => (mon.heldItem = tentOf(state).mons[frontier.rentals![index]!.id]!.item));
      else frontier.team = rentalTeam(host, (frontier.rentals ?? []).slice(0, FACTORY_PARTY_SIZE));
      return "next";
    }
    if (op === "battletent_getopponentintro") {
      state.strVars.gStringVar4 = frontierSpeech(trainerOf(state).speech[0]);
      return "next";
    }
    const [, name, action] = /^(slateport|verdanturf|fallarbor)tent_(\w+)$/.exec(op) ?? [];
    if (!name) return undefined;
    const tent = name as Tent;
    const frontier = frontierState(state);
    const prizes = (frontier.tentPrizes ??= {});
    switch (action) {
      case "init":
        Object.assign(frontier, { status: 0, battle: 0, paused: false });
        state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
        return "next";
      case "getprize":
        state.vars.VAR_RESULT = prizes[tent] ?? 0;
        return "next";
      case "setrandomprize":
        prizes[tent] = PRIZES[tent][randomCall(rng) % PRIZES[tent].length]!;
        return "next";
      case "giveprize": {
        const prize = prizes[tent];
        const given = prize !== undefined && (await host.addItem(prize, 1));
        if (given) {
          state.strVars.STR_VAR_1 = host.itemName(prize);
          delete prizes[tent];
        }
        state.vars.VAR_RESULT = given ? 1 : 0;
        return "next";
      }
      case "save":
        frontier.status = Number(scriptValue(host, args[0]));
        frontier.paused = true;
        state.vars.VAR_TEMP_CHALLENGE_STATUS = 0;
        return "next";
      case "getopponentname":
        state.strVars.STR_VAR_1 = trainerOf(state).name;
        return "next";
      case "generaterentalmons": {
        const { mons } = tentOf(state);
        frontier.rentals = drawRentals(mons, () => randomCall(rng) % mons.length).map((id) => rental(rng, id, 0, mons));
        return "next";
      }
      case "generateopponentmons":
        generateOpponent(rng, state);
        return "next";
      case "rentmons":
        return pauseScript(host, run, { kind: "frontier", screen: "rent", cursor: 0, chosen: [] });
      case "swapmons":
        return pauseScript(host, run, { kind: "frontier", screen: "swap", cursor: 0 });
      default:
        return undefined;
    }
  },

  async special({ host, state, run }, name) {
    if (name !== "DoSpecialTrainerBattle" || !inTent(state) || !state.frontier?.team) return undefined;
    const facility = SPECIAL_BATTLES[Number(getVar(state, "VAR_0x8004"))];
    if (!facility) return undefined;
    return pauseScript(host, run, { kind: "battle", trainer: "FRONTIER", early: false, tower: true, frontier: tentBattle(host, facility) });
  },
};
