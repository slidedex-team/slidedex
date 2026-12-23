import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { MajorStatus, PokemonDataSource, PokemonInstance, Rng } from "../../../domain/pokemon/types.js";
import { getVar, scriptValue, type ScriptHost } from "../script.js";
import { battleStartCounters, type CampaignState } from "../state.js";
import type { Destination, Walker } from "../engine.js";
import { frontierData, frontierSpeech } from "./frontierData.js";
import { FRONTIER_LVL, FRONTIER_MAX_LEVEL_50, FRONTIER_MIN_LEVEL_OPEN, FRONTIER_STAGES_PER_CHALLENGE, scaledTrainerId, TRAINER_FRONTIER_BRAIN } from "./frontierParty.js";
import { brainStatus, frontierState, trainerGfx, winStreak } from "./frontier.js";
import { leadScares, wildLevelRolls, wildSlot, wildStep } from "./frontierWild.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";

/** A Battle Pike (battle_pike.c), na ordem dos Random() do jogo. */

export const PIKE_ROOMS = 14;
const PARTY = 3;
/** PIKE_ROOM_* */
export const ROOM = { SINGLE_BATTLE: 0, HEAL_FULL: 1, NPC: 2, STATUS: 3, HEAL_PART: 4, WILD_MONS: 5, HARD_BATTLE: 6, DOUBLE_BATTLE: 7, BRAIN: 8 } as const;
/** sRoomTypeHints: PIKE_HINT_* de cada sala. */
const HINTS = [3, 3, 1, 0, 0, 2, 2, 1, 4];
/** sNumMonsToHealBeforePikeQueen: por pikeHintedRoomIndex e pelo caminho escolhido. */
const HEAL_BEFORE_QUEEN = [[2, 1, 0], [2, 0, 1], [1, 2, 0], [1, 0, 2], [0, 2, 1], [0, 1, 2]];
/** PIKE_STATUS_*, na ordem das constantes. */
const STATUSES: MajorStatus[] = ["freeze", "burn", "toxic", "paralysis", "sleep"];
const KIRLIA = 0;
const DUSCLOPS = 1;
/** STATUS1_SLEEP inteiro: os 7 turnos de sono. */
const SLEEP_TURNS = 7;
const NO_TRAINER = 0xffff;
const RECEPTIONIST = "OBJ_EVENT_GFX_LINK_RECEPTIONIST";
const WILD_RATE = 10;

export const PIKE_WILD_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_ROOM_WILD_MONS";
const PATH_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_THREE_PATH_ROOM";
const NORMAL_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_PIKE_ROOM_NORMAL";

/** InBattlePike */
export const inBattlePike = (map: string): boolean => map === PATH_ROOM || map === NORMAL_ROOM || map === PIKE_WILD_ROOM;

export interface PikeState {
  /** pikeHintedRoomIndex e pikeHintedRoomType */
  hint: { index: number; room: number };
  /** sRoomType */
  room: number;
  /** pikeHealingRoomsDisabled */
  noHealing: boolean;
  /** sStatusFlags e sStatusMon */
  status?: MajorStatus;
  statusMon?: number;
  /** sNpcId */
  npc?: number;
}

export function pikeState(state: CampaignState): PikeState {
  return (frontierState(state).pike ??= { hint: { index: 0, room: 0 }, room: 0, noHealing: false });
}

const rngOf = (host: ScriptHost): Rng => host.rng ?? cryptoRng;
const teamOf = (state: CampaignState): PokemonInstance[] => frontierState(state).team ?? [];
const alive = (mon: PokemonInstance): boolean => mon.hp !== 0;
const healthy = (mon: PokemonInstance): boolean => mon.status === null && alive(mon);

/** AtLeastTwoAliveMons */
const twoAlive = (team: readonly PokemonInstance[]): boolean => team.filter((mon) => !alive(mon)).length < 2;

