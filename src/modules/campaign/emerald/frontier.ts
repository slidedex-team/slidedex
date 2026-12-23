import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import type { FrontierFacility } from "../../../domain/battle/state.js";
import { getVar, halfPartyOf, hasFlag, pauseScript, pushScriptText, scriptText, scriptValue, setFlag, type PartyMember, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { facilityMons, inTent, TENT_MIN_LEVEL, type Tent } from "./battleTents.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import { brainParty, fillTrainerParty, FRONTIER_LVL, FRONTIER_MAX_LEVEL_50, FRONTIER_MAX_LEVEL_OPEN, FRONTIER_MODE, FRONTIER_STAGES_PER_CHALLENGE, frontierLevel, scaledTrainerId, TRAINER_FRONTIER_BRAIN } from "./frontierParty.js";
import { battleStyle, commonType, FACTORY_PARTY_SIZE, factoryAi, initialRentals, nolandRentals, opponentMons, opponentRentals, rentalMon, rentalsFor, type Rental } from "./factory.js";
import { apprenticeMons, apprenticeSpeeches, challengeText, savedApprentice, savedApprentices } from "./apprentice.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";
import { domeFoes, type DomeState } from "./dome.js";
import { noteTowerInterview } from "./interviews.js";
import { inBattlePike, type PikeState } from "./pike.js";
import { pyramidState, type PyramidState } from "./pyramid.js";
import { resetPyramidBag } from "./pyramidBag.js";
import { awardRibbon, countRibbon } from "./ribbons.js";
import { putRecordMixShow } from "./tv.js";
import { saveTowerRecord, towerFriend, towerFriends, type TowerFriend, type TowerRecord } from "./towerFriends.js";
import { partnerFor, type TowerPartner } from "./towerPartners.js";

/**
 * O que os sete prédios do Battle Frontier têm em comum (frontier_util.c, battle_tower.c): o desafio em andamento, as
 * sequências, os Battle Points, os símbolos e os adversários. Os comandos frontier_* e tower_* são os macros de
 * asm/macros/battle_frontier.
 */

/** VAR_FRONTIER_FACILITY, na ordem de FRONTIER_FACILITY_*. */
export const FACILITIES: readonly FrontierFacility[] = ["tower", "dome", "palace", "arena", "factory", "pike", "pyramid"];
const ONE_MODE = new Set([3, 5, 6]);
const TOWER = 0;
const DOME = 1;
const FACTORY = 4;

export const CHALLENGE_STATUS = { SAVING: 1, PAUSED: 2, WON: 3, LOST: 4 } as const;
const BRAIN_STATUS = { NOT_READY: 0, STREAK: 3, STREAK_LONG: 4 } as const;
const MAX_STREAK = 9999;
const MAX_BATTLE_POINTS = 9999;
const BRAIN_POINTS = 10;
const LINK_OPPONENTS_LOADED = 6;
/** SPECIAL_BATTLE_* */
const SPECIAL_BATTLES: Record<number, FrontierFacility> = { 0: "tower", 3: "dome", 4: "palace", 5: "arena", 6: "factory", 7: "pike", 9: "pike", 10: "pyramid" };
const SPECIAL_BATTLE_PIKE_DOUBLE = 9;

/** gSaveBlock2Ptr->frontier. */
export interface FrontierState {
  /** challengeStatus (CHALLENGE_STATUS_*; 0 = fora de um desafio). */
  status: number;
  /** FRONTIER_LVL_* */
  lvl: number;
  /** curChallengeBattleNum */
  battle: number;
  paused: boolean;
  /** selectedPartyMons: os escolhidos na ordem, pelo id. */
  selected: number[];
  /** trainerIds: quem já foi enfrentado neste desafio. */
  trainers: number[];
  /** gTrainerBattleOpponent_A e B. */
  opponent: number;
  opponentB?: number;
  /** Os candidatos na sala dos parceiros do Multi e o escolhido (gPartnerTrainerId), que volta depois de descansar. */
  partners?: (TowerPartner | null)[];
  partner?: TowerPartner;
  /** towerPlayer: o que os outros treinadores recebem deste, e towerRecords: os recebidos. */
  record?: TowerRecord;
  friends?: TowerFriend[];
  /**
   * gPlayerParty durante o desafio: a cópia dos escolhidos que luta (e que na Factory é alugada). A equipe de verdade
   * (gSaveBlock1Ptr->playerParty) não muda, e o LoadPlayerParty do fim joga a cópia fora.
   */
  team?: PokemonInstance[];
  /** <prédio>WinStreaks, <prédio>RecordWinStreaks e winStreakActiveFlags, por "prédio-modo-nível". */
  streaks: Record<string, number>;
  records: Record<string, number>;
  active: string[];
  /** battlePoints (os que dá para gastar) e cardBattlePoints (os do Frontier Pass). */
  points: number;
  cardPoints: number;
  /** battledBrainFlags: "prédio-símbolo" de cada fala de Frontier Brain já ouvida. */
  heard: string[];
  battlesCount: number;
  /** SaveSelectedParty: a equipe como estava ao pausar no meio da Battle Pike. */
  resting?: PokemonInstance[];
  /** pikeTotalStreaks e domeTotalChampionships: quantos desafios já foram até o fim. */
  totals?: Record<string, number>;
  pike?: PikeState;
  dome?: DomeState;
  pyramid?: PyramidState;
  /** Os últimos Pokémon em campo na batalha da Tower, até o SetTowerInterviewData. */
  lastSpecies?: { player?: number; foe?: number };
  /** domeAttempted* e domeHasWon*, pela chave das sequências. */
  domeAttempted?: string[];
  domeWon?: string[];
  /** rentalMons: os seis oferecidos e, depois da escolha, os três do jogador e os três do último adversário. */
  rentals?: Rental[];
  /** gFrontierTempParty: a equipe do próximo adversário da Factory. */
  nextFoes?: number[];
  /** gEnemyParty: a equipe que o adversário da Factory levou para a batalha. */
  lastFoes?: Rental[];
  /** sPerformedRentalSwap, factoryRentsCount e factoryRecordRentsCount. */
  swapped?: boolean;
  swaps?: Record<string, number>;
  recordSwaps?: Record<string, number>;
  /** slateportTentPrize, verdanturfTentPrize e fallarborTentPrize: o prêmio que ainda não coube na mochila. */
  tentPrizes?: Partial<Record<Tent, string>>;
}

/** A batalha que o DoSpecialTrainerBattle monta: as equipes já sorteadas e as falas do fim. */
export interface FrontierBattle {
  facility: FrontierFacility;
  double?: true;
  level: number;
  /** GetAiScriptsInBattleFactory; sem isto, a IA de sempre do Battle Frontier. */
  aiFlags?: string[];
  /** brain: o treinador do jogo (TRAINER_ANABEL...); os outros vêm da tabela do Battle Frontier. */
  foes: { brain?: string; name: string; trainerClass: string; pic: string | null; party: TowerMon[] }[];
  /** BATTLE_TYPE_INGAME_PARTNER: quem luta ao lado do jogador no Multi. */
  partner?: { name: string; trainerClass: string; pic: string | null; party: TowerMon[] };
  /** STRINGID_TRAINER1LOSETEXT e STRINGID_TRAINER1WINTEXT de cada um. */
  playerWon: string[];
  playerLost: string[];
}

export function frontierState(state: CampaignState): FrontierState {
  state.frontier ??= { status: 0, lvl: 0, battle: 0, paused: false, selected: [], trainers: [], opponent: 0, streaks: {}, records: {}, active: [], points: 0, cardPoints: 0, heard: [], battlesCount: 0 };
  return state.frontier;
}

const variable = (state: CampaignState, name: string): number => Number(getVar(state, name)) || 0;
export const facilityOf = (state: CampaignState): number => variable(state, "VAR_FRONTIER_FACILITY");
export const modeOf = (state: CampaignState): number => variable(state, "VAR_FRONTIER_BATTLE_MODE");

export function streakKey(facility: number, mode: number, lvl: number): string {
  return FACILITIES[facility] + "-" + (ONE_MODE.has(facility) ? 0 : mode) + "-" + lvl;
}

export const currentKey = (state: CampaignState): string => streakKey(facilityOf(state), modeOf(state), frontierState(state).lvl);

/** GetCurrentBattleTowerWinStreak(lvlMode, FRONTIER_MODE_SINGLES), que o repórter lê na hora da entrevista. */
export const towerStreak = (state: CampaignState, openLevel: boolean): number => frontierState(state).streaks[streakKey(0, 0, openLevel ? FRONTIER_LVL.OPEN : FRONTIER_LVL.LEVEL_50)] ?? 0;

/** GetCurrentFacilityWinStreak. */
export const winStreak = (state: CampaignState): number => frontierState(state).streaks[currentKey(state)] ?? 0;

/** FLAG_SYS_TOWER_SILVER + prédio * 2 e a de ouro logo depois. */
const symbolFlag = (facility: number, symbol: "SILVER" | "GOLD") => "FLAG_SYS_" + FACILITIES[facility]!.toUpperCase() + "_" + symbol;

export const symbolCount = (state: CampaignState, facility = facilityOf(state)): number =>
  Number(hasFlag(state, symbolFlag(facility, "SILVER"))) + Number(hasFlag(state, symbolFlag(facility, "GOLD")));

/** GetFrontierBrainStatus: 0 ninguém, 1 prata, 2 ouro, 3 e 4 as revanches de quem já tem os dois símbolos; na Pike, `ahead` olha a próxima sala. */
export function brainStatus(state: CampaignState, ahead = 0): number {
  if (modeOf(state) !== FRONTIER_MODE.SINGLES) return BRAIN_STATUS.NOT_READY;
  const facility = facilityOf(state);
  const [silver, gold, every, extra] = frontierData().brains[facility]!.streaks;
  const streak = winStreak(state) + ahead + extra;
  const symbols = symbolCount(state, facility);
  if (symbols < 2) return streak === (symbols ? gold : silver) ? symbols + 1 : BRAIN_STATUS.NOT_READY;
  if (streak === silver) return BRAIN_STATUS.STREAK;
  return streak >= gold && (streak - gold) % every === 0 ? BRAIN_STATUS.STREAK_LONG : BRAIN_STATUS.NOT_READY;
}

/** GetFronterBrainSymbol: com que equipe ele vem (0 prata, 1 ouro). */
export function brainSymbol(state: CampaignState): number {
  const symbols = symbolCount(state);
  if (symbols < 2) return symbols;
  return brainStatus(state) === BRAIN_STATUS.STREAK ? 0 : 1;
}

export interface EntryMon {
  species: number;
  level: number;
  egg?: boolean;
  heldItem?: string | null;
}

/** GetBattleEntryEligibility: quem pode ser escolhido na tela da equipe. */
export function canEnter(state: CampaignState, mon: EntryMon, lvl: number): boolean {
  if (mon.egg || (lvl === FRONTIER_LVL.LEVEL_50 && mon.level > 50)) return false;
  if (state.map === "MAP_BATTLE_FRONTIER_BATTLE_PYRAMID_LOBBY" && mon.heldItem) return false;
  return !frontierData().banned.includes(mon.species);
}

/** CheckBattleEntriesAndGetMessage. */
export function entryProblem(chosen: readonly EntryMon[], size: number): string | undefined {
  if (chosen.length < size) return "São necessários " + size + " Pokémon.";
  for (const [index, mon] of chosen.entries()) {
    for (const other of chosen.slice(index + 1)) {
      if (mon.species === other.species) return "Os Pokémon não podem ser iguais.";
      if (mon.heldItem && mon.heldItem === other.heldItem) return "Os Pokémon não podem segurar itens iguais.";
    }
  }
  return undefined;
}

const entryOf = (member: PartyMember): EntryMon => ({ species: member.dex, level: member.level, ...(member.egg ? { egg: true } : {}), heldItem: member.heldItem ?? null });

function partySize(state: CampaignState): number {
  const mode = modeOf(state);
  if (mode === FRONTIER_MODE.MULTIS || mode === FRONTIER_MODE.LINK_MULTIS) return 2;
  return mode === FRONTIER_MODE.DOUBLES && facilityOf(state) === 0 ? 4 : 3;
}

/** CheckPartyIneligibility: conta os que servem a partir de cada posição, porque um repetido tira o lugar de outro. */
async function checkIneligible({ host, state }: EmeraldContext): Promise<void> {
  const party = (await host.party()).map(entryOf);
  const lvl = variable(state, "VAR_RESULT");
  const size = partySize(state);
  const pyramid = FACILITIES[facilityOf(state)] === "pyramid";
  const enough = party.some((_, start) => {
    const valid: EntryMon[] = [];
    for (const mon of [...party.slice(start), ...party.slice(0, start)]) {
      if (mon.egg || frontierData().banned.includes(mon.species) || (lvl === FRONTIER_LVL.LEVEL_50 && mon.level > 50) || (pyramid && mon.heldItem)) continue;
      if (!valid.some((other) => other.species === mon.species || (mon.heldItem && other.heldItem === mon.heldItem))) valid.push(mon);
    }
    return valid.length >= size;
  });
  state.vars.VAR_0x8004 = enough ? 0 : 1;
  if (enough) {
    frontierState(state).lvl = lvl;
    return;
  }
  const caught = (await host.caughtSpecies?.()) ?? new Set<number>();
  const names = frontierData().banned.filter((species) => caught.has(species)).map((species) => host.speciesName(species));
  state.strVars.STR_VAR_1 = names.map((name, index) => (index === names.length - 1 ? " e " : ", ") + name).join("");
}

/** SetSelectedPartyOrder + ReducePlayerPartyToSelectedMons. */
async function reduceParty({ host, state }: EmeraldContext, size: number): Promise<void> {
  const frontier = frontierState(state);
  if (frontier.resting) {
    frontier.team = frontier.resting;
    delete frontier.resting;
    return;
  }
  const party = (await host.partyPokemon?.()) ?? [];
  frontier.team = frontier.selected.slice(0, size).flatMap((id) => party.find((owned) => owned.id === id)?.data ?? []);
}

/** Os Pokémon de verdade na ordem dos escolhidos (gSaveBlock1Ptr->playerParty[selectedPartyMons[i] - 1]). */
export async function originals({ host, state }: EmeraldContext): Promise<(PokemonInstance | undefined)[]> {
  const party = (await host.partyPokemon?.()) ?? [];
  return frontierState(state).selected.map((id) => party.find((owned) => owned.id === id)?.data);
}

/** O golpe copiado com Sketch durante o desafio volta a ser Sketch. */
export async function resetSketch(context: EmeraldContext): Promise<void> {
  const before = await originals(context);
  frontierState(context.state).team?.forEach((mon, index) => {
    const known = before[index]?.moves.map((slot) => slot.move);
    if (known) mon.moves = mon.moves.map((slot) => (known.includes(slot.move) ? slot : { move: "sketch", pp: 1, ppUps: 0 }));
  });
}

/** GetFrontierEnemyMonLevel */
export const challengeLevel = (state: CampaignState): number => frontierLevel(frontierState(state).lvl, (frontierState(state).team ?? []).map((mon) => mon.level));

/** GetFrontierTrainerName e GetFrontierTrainerFacilityClass: os da tabela e, na Battle Tower, os aprendizes já formados e os outros treinadores. */
export function facilityTrainer(state: CampaignState, trainerId: number): { name: string; facilityClass: string } | undefined {
  const saved = savedApprentice(state, trainerId);
  return saved ? frontierData().apprentices[saved.id] : (towerFriend(state, trainerId) ?? frontierData().trainers[trainerId]);
}

export const classGfx = (facilityClass: string | undefined): string => frontierData().classes[facilityClass ?? ""]?.gfx ?? "OBJ_EVENT_GFX_BOY_1";
export const trainerGfx = (trainerId: number): string => classGfx(frontierData().trainers[trainerId]?.facilityClass);

/** ChooseSpecialBattleTowerTrainer: outro treinador aparece na sequência em que ele parou e, só na simples, o aprendiz formado na das perguntas que respondeu. */
function specialTrainer({ host, state }: EmeraldContext): number | undefined {
  if (facilityOf(state) !== TOWER) return undefined;
  const { lvl } = frontierState(state);
  const ready: { trainer: number }[] = towerFriends(state, lvl, challengeLevel(state)).filter(({ friend, members }) => members.length >= partySize(state) && friend.streak === winStreak(state));
  if (modeOf(state) === FRONTIER_MODE.SINGLES) ready.push(...savedApprentices(state, lvl).filter(({ threshold }) => threshold === winStreak(state)));
  return ready.length ? ready[randomCall(host.rng ?? cryptoRng) % ready.length]!.trainer : undefined;
}

/** SetNextFacilityOpponent. */
function nextOpponent(context: EmeraldContext): void {
  const { host, state } = context;
  const frontier = frontierState(state);
  const rng = host.rng ?? cryptoRng;
  const challenge = Math.floor(winStreak(state) / FRONTIER_STAGES_PER_CHALLENGE);
  if (facilityOf(state) === TOWER && modeOf(state) === FRONTIER_MODE.MULTIS) {
    // os catorze já saíram na sala dos parceiros
    const [first, second] = frontier.trainers.slice(frontier.battle * 2);
    frontier.opponent = first!;
    frontier.opponentB = second!;
    state.vars.VAR_OBJ_GFX_ID_0 = trainerGfx(first!);
    state.vars.VAR_OBJ_GFX_ID_1 = trainerGfx(second!);
    return;
  }
  const special = specialTrainer(context);
  if (special !== undefined) {
    frontier.opponent = special;
    state.vars.VAR_OBJ_GFX_ID_0 = classGfx(facilityTrainer(state, special)?.facilityClass);
    frontier.trainers[frontier.battle] = special;
    return;
  }
  let id: number;
  do id = scaledTrainerId(rng, challenge, frontier.battle);
  while (frontier.trainers.slice(0, frontier.battle).includes(id));
  frontier.opponent = id;
  state.vars.VAR_OBJ_GFX_ID_0 = trainerGfx(id);
  if (frontier.battle + 1 < FRONTIER_STAGES_PER_CHALLENGE) frontier.trainers[frontier.battle] = id;
}

const swapsOf = (state: CampaignState): number => frontierState(state).swaps?.[currentKey(state)] ?? 0;

/** Os alugados como Pokémon de verdade, no nível do desafio. */
export function rentalTeam(host: ScriptHost, rentals: readonly Rental[]): PokemonInstance[] {
  const level = inTent(host.state) ? TENT_MIN_LEVEL : frontierState(host.state).lvl === FRONTIER_LVL.LEVEL_50 ? FRONTIER_MAX_LEVEL_50 : FRONTIER_MAX_LEVEL_OPEN;
  return rentals.flatMap((rental) => host.towerPokemon?.(rentalMon(rental, host.otId ?? 0, facilityMons(host.state)), level) ?? []);
}

/** Select_CopyMonsToPlayerParty: os escolhidos viram a equipe do desafio. */
export function rentTeam(host: ScriptHost, chosen: readonly number[]): void {
  const frontier = frontierState(host.state);
  const offered = frontier.rentals ?? [];
  const team = chosen.map((position) => offered[position]!);
  frontier.rentals = [...team, ...offered.slice(FACTORY_PARTY_SIZE)];
  frontier.team = rentalTeam(host, team);
}

/** CopySwappedMonData. */
export function swapRental(host: ScriptHost, give: number, take: number): void {
  const frontier = frontierState(host.state);
  const taken = frontier.rentals![FACTORY_PARTY_SIZE + take]!;
  frontier.rentals![give] = taken;
  frontier.team![give] = rentalTeam(host, [taken])[0]!;
}

/** FillFactoryTrainerParty e o que muda na batalha da Factory. */
function factoryBattle(host: ScriptHost): Pick<FrontierBattle, "aiFlags"> & { party: TowerMon[] } {
  const { state } = host;
  const frontier = frontierState(state);
  const rng = host.rng ?? cryptoRng;
  const brain = frontier.opponent === TRAINER_FRONTIER_BRAIN;
  const foes = brain
    ? nolandRentals(rng, frontier.lvl, winStreak(state), frontier.rentals ?? [])
    : opponentRentals(rng, frontier.nextFoes ?? [], frontier.streaks[streakKey(0, modeOf(state), FRONTIER_LVL.LEVEL_50)] ?? 0, frontier.battle);
  frontier.lastFoes = foes;
  return { aiFlags: factoryAi(winStreak(state), brain), party: foes.map((foe) => rentalMon(foe, host.otId ?? 0)) };
}

/** GetFrontierTrainerName */
export function frontierName(trainerId: number, facility: number): string {
  const { brains, trainers } = frontierData();
  if (trainerId !== TRAINER_FRONTIER_BRAIN) return trainers[trainerId]?.name ?? "";
  return brains[facility]!.trainer.replace(/^TRAINER_(\w)(\w*)$/, (_, first: string, rest: string) => first + rest.toLowerCase());
}

/** O adversário atual, que pode ser o Frontier Brain do prédio. */
const opponentName = (state: CampaignState): string => {
  const { opponent } = frontierState(state);
  return opponent === TRAINER_FRONTIER_BRAIN ? frontierName(opponent, facilityOf(state)) : (facilityTrainer(state, opponent)?.name ?? "");
};

/** DoSpecialTrainerBattle: a equipe do adversário no nível do desafio. */
export function frontierBattle(host: ScriptHost, facility: FrontierFacility, count: number, two = false): FrontierBattle {
  const { state } = host;
  const frontier = frontierState(state);
  const rng = host.rng ?? cryptoRng;
  const { brains, classes, trainers } = frontierData();
  const level = challengeLevel(state);
  const double = modeOf(state) === FRONTIER_MODE.DOUBLES ? { double: true as const } : {};
  const { party: ready, ...ai } = facility === "factory" ? factoryBattle(host) : { party: facility === "dome" ? domeFoes(host) : undefined };
  if (frontier.opponent === TRAINER_FRONTIER_BRAIN) {
    const brain = brains[facilityOf(state)]!;
    const symbol = brainSymbol(state);
    const name = opponentName(state);
    const text = (result: "Defeat" | "Won") => host.world.texts["gText_" + name + result + (symbol ? "Gold" : "Silver")] ?? "";
    return { facility, ...double, ...ai, level, foes: [{ brain: brain.trainer, name, trainerClass: "", pic: null, party: ready ?? brainParty(rng, brain.mons[symbol]!) }], playerWon: [text("Defeat")], playerLost: [text("Won")] };
  }
  const before: TowerMon[] = [];
  const foes = [frontier.opponent, ...(two ? [frontier.opponentB!] : [])].map((trainerId) => {
    const saved = savedApprentice(state, trainerId);
    if (saved) {
      const { name, facilityClass } = facilityTrainer(state, trainerId)!;
      const { trainerClass, pic } = classes[facilityClass]!;
      return { ...apprenticeSpeeches(saved), foe: { name, trainerClass, pic, party: apprenticeMons(host, saved) } };
    }
    const friend = towerFriend(state, trainerId);
    if (friend) {
      const { trainerClass, pic } = classes[friend.facilityClass]!;
      // CreateBattleTowerMon_HandleLevel: no nível 50 cada um luta no nível que tem
      const party = friend.party.slice(0, count).flatMap(({ level: own, ...mon }) => (own > level ? [] : [frontier.lvl === FRONTIER_LVL.LEVEL_50 ? { ...mon, level: own } : mon]));
      return { playerWon: friend.lost, playerLost: friend.won, foe: { name: friend.name, trainerClass, pic, party } };
    }
    const trainer = trainers[trainerId]!;
    const { trainerClass, pic } = classes[trainer.facilityClass]!;
    // FillFrontierTrainersParties: o segundo não repete ninguém do primeiro, e o conjunto é o do primeiro
    const party = ready ?? fillTrainerParty(rng, { trainerId, setOf: frontier.opponent, count, level, before });
    before.push(...party);
    return { playerWon: frontierSpeech(trainer.speech[2]), playerLost: frontierSpeech(trainer.speech[1]), foe: { name: trainer.name, trainerClass, pic, party } };
  });
  const partner = facility === "tower" && two ? partnerFor(host) : undefined;
  return {
    facility,
    ...double,
    ...ai,
    level,
    foes: foes.map(({ foe }) => foe),
    ...(partner ? { partner } : {}),
    playerWon: foes.map(({ playerWon }) => playerWon),
    playerLost: foes.map(({ playerLost }) => playerLost),
  };
}

/** HandleSpecialTrainerBattleEnd. */
export function frontierBattleEnd(state: CampaignState): void {
  const frontier = frontierState(state);
  frontier.battlesCount = Math.min(0xffffff, frontier.battlesCount + 1);
}

/** GiveBattlePoints. */
function givePoints(state: CampaignState): void {
  const frontier = frontierState(state);
  const facility = facilityOf(state);
  const table = frontierData().battlePoints;
  const perChallenge = FACILITIES[facility] === "dome" ? 1 : FACILITIES[facility] === "pike" ? 14 : FRONTIER_STAGES_PER_CHALLENGE;
  const challenge = Math.min(table.length - 1, Math.max(0, Math.floor(winStreak(state) / perChallenge) - 1));
  const points = (table[challenge]![facility]![modeOf(state)] ?? 0) + (frontier.opponent === TRAINER_FRONTIER_BRAIN ? BRAIN_POINTS : 0);
  frontier.points = Math.min(MAX_BATTLE_POINTS, frontier.points + points);
  frontier.cardPoints = Math.min(0xffff, frontier.cardPoints + points);
  state.strVars.STR_VAR_1 = String(points);
}

/** field_specials.c sFrontierChallenges: a aposta do apostador, [prédio, modo]. */
const GAMBLER_CHALLENGES = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [4, 0], [4, 1], [2, 0], [2, 1], [3, 0], [5, 0], [6, 0]];
const GAMBLER = { PLACED_BET: 1, WON: 2, LOST: 3 } as const;

