import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";
import { facingBetween, fixTrainerFacing, getVar, objectPosition, pauseScript, pushScriptText, type Outcome, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { formatTowerTime, startTimer, stopTimer, towerTimeParts, towerTimer, TRAINER_TOWER_MAX_TIME, type TowerClock, type TowerMon } from "../trainerTower.js";
import type { World, WorldMap, WorldObject } from "../world.js";
import type { FrontierBattle } from "./frontier.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";

/** O Trainer Hill (trainer_hill.c): a corrida contra o tempo pelos quatro andares, em quatro modos, até o dono no terraço. */

const FLOORS = ["MAP_TRAINER_HILL_1F", "MAP_TRAINER_HILL_2F", "MAP_TRAINER_HILL_3F", "MAP_TRAINER_HILL_4F"];
const INSIDE = new Set([...FLOORS, "MAP_TRAINER_HILL_ROOF", "MAP_TRAINER_HILL_ENTRANCE"]);
const TRAINERS_PER_FLOOR = 2;
const ALL_TRAINERS = 0xff;
const HILL_MODES = 4;
const MODE_EXPERT = 3;
const TRAINER_SCRIPT = "TrainerHill_EventScript_TrainerBattle";
const TRAINER_HILL_OTID = 0x10000000;
/** sTrainerPartySlots: os três Pokémon de cada um, dos seis que ele tem na tabela. */
const PARTY_SLOTS = [[0, 1, 2], [3, 4, 5]];
/** GetPrizeItemId: até quantos minutos vale cada prêmio da lista; depois disso, o último. */
const PRIZE_MINUTES = [12, 13, 14, 16, 18];
/** TRAINER_HILL_PLAYER_STATUS_* */
const STATUS = { LOST: 0, NORMAL: 2 } as const;

interface HillMon {
  species: number;
  item: string | null;
  moves: string[];
  evs: number[];
  ivs: number[];
  abilityNum: number;
  personality: number;
  friendship: number;
}

interface HillTrainer {
  name: string;
  facilityClass: string;
  x: number;
  y: number;
  movement: string;
  sight: number;
  /** speechBefore, speechWin, speechLose e speechAfter. */
  speech: [before: string, win: string, lose: string, after: string];
  mons: HillMon[];
}

interface HillData {
  /** sPrizeListSets */
  prizes: string[][][];
  /** Os quatro andares de cada modo; cells são as 16 linhas depois das cinco que todo andar tem. */
  modes: { trainerNums: [number, number]; trainers: HillTrainer[]; cells: number[] }[][];
}

/** gSaveBlock1Ptr->trainerHill e trainerHillTimes. */
export interface TrainerHillState extends TowerClock {
  mode: number;
  bestTime: number;
  spokeToOwner: boolean;
  checkedFinalTime: boolean;
  receivedPrize: boolean;
  hasLost: boolean;
  /** frontier.savedGame: já salvou antes da primeira visita. */
  saved: boolean;
  /** frontier.trainerFlags: um bit por treinador, de baixo para cima. */
  beaten: number;
  /** O melhor tempo de cada modo, em quadros. */
  times: number[];
}

/** A batalha do andar: um treinador, ou os dois que viram o jogador ao mesmo tempo. */
export type HillBattle = Omit<FrontierBattle, "facility">;

let data: HillData | undefined;

export function hillData(): HillData {
  data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "hoenn", "trainer-hill.json"), "utf8")) as HillData;
  return data;
}

/** ResetTrainerHillResults */
export function hillState(state: CampaignState): TrainerHillState {
  return (state.trainerHill ??= { mode: 0, timer: 0, bestTime: 0, spokeToOwner: false, checkedFinalTime: false, receivedPrize: false, hasLost: false, saved: false, beaten: 0, times: Array<number>(HILL_MODES).fill(TRAINER_TOWER_MAX_TIME) });
}

/** InTrainerHillChallenge */
export const inHillChallenge = (state: CampaignState): boolean => Boolean(Number(getVar(state, "VAR_TRAINER_HILL_IS_ACTIVE"))) && !hillState(state).spokeToOwner && INSIDE.has(state.map);

const modeFloors = (state: CampaignState) => hillData().modes[hillState(state).mode]!;
const slotOf = (id: string | number): number => Number(String(id).replace(/^obj/, "")) - 1;
const bitOf = (map: string, slot: number): number => 1 << (FLOORS.indexOf(map) * TRAINERS_PER_FLOOR + slot);
const trainerOf = (state: CampaignState, slot: number): HillTrainer => modeFloors(state)[FLOORS.indexOf(state.map)]!.trainers[slot]!;