/** Quantos Pokémon a sala do status atinge. */
const statusCount = (battle: number): number => (battle <= 4 ? 1 : battle <= 9 ? 2 : 3);

/** A ordem embaralhada com dez trocas do TryInflictRandomStatus e do TryHealMons. */
function shuffled(rng: Rng): number[] {
  const order = Array.from({ length: PARTY }, (_, index) => index);
  for (let swap = 0; swap < 10; swap++) {
    const from = randomCall(rng) % PARTY;
    const to = randomCall(rng) % PARTY;
    [order[from], order[to]] = [order[to]!, order[from]!];
  }
  return order;
}

const RESISTANT_TYPES: Partial<Record<MajorStatus, string[]>> = { toxic: ["steel", "poison"], freeze: ["ice"], paralysis: ["ground", "electric"], burn: ["fire"] };
const RESISTANT_ABILITIES: Partial<Record<MajorStatus, string[]>> = { freeze: ["magma-armor"], burn: ["water-veil"], paralysis: ["limber"], sleep: ["insomnia", "vital-spirit"], toxic: ["immunity"] };

function rollStatus(rng: Rng): MajorStatus {
  const roll = randomCall(rng) % 100;
  return roll < 35 ? "toxic" : roll < 60 ? "freeze" : roll < 80 ? "paralysis" : roll < 90 ? "sleep" : "burn";
}

/** TryInflictRandomStatus: o status que a Kirlia ou o Dusclops da sala dá aos Pokémon ainda sem nenhum. */
function inflictStatus(host: ScriptHost): void {
  const { state } = host;
  const rng = rngOf(host);
  const pike = pikeState(state);
  const team = teamOf(state);
  const mons = shuffled(rng).flatMap((index) => team[index] ?? []);
  const targets = mons.filter(healthy).slice(0, statusCount(frontierState(state).battle));
  const resists = (mon: PokemonInstance, status: MajorStatus) => (RESISTANT_TYPES[status] ?? []).some((type) => host.speciesTypes?.(mon.species).includes(type));
  let status = rollStatus(rng);
  pike.status = status;
  if (!targets.length) return;
  while (targets.every((mon) => resists(mon, status))) {
    status = rollStatus(rng);
    pike.status = status;
  }
  pike.statusMon = status === "freeze" || (status === "burn" && randomCall(rng) % 2 !== 0) ? DUSCLOPS : KIRLIA;
  for (const mon of targets) {
    if (resists(mon, status) || RESISTANT_ABILITIES[status]!.includes(host.fieldMon?.(mon).ability ?? "")) continue;
    mon.status = status;
    mon.sleepTurns = status === "sleep" ? SLEEP_TURNS : null;
  }
}

/** Falta HP, PP ou há um status (TryHealMons e IsPartyFullHealed). */
function needsHealing(host: ScriptHost, mon: PokemonInstance): boolean {
  const { hp, maxHp } = host.fieldMon?.(mon) ?? { hp: 1, maxHp: 1 };
  const full = host.healedPokemon?.(mon) ?? mon;
  return hp < maxHp || mon.status !== null || mon.moves.some((slot, index) => slot.pp < full.moves[index]!.pp);
}

/** TryHealMons */
function healMons(host: ScriptHost, count: number): void {
  if (!count) return;
  const team = teamOf(host.state);
  const hurt = shuffled(rngOf(host)).filter((index) => team[index] && needsHealing(host, team[index]!));
  for (const index of hurt.slice(0, count)) team[index] = host.healedPokemon?.(team[index]!) ?? team[index]!;
}