/** GetChallengeStatus (com o FrontierGamblerSetWonOrLost). */
function challengeStatus(state: CampaignState): void {
  const { status } = frontierState(state);
  state.vars.VAR_TEMP_CHALLENGE_STATUS = status || 0xff;
  if (!status || status === CHALLENGE_STATUS.PAUSED || variable(state, "VAR_FRONTIER_GAMBLER_STATE") !== GAMBLER.PLACED_BET) return;
  const [facility, mode] = GAMBLER_CHALLENGES[variable(state, "VAR_FRONTIER_GAMBLER_SET_CHALLENGE")] ?? [];
  if (facility === facilityOf(state) && mode === modeOf(state)) state.vars.VAR_FRONTIER_GAMBLER_STATE = status === CHALLENGE_STATUS.WON ? GAMBLER.WON : GAMBLER.LOST;
}

function getData(state: CampaignState, data: string): number {
  const frontier = frontierState(state);
  switch (data) {
    case "FRONTIER_DATA_CHALLENGE_STATUS":
      return frontier.status;
    case "FRONTIER_DATA_LVL_MODE":
      return frontier.lvl;
    case "FRONTIER_DATA_BATTLE_NUM":
      return frontier.battle;
    case "FRONTIER_DATA_PAUSED":
      return Number(frontier.paused);
    case "FRONTIER_DATA_BATTLE_OUTCOME": {
      const outcome = variable(state, "SLIDEDEX_BATTLE_OUTCOME");
      state.vars.SLIDEDEX_BATTLE_OUTCOME = 0;
      return outcome;
    }
    // disableRecordBattle: o bot não guarda a gravação da batalha, e com isto os scripts nem oferecem
    case "FRONTIER_DATA_RECORD_DISABLED":
      return 1;
    case "FRONTIER_DATA_HEARD_BRAIN_SPEECH":
      return Number(frontier.heard.includes(heardKey(state)));
    default:
      return 0;
  }
}