/** GenerateTrainerHillFloorLayout e LoadTrainerHillObjectEventTemplates. */
function floorMap(base: WorldMap, mode: number, floor: number): WorldMap {
  const { cells, trainers } = hillData().modes[mode]![floor]!;
  const image = (layer: string) => "assets/hoenn/frontier/trainer-hill-" + mode + "-" + floor + "-" + layer + ".png";
  return {
    ...base,
    below: image("below"),
    above: image("above"),
    cells: [...base.cells.slice(0, base.cells.length - cells.length), ...cells],
    objects: trainers.map(({ facilityClass, x, y, movement, sight }, slot): WorldObject => ({
      id: "obj" + (slot + 1),
      gfx: frontierData().classes[facilityClass]!.gfx!,
      x,
      y,
      elevation: 3,
      movement,
      script: TRAINER_SCRIPT,
      flag: null,
      trainerType: "TRAINER_TYPE_NORMAL",
      sight: String(sight),
      rangeX: 1,
      rangeY: 1,
    })),
  };
}

const built = new WeakMap<WorldMap, WorldMap[]>();

/** O mundo de Hoenn com os andares do modo que este jogador escolheu. */
export function withTrainerHill(world: World, state: CampaignState): World {
  if (world.region !== "hoenn") return world;
  // os andares da Battle Pyramid também são montados na hora: um spread os congelaria
  const maps = Object.defineProperties({}, Object.getOwnPropertyDescriptors(world.maps)) as World["maps"];
  FLOORS.forEach((id, floor) => {
    const base = world.maps[id]!;
    if (!built.has(base)) built.set(base, []);
    const modes = built.get(base)!;
    Object.defineProperty(maps, id, { enumerable: true, get: () => (modes[state.trainerHill?.mode ?? 0] ??= floorMap(base, state.trainerHill?.mode ?? 0, floor)) });
  });
  return { ...world, maps };
}

/** GetHillTrainerFlag: undefined quando não é um treinador do Trainer Hill. */
export function hillTrainerBeaten(state: CampaignState, object: Pick<WorldObject, "id">): boolean | undefined {
  if (!FLOORS.includes(state.map)) return undefined;
  return !inHillChallenge(state) || Boolean(hillState(state).beaten & bitOf(state.map, slotOf(object.id)));
}

/** CreateNPCTrainerHillParty: os Pokémon da tabela, no nível mais alto da equipe do jogador. */
const partyOf = (trainer: HillTrainer, slot: number): TowerMon[] =>
  PARTY_SLOTS[slot]!.map((index) => {
    const { item, ...mon } = trainer.mons[index]!;
    return { ...mon, heldItem: item, otId: TRAINER_HILL_OTID, nickname: "" };
  });

/** Põe o treinador na batalha e o marca como vencido, que no jogo já acontece no começo dela (SetHillTrainerFlag). */
function enterBattle(state: CampaignState, battle: HillBattle, slot: number): HillBattle {
  const trainer = trainerOf(state, slot);
  const { trainerClass, pic } = frontierData().classes[trainer.facilityClass]!;
  hillState(state).beaten |= bitOf(state.map, slot);
  return {
    ...battle,
    foes: [...battle.foes, { name: trainer.name, trainerClass, pic, party: partyOf(trainer, slot) }],
    playerWon: [...battle.playerWon, frontierSpeech(trainer.speech[2])],
    playerLost: [...battle.playerLost, frontierSpeech(trainer.speech[1])],
  };
}

/** TRAINER_BATTLE_HILL (BattleSetup_ConfigureTrainerBattle e BattleSetup_StartTrainerBattle). */
async function trainerBattle({ host, state, run }: EmeraldContext): Promise<Outcome> {
  const slot = slotOf(getVar(state, "VAR_LAST_TALKED"));
  const object = host.world.maps[state.map]!.objects.find((entry) => slotOf(entry.id) === slot)!;
  const position = objectPosition(state, object);
  state.session.objects[object.id] = { ...position, facing: facingBetween(position, state.player) };
  if (hillTrainerBeaten(state, object)) return "next";
  fixTrainerFacing(state, object.id);
  pushScriptText(host, frontierSpeech(trainerOf(state, slot).speech[0]));
  // GetHighestLevelInPlayerParty
  const level = Math.max(1, ...(await host.party()).filter((member) => !member.egg).map((member) => member.level));
  return pauseScript(host, run, { kind: "battle", trainer: "TRAINER_HILL", early: false, tower: true, hill: enterBattle(state, { level, foes: [], playerWon: [], playerLost: [] }, slot) });
}

/** BATTLE_TYPE_TWO_OPPONENTS: o segundo treinador que viu o jogador entra na mesma batalha. */
export function joinHillBattle({ state }: ScriptHost, object: WorldObject): string | undefined {
  const pause = state.script?.pause;
  if (pause?.kind !== "battle" || !pause.hill) return undefined;
  const slot = slotOf(object.id);
  pause.hill = enterBattle(state, pause.hill, slot);
  return frontierSpeech(trainerOf(state, slot).speech[0]);
}