/** GetNextRoomType: a sala do caminho escolhido (VAR_0x8007). */
function nextRoom(host: ScriptHost): number {
  const { state } = host;
  const pike = pikeState(state);
  const { hint } = pike;
  if (hint.room === ROOM.BRAIN) return ROOM.BRAIN;
  let room = hint.room;
  if (Number(getVar(state, "VAR_0x8007")) !== hint.index) {
    const team = teamOf(state);
    const candidates = HINTS.slice(0, ROOM.BRAIN).flatMap((given, type) => {
      if (given === HINTS[hint.room]) return [];
      if (type === ROOM.DOUBLE_BATTLE && !twoAlive(team)) return [];
      if (type === ROOM.STATUS && !team.some(healthy)) return [];
      return pike.noHealing && (type === ROOM.HEAL_FULL || type === ROOM.HEAL_PART) ? [] : [type];
    });
    room = candidates[randomCall(rngOf(host)) % candidates.length]!;
  }
  if (room === ROOM.STATUS) inflictStatus(host);
  return room;
}

/** SetHintedRoom: a sala de que a moça dá a dica; devolve se a Pike Queen é a próxima. */
function hintRoom(host: ScriptHost): boolean {
  const { state } = host;
  const pike = pikeState(state);
  const rng = rngOf(host);
  if (brainStatus(state, 1)) {
    pike.hint = { index: randomCall(rng) % HEAL_BEFORE_QUEEN.length, room: ROOM.BRAIN };
    return true;
  }
  const team = teamOf(state);
  const index = randomCall(rng) % 3;
  // sem as salas de cura o laço do jogo para antes da batalha difícil e da dupla, e as duas vagas viram batalha simples
  const rooms = pike.noHealing ? [ROOM.SINGLE_BATTLE, ROOM.NPC, ROOM.STATUS, ROOM.WILD_MONS, ROOM.SINGLE_BATTLE, ROOM.SINGLE_BATTLE] : Array.from({ length: ROOM.BRAIN }, (_, type) => type);
  let room: number = rooms[randomCall(rng) % rooms.length]!;
  if ((room === ROOM.STATUS && !team.some(healthy)) || (room === ROOM.DOUBLE_BATTLE && !twoAlive(team))) room = ROOM.NPC;
  pike.hint = { index, room };
  return false;
}

/** Um treinador que ainda não apareceu nas primeiras `seen` posições deste desafio. */
function pickTrainer(host: ScriptHost, battleNum: number, seen: number): number {
  const { state } = host;
  const met = frontierState(state).trainers.slice(0, seen);
  let id: number;
  do id = scaledTrainerId(rngOf(host), Math.floor(winStreak(state) / PIKE_ROOMS), battleNum);
  while (met.includes(id));
  return id;
}

/** PrepareOneTrainer */
function prepareTrainer({ host, state }: EmeraldContext, hard: boolean): void {
  const frontier = frontierState(state);
  frontier.opponent = pickTrainer(host, hard ? FRONTIER_STAGES_PER_CHALLENGE - 1 : 1, frontier.battle - 1);
  state.vars.VAR_OBJ_GFX_ID_0 = trainerGfx(frontier.opponent);
  if (frontier.battle < PIKE_ROOMS) frontier.trainers[frontier.battle - 1] = frontier.opponent;
}

/** PrepareTwoTrainers: o segundo é guardado uma posição antes do primeiro. */
function prepareTwoTrainers({ host, state }: EmeraldContext): void {
  const frontier = frontierState(state);
  frontier.opponent = pickTrainer(host, 1, frontier.battle - 1);
  state.vars.VAR_OBJ_GFX_ID_0 = trainerGfx(frontier.opponent);
  if (frontier.battle <= PIKE_ROOMS) frontier.trainers[frontier.battle - 1] = frontier.opponent;
  frontier.opponentB = pickTrainer(host, 1, frontier.battle);
  state.vars.VAR_OBJ_GFX_ID_1 = trainerGfx(frontier.opponentB);
  if (frontier.battle < PIKE_ROOMS) frontier.trainers[frontier.battle - 2] = frontier.opponentB;
}