const heardKey = (state: CampaignState): string => FACILITIES[facilityOf(state)] + "-" + Math.min(1, symbolCount(state));

function setData(state: CampaignState, data: string): void {
  const frontier = frontierState(state);
  const value = variable(state, "VAR_0x8006");
  if (data === "FRONTIER_DATA_CHALLENGE_STATUS") frontier.status = value;
  else if (data === "FRONTIER_DATA_LVL_MODE") frontier.lvl = value;
  else if (data === "FRONTIER_DATA_BATTLE_NUM") frontier.battle = value;
  else if (data === "FRONTIER_DATA_PAUSED") frontier.paused = value !== 0;
  else if (data === "FRONTIER_DATA_SELECTED_MON_ORDER") frontier.selected = halfPartyOf(state);
  else if (data === "FRONTIER_DATA_HEARD_BRAIN_SPEECH" && !frontier.heard.includes(heardKey(state))) frontier.heard.push(heardKey(state));
}

function setActive(state: CampaignState, active: boolean): void {
  const frontier = frontierState(state);
  const key = currentKey(state);
  frontier.active = frontier.active.filter((other) => other !== key);
  if (active) frontier.active.push(key);
}

/** FRONTIER_SHOW_*: o primeiro número de cada prédio; os modos vêm em seguida. */
const SHOWS: Record<FrontierFacility, number> = { tower: 1, dome: 5, factory: 7, pike: 9, arena: 10, palace: 11, pyramid: 13 };