/** GetPrizeItemId: a lista sai dos números dos treinadores do modo (o Expert soma 1), e o lugar nela, do tempo da subida. */
export function hillPrize(mode: number, timer: number): string {
  const { modes, prizes } = hillData();
  const numbers = modes[mode]!.flatMap((floor) => floor.trainerNums);
  const lists = prizes[Math.floor(numbers.reduce((sum, value) => sum + value, 0) / 256) % prizes.length]!;
  const list = numbers.reduce((bits, value) => bits ^ (value & 0x1f), 0) % lists.length;
  const place = PRIZE_MINUTES.findIndex((limit) => towerTimeParts(timer).minutes < limit);
  return lists[(list + Number(mode === MODE_EXPERT)) % lists.length]!.at(place)!;
}

/** O tempo nos STR_VAR_1 a 3 de "{STR_VAR_1} min {STR_VAR_2},{STR_VAR_3} s". */
export function timeStrings(frames: number): Record<"STR_VAR_1" | "STR_VAR_2" | "STR_VAR_3", string> {
  const { minutes, seconds, centiseconds } = towerTimeParts(frames);
  return { STR_VAR_1: String(minutes), STR_VAR_2: String(seconds), STR_VAR_3: String(centiseconds).padStart(2, "0") };
}

export const TRAINER_HILL_PART: EmeraldPart = {
  async command(context, op, args) {
    const { host, state, run, collectText } = context;
    if (op === "trainerbattle" && args[0] === "TRAINER_BATTLE_HILL") return trainerBattle(context);
    if (!op.startsWith("trainerhill_")) return undefined;
    const hill = hillState(state);
    const now = host.clock?.() ?? Date.now();
    const result = (value: number | boolean) => {
      state.vars.VAR_RESULT = Number(value);
      return "next" as const;
    };
    switch (op) {
      case "trainerhill_setmode":
        hill.mode = Number(getVar(state, args[0]!));
        hill.bestTime = hill.times[hill.mode]!;
        return "next";
      case "trainerhill_start":
        Object.assign(hill, { timer: 0, spokeToOwner: false, checkedFinalTime: false, receivedPrize: false, beaten: 0 });
        delete hill.startFrame;
        startTimer(hill, now);
        state.vars.SLIDEDEX_BATTLE_OUTCOME = 0;
        return "next";
      case "trainerhill_resumetimer":
        if (hill.spokeToOwner) return "next";
        if (towerTimer(hill, now) >= TRAINER_TOWER_MAX_TIME) stopTimer(hill, now);
        else startTimer(hill, now);
        return "next";
      case "trainerhill_gettime":
        Object.assign(state.strVars, timeStrings(towerTimer(hill, now)));
        return "next";
      case "trainerhill_getownerstate": {
        // GetOwnerState: 0 acabou de chegar, 1 falta o prêmio, 2 já levou tudo; o relógio para
        stopTimer(hill, now);
        const seen = hill.spokeToOwner;
        hill.spokeToOwner = true;
        return result(Number(seen) + Number(hill.receivedPrize && hill.checkedFinalTime));
      }
      case "trainerhill_giveprize": {
        if (hill.receivedPrize) return result(2);
        const item = "ITEM_" + hillPrize(hill.mode, hill.timer).toUpperCase().replace(/-/g, "_");
        if (!(await host.addItem(item, 1))) return result(1);
        state.strVars.STR_VAR_2 = host.itemName(item);
        hill.receivedPrize = true;
        return result(0);
      }
      case "trainerhill_finaltime": {
        // CheckFinalTime: 0 recorde novo, 1 não bateu, 2 já conferido
        if (hill.checkedFinalTime) return result(2);
        hill.checkedFinalTime = true;
        if (collectText) pushScriptText(host, "⏱️ Tempo da subida: " + formatTowerTime(hill.timer) + ".");
        if (hill.bestTime <= hill.timer) return result(1);
        hill.bestTime = hill.times[hill.mode] = hill.timer;
        return result(0);
      }
      case "trainerhill_lost":
        hill.hasLost = true;
        return "next";
      case "trainerhill_getstatus": {
        const { hasLost } = hill;
        hill.hasLost = false;
        return result(hasLost ? STATUS.LOST : STATUS.NORMAL);
      }
      case "trainerhill_getwon":
        return result(!hill.hasLost);
      case "trainerhill_inchallenge":
        return result(inHillChallenge(state));
      case "trainerhill_allfloorsused":
        return result(true);
      case "trainerhill_getusingereader":
        return result(false);
      case "trainerhill_settrainerflags":
        hill.beaten = ALL_TRAINERS;
        return "next";
      case "trainerhill_getsaved":
        return result(hill.saved);
      case "trainerhill_setsaved":
      case "trainerhill_clearsaved":
        hill.saved = op === "trainerhill_setsaved";
        return "next";
      case "trainerhill_postbattletext":
        pushScriptText(host, frontierSpeech(trainerOf(state, slotOf(getVar(state, "VAR_LAST_TALKED"))).speech[3]));
        return "next";
      default:
        return undefined;
    }
  },

  async special({ host, run, collectText }, name) {
    if (name !== "ShowTrainerHillRecords") return undefined;
    return collectText ? pauseScript(host, run, { kind: "hill-records" }) : "next";
  },
};