/** SetupRoomObjectEvents: quem espera na sala. */
function roomObjects(context: EmeraldContext): void {
  const { host, state } = context;
  const pike = pikeState(state);
  const { pike: tables, brains } = frontierData();
  const show = (first: string, second: string) => Object.assign(state.vars, { VAR_OBJ_GFX_ID_0: first, VAR_OBJ_GFX_ID_1: second });
  const dusclops = "OBJ_EVENT_GFX_DUSCLOPS";
  show(RECEPTIONIST, dusclops);
  switch (pike.room) {
    case ROOM.SINGLE_BATTLE:
      return prepareTrainer(context, false);
    case ROOM.NPC:
      pike.npc = randomCall(rngOf(host)) % tables.npcs.length;
      show(tables.npcs[pike.npc]!.gfx, dusclops);
      return;
    case ROOM.STATUS:
      show("OBJ_EVENT_GFX_GENTLEMAN", pike.statusMon === DUSCLOPS ? dusclops : "OBJ_EVENT_GFX_KIRLIA");
      return;
    case ROOM.HEAL_PART:
      show("OBJ_EVENT_GFX_GENTLEMAN", dusclops);
      return;
    case ROOM.HARD_BATTLE:
      prepareTrainer(context, true);
      state.vars.VAR_OBJ_GFX_ID_1 = RECEPTIONIST;
      return;
    case ROOM.DOUBLE_BATTLE:
      return prepareTwoTrainers(context);
    case ROOM.BRAIN:
      frontierState(state).opponent = TRAINER_FRONTIER_BRAIN;
      show(brains.find((brain) => brain.trainer === "TRAINER_LUCY")!.gfx, RECEPTIONIST);
      return;
  }
}

/** GetBattlePikeWildMonHeaderId */
const wildHeader = (state: CampaignState): number => Math.min(3, Math.max(0, Math.ceil(winStreak(state) / (20 * PIKE_ROOMS)) - 1));

const wildTable = (state: CampaignState) => frontierData().pike.wild[frontierState(state).lvl]![wildHeader(state)]!;

/** StandardWildEncounter e TryGenerateBattlePikeWildMon na sala dos selvagens; sem o bloco (o Sweet Scent), ele vem sempre. */
export function pikeEncounter(host: Pick<ScriptHost, "state" | "speciesTypes" | "fieldMon">, rng: Rng, behavior?: number): { species: number; level: number } | null {
  const { state } = host;
  const [first] = teamOf(state);
  const lead = first && { ability: host.fieldMon?.(first).ability, heldItem: first.heldItem, level: first.level };
  const { lvl } = frontierState(state);
  if (behavior !== undefined && !wildStep(state, behavior, WILD_RATE, lead, rng)) return null;
  const mons = wildTable(state);
  const slots = frontierData().pike.slots[wildHeader(state)]!.map((index) => mons[index]!);
  const mon = slots[wildSlot(rng, slots.map(({ species }) => host.speciesTypes?.(species) ?? []), lead)]!;
  wildLevelRolls(rng, lead);
  const highest = Math.max(0, ...teamOf(state).map(({ level }) => level));
  const level = lvl === FRONTIER_LVL.OPEN ? Math.max(FRONTIER_MIN_LEVEL_OPEN, highest - mon.levelDelta) : FRONTIER_MAX_LEVEL_50 - mon.levelDelta;
  if (behavior !== undefined && leadScares(rng, lead, level)) return null;
  battleStartCounters(state);
  return { species: mon.species, level };
}

/** TryGenerateBattlePikeWildMon: a habilidade sorteada e os golpes da tabela; SetWildMonHeldItem não dá item na Pike. */
export function pikeWildMon(state: CampaignState, data: Pick<PokemonDataSource, "species" | "move">, pokemon: PokemonInstance, rng: Rng): PokemonInstance {
  const { moves } = wildTable(state).find((mon) => mon.species === pokemon.species)!;
  return {
    ...pokemon,
    heldItem: null,
    abilitySlot: data.species(pokemon.species)?.abilities[1] && randomCall(rng) % 2 ? 1 : 0,
    moves: moves.map((move) => ({ move, pp: data.move(move)?.pp ?? 1, ppUps: 0 })),
  };
}