/** ShouldAirFrontierTVShow e TryPutFrontierTVShowOnAir: o recorde novo tira o programa do anterior, e gPlayerParty ainda é a equipe do desafio. */
function airRecord(host: ScriptHost): void {
  const { state } = host;
  const facility = facilityOf(state);
  const species = (frontierState(state).team ?? []).slice(0, partySize(state)).map((mon) => mon.species);
  putRecordMixShow(host, "FRONTIER", () => ({ streak: winStreak(state), facility: SHOWS[FACILITIES[facility]!] + (ONE_MODE.has(facility) ? 0 : modeOf(state)), species }), true);
}

/** O que só anima a tela. */
const QUIET_SPECIALS = new Set(["MoveElevator", "RemoveRecordsWindow"]);
const ELEVATOR_STREAKS = [7, 14, 21, 28, 35, 49, 63, 77, 91];

export const frontierPart: EmeraldPart = {
  async command(context, op, args) {
    if (!/^(frontier|tower|dome|palace|arena|factory|pike|pyramid)_/.test(op)) return undefined;
    const { host, state, run, collectText } = context;
    const { vars } = state;
    const frontier = frontierState(state);
    const setsValue = op.endsWith("_set") && args[1] !== undefined;
    if (setsValue) vars.VAR_0x8006 = scriptValue(host, args[1]);
    switch (op) {
      case "frontier_getstatus":
        challengeStatus(state);
        return "next";
      case "frontier_get":
        vars.VAR_RESULT = getData(state, args[0]!);
        return "next";
      case "frontier_set":
        setData(state, args[0]!);
        return "next";
      case "frontier_setpartyorder":
        await reduceParty(context, Number(scriptValue(host, args[0])));
        return "next";
      case "frontier_saveparty":
        if (!frontier.team) return undefined;
        frontier.resting = frontier.team;
        return "next";
      case "frontier_reset":
        // SoftReset: o jogo volta para a tela de título com o desafio salvo no saguão (SetContinueGameWarpToDynamicWarp)
        delete frontier.team;
        // na Battle Pike ele continua na própria sala dos três caminhos
        if (state.dynamicWarp && !inBattlePike(state.map)) await context.entry.enterMap(host, state.dynamicWarp.map, state.dynamicWarp.x ?? 0, state.dynamicWarp.y ?? 0, "up");
        return pauseScript(host, run, { kind: "frontier", screen: "rest" });
      case "frontier_checkineligible":
        await checkIneligible(context);
        return "next";
      case "frontier_incrementstreak":
        frontier.streaks[currentKey(state)] = Math.min(MAX_STREAK, winStreak(state) + 1);
        if (facilityOf(state) === DOME) (frontier.totals ??= {})[currentKey(state)] = Math.min(MAX_STREAK, (frontier.totals[currentKey(state)] ?? 0) + 1);
        return "next";
      case "frontier_setbrainobj":
        frontier.opponent = TRAINER_FRONTIER_BRAIN;
        vars.VAR_OBJ_GFX_ID_0 = frontierData().brains[facilityOf(state)]!.gfx;
        return "next";
      case "frontier_getbrainstatus":
        vars.VAR_RESULT = brainStatus(state);
        return "next";
      case "frontier_isbrain":
        vars.VAR_RESULT = Number(frontier.opponent === TRAINER_FRONTIER_BRAIN);
        return "next";
      case "frontier_givepoints":
        givePoints(state);
        return "next";
      case "frontier_getsymbols":
        vars.VAR_RESULT = symbolCount(state);
        return "next";
      case "frontier_givesymbol":
        setFlag(state, symbolFlag(facilityOf(state), symbolCount(state) ? "GOLD" : "SILVER"));
        return "next";
      case "frontier_gettrainername":
        state.strVars[args[0]!] = opponentName(state);
        return "next";
      case "arena_gettrainername":
        state.strVars.STR_VAR_1 = opponentName(state);
        return "next";
      case "frontier_restorehelditems": {
        const before = await originals(context);
        frontier.team?.forEach((mon, index) => (mon.heldItem = before[index]?.heldItem ?? null));
        return "next";
      }
      case "frontier_resetsketch": {
        await resetSketch(context);
        return "next";
      }
      case "frontier_checkairshow":
        if (winStreak(state) > (frontier.records[currentKey(state)] ?? 0)) {
          frontier.records[currentKey(state)] = winStreak(state);
          if (facilityOf(state) === FACTORY) (frontier.recordSwaps ??= {})[currentKey(state)] = swapsOf(state);
          if (winStreak(state) > 1) airRecord(host);
        }
        return "next";
      case "frontier_results":
        // o quadro dos Concursos em grupo é do contestPart
        if (args[0] === "FACILITY_LINK_CONTEST") return undefined;
        if (!collectText) return "next";
        return pauseScript(host, run, { kind: "frontier", screen: "results", facility: Number(scriptValue(host, args[0])), mode: args[1] === undefined ? 0 : Number(scriptValue(host, args[1])) });

      case "tower_init":
      case "dome_init":
      case "palace_init":
      case "arena_init":
      case "factory_init":
      case "pike_init":
      case "pyramid_init":
        Object.assign(frontier, { status: CHALLENGE_STATUS.SAVING, battle: 0, paused: false, trainers: [], opponent: 0 });
        delete frontier.resting;
        if (!frontier.active.includes(currentKey(state))) {
          frontier.streaks[currentKey(state)] = 0;
          delete frontier.swaps?.[currentKey(state)];
          if (op === "pyramid_init") resetPyramidBag(state);
        }
        if (op === "factory_init") {
          frontier.swapped = false;
          delete frontier.rentals;
        }
        if (op !== "pike_init" && op !== "pyramid_init") state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
        return "next";
      case "tower_get":
      case "dome_get":
      case "palace_get":
      case "arena_get":
      case "factory_get":
      case "pike_get":
      case "pyramid_get": {
        // PYRAMID_DATA_WIN_STREAK*_50 e *_OPEN: a moça do saguão pergunta por um nível, e não pelo do desafio
        const level = /_DATA_WIN_STREAK(_ACTIVE)?_(50|OPEN)$/.exec(args[0]!);
        const asked = streakKey(facilityOf(state), modeOf(state), level?.[2] === "OPEN" ? FRONTIER_LVL.OPEN : FRONTIER_LVL.LEVEL_50);
        if (level) vars.VAR_RESULT = level[1] ? Number(frontier.active.includes(asked)) : (frontier.streaks[asked] ?? 0);
        else if (args[0]!.endsWith("_DATA_WIN_STREAK")) vars.VAR_RESULT = winStreak(state);
        else if (args[0]!.endsWith("_DATA_WIN_STREAK_ACTIVE")) vars.VAR_RESULT = Number(frontier.active.includes(currentKey(state)));
        else if (args[0] === "FACTORY_DATA_WIN_STREAK_SWAPS") vars.VAR_RESULT = swapsOf(state);
        else if (args[0] === "PIKE_DATA_TOTAL_STREAKS") vars.VAR_RESULT = frontier.totals?.[currentKey(state)] ?? 0;
        // <prédio>_DATA_PRIZE: o prêmio em item ficou no código, mas no Battle Frontier só há Battle Points
        else vars.VAR_RESULT = 0;
        return "next";
      }
      case "tower_set":
      case "dome_set":
      case "palace_set":
      case "arena_set":
      case "factory_set":
      case "pike_set":
      case "pyramid_set":
        if (args[0]!.endsWith("_DATA_WIN_STREAK")) frontier.streaks[currentKey(state)] = variable(state, "VAR_0x8006");
        else if (args[0]!.endsWith("_DATA_WIN_STREAK_ACTIVE")) setActive(state, variable(state, "VAR_0x8006") !== 0);
        else if (args[0] === "PYRAMID_DATA_TRAINER_FLAGS") pyramidState(state).beaten = Array.from({ length: 8 }, (_, slot) => slot).filter((slot) => (variable(state, "VAR_0x8006") >> slot) & 1);
        else if (args[0] === "PIKE_DATA_TOTAL_STREAKS") (frontier.totals ??= {})[currentKey(state)] = Math.min(MAX_STREAK, variable(state, "VAR_0x8006"));
        else if (args[0] === "FACTORY_DATA_WIN_STREAK_SWAPS" && frontier.swapped) {
          (frontier.swaps ??= {})[currentKey(state)] = variable(state, "VAR_0x8006");
          frontier.swapped = false;
        }
        return "next";
      case "tower_setopponent":
        nextOpponent(context);
        return "next";
      case "tower_setbattlewon":
        vars.VAR_RESULT = ++frontier.battle;
        return "next";
      case "tower_setinterviewdata":
        // SetTowerInterviewData: só na batalha simples; as batalhas ganhas saem da sequência quando a entrevista acontece
        if (modeOf(state) === 0) noteTowerInterview(host, { species: frontier.lastSpecies?.player ?? 0, opponent: opponentName(state), defeatedSpecies: frontier.lastSpecies?.foe ?? 0, won: variable(state, "SLIDEDEX_BATTLE_OUTCOME") === 1, openLevel: frontier.lvl === FRONTIER_LVL.OPEN });
        delete frontier.lastSpecies;
        return "next";
      case "tower_giveribbons": {
        const ribbon = frontier.lvl === FRONTIER_LVL.LEVEL_50 ? "winning" : "victory";
        const party = winStreak(state) > 55 ? await host.party() : [];
        const without = frontier.selected.slice(0, partySize(state)).flatMap((id) => party.filter((member) => member.id === id && !member.ribbons?.includes(ribbon)));
        if (without.length) {
          countRibbon(host);
          await awardRibbon(host, without, ribbon);
        }
        vars.VAR_RESULT = without.length ? 1 : 0;
        return "next";
      }
      case "tower_save":
      case "dome_save":
      case "palace_save":
      case "arena_save":
      case "factory_save":
      case "pike_save":
      case "pyramid_save":
        frontier.status = Number(scriptValue(host, args[0]));
        // SaveTowerChallenge
        if (op === "tower_save" && !frontier.status && (Math.floor(winStreak(state) / FRONTIER_STAGES_PER_CHALLENGE) > 1 || frontier.battle)) saveTowerRecord(host, winStreak(state), (await originals(context)).flatMap((mon) => mon ?? []));
        frontier.paused = true;
        vars.VAR_TEMP_CHALLENGE_STATUS = 0;
        return "next";
      case "tower_getopponentintro":
      case "palace_getopponentintro":
      case "pike_gettrainerintro": {
        const id = Number(scriptValue(host, args[0])) ? frontier.opponentB : frontier.opponent;
        const saved = savedApprentice(state, id ?? 0);
        state.strVars.gStringVar4 = saved ? challengeText(host, saved) : (towerFriend(state, id ?? 0)?.greeting ?? frontierSpeech(frontierData().trainers[id ?? 0]?.speech[0] ?? ""));
        return "next";
      }
      case "palace_getcomment":
        // GetPalaceCommentId
        vars.VAR_RESULT = winStreak(state) < 50 ? randomCall(host.rng ?? cryptoRng) % 3 : winStreak(state) < 99 ? 3 : 4;
        return "next";
      case "palace_incrementstreak": {
        // IncrementPalaceStreak (só na vitória sobre o Spenser): por um erro do jogo o recorde vira a sequência atual, mesmo menor
        const key = currentKey(state);
        frontier.streaks[key] = Math.min(MAX_STREAK, winStreak(state) + 1);
        if (frontier.streaks[streakKey(facilityOf(state), modeOf(state), frontier.lvl > (frontier.records[key] ?? 0) ? 1 : 0)]) frontier.records[key] = frontier.streaks[key]!;
        return "next";
      }
      case "factory_setswapped":
        frontier.swapped = true;
        return "next";
      case "factory_generaterentalmons": {
        const rng = host.rng ?? cryptoRng;
        const swaps = swapsOf(state);
        frontier.rentals = rentalsFor(rng, initialRentals(rng, frontier.lvl, winStreak(state), swaps), winStreak(state), swaps);
        return "next";
      }
      case "factory_generateopponentmons":
        nextOpponent(context);
        frontier.nextFoes = opponentMons(host.rng ?? cryptoRng, frontier.lvl, winStreak(state), frontier.rentals ?? []);
        return "next";
      case "factory_getopponentmontype":
        vars.VAR_RESULT = commonType(frontier.nextFoes ?? [], (species) => host.speciesTypes?.(species) ?? []);
        return "next";
      case "factory_getopponentstyle":
        vars.VAR_RESULT = battleStyle(frontier.nextFoes ?? []);
        return "next";
      case "factory_setopponentgfx":
        vars.VAR_OBJ_GFX_ID_0 = trainerGfx(frontier.opponent);
        return "next";
      case "factory_rentmons":
        return pauseScript(host, run, { kind: "frontier", screen: "rent", cursor: 0, chosen: [] });
      case "factory_swapmons":
        return pauseScript(host, run, { kind: "frontier", screen: "swap", cursor: 0 });
      case "factory_setopponentmons":
        frontier.rentals = [...(frontier.rentals ?? []).slice(0, FACTORY_PARTY_SIZE), ...(frontier.lastFoes ?? [])];
        return "next";
      case "factory_resethelditems":
        frontier.team?.forEach((mon, index) => (mon.heldItem = frontierData().mons[frontier.rentals![index]!.id]!.item));
        return "next";
      case "factory_setparties":
        // SetPlayerAndOpponentParties: o jogo só guardou o IV de Ataque, e todos ficam iguais a ele
        frontier.rentals = (frontier.rentals ?? []).map((rental) => ({ ...rental, ivs: rental.ivs.map(() => rental.ivs[1]!) }));
        frontier.team = rentalTeam(host, frontier.rentals.slice(0, FACTORY_PARTY_SIZE));
        return "next";
      case "tower_loadlinkopponents":
        vars.VAR_RESULT = LINK_OPPONENTS_LOADED;
        return "next";
      default:
        return undefined;
    }
  },

  async special(context, name) {
    const { host, state, run, collectText } = context;
    const { vars } = state;
    if (QUIET_SPECIALS.has(name)) return "next";
    switch (name) {
      case "TryHideBattleTowerReporter":
        if (frontierState(state).status === CHALLENGE_STATUS.SAVING || hasFlag(state, "FLAG_CANCEL_BATTLE_ROOM_CHALLENGE")) {
          vars.VAR_BRAVO_TRAINER_BATTLE_TOWER_ON = 0;
          setFlag(state, "FLAG_HIDE_BATTLE_TOWER_REPORTER");
          setFlag(state, "FLAG_CANCEL_BATTLE_ROOM_CHALLENGE", false);
        }
        return "next";
      case "CallFrontierUtilFunc":
        // o saguão da Tower chama o SET_PARTY_ORDER com o tamanho da equipe já em VAR_0x8005
        if (variable(state, "VAR_0x8004") !== 3) return undefined;
        await reduceParty(context, variable(state, "VAR_0x8005"));
        return "next";
      case "ChoosePartyForBattleFrontier":
        delete state.strVars.SLIDEDEX_HALF_PARTY;
        // na sala do Battle Dome gPlayerParty já são os três inscritos, e a tela só mostra os três
        const only = facilityOf(state) === DOME && state.frontier?.team ? { only: state.frontier.selected } : {};
        return pauseScript(host, run, { kind: "party", purpose: "half", frontier: { size: variable(state, "VAR_0x8005"), lvl: variable(state, "VAR_0x8004"), ...only } });
      case "LoadPlayerParty":
        delete state.frontier?.team;
        return "next";
      case "HealPlayerParty": {
        const { frontier } = state;
        if (!frontier?.team) return undefined;
        frontier.team = frontier.team.map((mon) => host.healedPokemon?.(mon) ?? mon);
        return "next";
      }
      case "BufferBattleTowerElevatorFloors": {
        const waiting = modeOf(state) === FRONTIER_MODE.MULTIS && !hasFlag(state, "FLAG_CHOSEN_MULTI_BATTLE_NPC_PARTNER");
        const step = ELEVATOR_STREAKS.findIndex((streak) => streak > winStreak(state));
        vars.VAR_0x8005 = waiting ? 5 : 4;
        vars.VAR_0x8006 = waiting ? 4 : step < 0 ? 12 : step + 5;
        return "next";
      }
      case "SaveGame":
        // SaveGameTask: "Quer salvar o jogo?" e VAR_RESULT = 1 se salvou
        if (collectText) pushScriptText(host, scriptText(host, "gText_ConfirmSave") || "Quer salvar o jogo?");
        return pauseScript(host, run, { kind: "yesno", multichoice: false, save: true });
      case "DoSpecialTrainerBattle": {
        const type = variable(state, "VAR_0x8004");
        const facility = SPECIAL_BATTLES[type];
        const pike = type === SPECIAL_BATTLE_PIKE_DOUBLE;
        const two = pike || (facility === "tower" && modeOf(state) === FRONTIER_MODE.MULTIS);
        if (!facility || !state.frontier?.team) return undefined;
        const battle = frontierBattle(host, facility, pike ? 1 : partySize(state), two);
        return pauseScript(host, run, { kind: "battle", trainer: "FRONTIER", early: false, tower: true, frontier: battle });
      }
      default:
        return undefined;
    }
  },
};