const PATHS = ["da esquerda", "do meio", "da direita"];

/** Os três caminhos e a saída de cada sala, que no mapa são só gatilhos no chão. */
export function pikeDestinations({ world, state }: Pick<Walker, "world" | "state">): Destination[] {
  if (!inBattlePike(state.map)) return [];
  const exits = world.maps[state.map]!.coords.filter((coord) => /_EventScript_(?:(?:Left|Center|Right)RoomWarp|Exit)$/.test(coord.script));
  return exits.map(({ x, y, script }, index) => ({
    key: "pike:" + index,
    label: exits.length === 1 ? "Seguir em frente" : "Seguir pelo caminho " + PATHS[index],
    emoji: "🚪",
    goals: [{ x, y, facing: "up", arrival: { kind: "script", label: script } }],
    targets: [{ x, y }],
  }));
}

export const pikePart: EmeraldPart = {
  async command(context, op, args) {
    if (!op.startsWith("pike_")) return undefined;
    const { host, state } = context;
    const { vars } = state;
    const frontier = frontierState(state);
    const pike = pikeState(state);
    switch (op) {
      case "pike_cleartrainerids":
        frontier.trainers = Array<number>(PIKE_ROOMS).fill(NO_TRAINER);
        return "next";
      case "pike_nohealing":
        pike.noHealing = Number(scriptValue(host, args[0])) !== 0;
        return "next";
      case "pike_sethintroom":
        vars.VAR_RESULT = Number(hintRoom(host));
        return "next";
      case "pike_gethintroomid":
        vars.VAR_RESULT = pike.hint.index;
        return "next";
      case "pike_gethint":
        vars.VAR_RESULT = HINTS[pike.hint.room]!;
        return "next";
      case "pike_setnextroom":
        pike.room = nextRoom(host);
        return "next";
      case "pike_getroomtype":
        vars.VAR_RESULT = pike.room;
        return "next";
      case "pike_setroomobjects":
        roomObjects(context);
        return "next";
      case "pike_getstatus":
        vars.VAR_RESULT = STATUSES.indexOf(pike.status!);
        return "next";
      case "pike_getstatusmon":
        vars.VAR_RESULT = pike.statusMon ?? KIRLIA;
        return "next";
      case "pike_getnpcmsg": {
        const phase = frontier.battle <= 4 ? 0 : frontier.battle <= 10 ? 1 : 2;
        state.strVars.gStringVar4 = frontierSpeech(frontierData().pike.npcs[pike.npc ?? 0]!.speech[phase]!);
        return "next";
      }
      case "pike_healonetwomons":
        vars.VAR_RESULT = (randomCall(rngOf(host)) % 2) + 1;
        healMons(host, Number(vars.VAR_RESULT));
        return "next";
      case "pike_prequeenheal":
        vars.VAR_RESULT = HEAL_BEFORE_QUEEN[pike.hint.index]![Number(getVar(state, "VAR_0x8007"))]!;
        healMons(host, Number(vars.VAR_RESULT));
        return "next";
      case "pike_ispartyfullhealth":
        vars.VAR_RESULT = Number(!teamOf(state).some((mon) => needsHealing(host, mon)));
        return "next";
      case "pike_isfinalroom":
        vars.VAR_RESULT = Number(frontier.battle > PIKE_ROOMS);
        return "next";
      case "pike_getbrainstatus":
        vars.VAR_RESULT = brainStatus(state);
        return "next";
      case "pike_inchallenge":
        vars.VAR_RESULT = Number(inBattlePike(state.map));
        return "next";
      // a equipe de verdade não perde os itens (o desafio usa a cópia), e o clarão da tela é só animação
      case "pike_savehelditems":
      case "pike_resethelditems":
      case "pike_inwildmonroom":
      case "pike_exitwildmonroom":
      case "pike_flashscreen":
        return "next";
      default:
        return undefined;
    }
  },
};
