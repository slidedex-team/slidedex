import { formatText, hasFlag, scriptText, setFlag, snapshot, type ScriptHost } from "../script.js";
import type { CampaignState, Speaker } from "../state.js";
import { isOutdoors, type WorldMap } from "../world.js";
import { mapsecOf } from "../questLog.js";
import { MATCH_CALL, type Caller, type CallVar, type Contact, type Rematch, type Topic } from "./matchCallData.js";
import { random16 } from "./random.js";
import { askIfDefeated, battledTeams, hasFought, isRegistered, lastBeatenTeam, matchCallOf, rematchOf, routeTrainers, wantsRematch } from "./rematches.js";
import { trendsOf } from "./trend.js";
import { gameStat } from "./tv.js";
import { placeName } from "./tvData.js";

/** O Match Call (match_call.c e pokenav_match_call_data.c): quem liga, quando e o que diz. */

const CALL_STEPS = 10;
const CALL_MINUTES = 10;

/** gLocalTime em minutos. */
function minutesNow(host: ScriptHost): number {
  const { days, hours, minutes } = host.localTime?.() ?? { days: 0, hours: 0, minutes: 0 };
  return (days * 24 + hours) * 60 + minutes;
}

/** MapAllowsMatchCall */
function mapAllowsCalls(host: ScriptHost, map: WorldMap): boolean {
  const { state } = host;
  const section = mapsecOf(host.world, map.id);
  if (!isOutdoors(map) || section === "MAPSEC_SAFARI_ZONE") return false;
  // com os lendários em Sootopolis e com a Team Magma no Mt. Chimney ninguém liga
  if (section === "MAPSEC_SOOTOPOLIS_CITY" && hasFlag(state, "FLAG_HIDE_SOOTOPOLIS_CITY_RAYQUAZA")) return false;
  return !(section === "MAPSEC_MT_CHIMNEY" && hasFlag(state, "FLAG_MET_ARCHIE_METEOR_FALLS") && !hasFlag(state, "FLAG_DEFEATED_EVIL_TEAM_MT_CHIMNEY"));
}

const sectionOf = (host: Pick<ScriptHost, "world">, entry: Rematch) => mapsecOf(host.world, entry.map);
const isHere = (host: ScriptHost, entry: Rematch) => sectionOf(host, entry) === mapsecOf(host.world, host.state.map);

/**
 * TryStartMatchCall: a cada 10 passos, se já passaram 10 minutos da última vez, 30% de chance (60% com Lightning Rod na
 * frente) de um dos registrados ligar. Numa viagem o jogador não está com o jogo na mão, e a ligação fica para depois.
 */
export function incomingCall(host: ScriptHost, map: WorldMap, steps: number, lead?: { ability?: string }): string | undefined {
  const { state } = host;
  if (!hasFlag(state, "FLAG_HAS_MATCH_CALL") || state.journey) return undefined;
  const call = matchCallOf(state);
  const now = minutesNow(host);
  // InitMatchCallCounters
  call.minutes ??= now + CALL_MINUTES;
  call.callSteps += steps;
  if (call.callSteps < CALL_STEPS) return undefined;
  call.callSteps = 0;
  if (call.minutes <= now && now - call.minutes < CALL_MINUTES) return undefined;
  call.minutes = now;
  if (random16(host) % 10 >= (lead?.ability === "lightning-rod" ? 6 : 3) || !mapAllowsCalls(host, map)) return undefined;
  const registered = routeTrainers().filter((entry) => isRegistered(state, entry));
  if (!registered.length) return undefined;
  const caller = registered[random16(host) % registered.length]!;
  return isHere(host, caller) && !wantsRematch(state, caller.id) ? undefined : caller.id;
}

/** sMultiTrainerMatchCallTexts: das duplas, quem fala é um só. */
const SPOKESPERSON: Record<string, string> = { TRAINER_KIRA_AND_DAN_1: "Kira", TRAINER_AMY_AND_LIV_1: "Amy", TRAINER_JOHN_AND_JAY_1: "John", TRAINER_LILA_AND_ROY_1: "Roy", TRAINER_GABBY_AND_TY_1: "Gabby", TRAINER_ANNA_AND_MEG_1: "Anna" };

/** NUM_FRONTIER_FACILITIES, na ordem do Match Call: o prédio, o assunto do recorde e o nome dele. */
const FACILITIES: readonly [facility: string, topic: Topic, name: string][] = [
  ["tower", "record", "Battle Tower"], ["dome", "dome", "Battle Dome"], ["palace", "record", "Battle Palace"], ["arena", "record", "Battle Arena"],
  ["pike", "pike", "Battle Pike"], ["factory", "record", "Battle Factory"], ["pyramid", "pyramid", "Battle Pyramid"],
];

/** GetFrontierStreakInfo: o maior recorde do prédio em qualquer modo e nível. */
function frontierRecord(state: CampaignState, facility: string): number {
  const { frontier } = state as { frontier?: { records?: Record<string, number> } };
  return Math.max(0, ...Object.entries(frontier?.records ?? {}).flatMap(([key, streak]) => (key.startsWith(facility + "-") ? [streak] : [])));
}

/** ShouldTrainerRequestBattle: com 5 insígnias, um dos treinadores já vencidos por dia (muda também a cada batalha). */
function asksForBattle(host: ScriptHost, entry: Rematch): boolean {
  const { state } = host;
  for (let badge = 1; badge <= 5; badge++) if (!hasFlag(state, "FLAG_BADGE0" + badge + "_GET")) return false;
  const fought = routeTrainers().filter(({ trainers }) => hasFought(state, trainers[0]!));
  const max = Math.floor((fought.length * 13) / 10);
  if (!max) return false;
  const trend = trendsOf(host)[0]!.rand;
  const rand = ((((host.localTime?.().days ?? 0) ^ trend) + (trend ^ gameStat(state, "TRAINER_BATTLES"))) ^ ((host.trainerId ?? 0) & 0xffff)) >>> 0;
  return fought[rand % max]?.id === entry.id;
}

interface Speech {
  topic: Topic;
  /** A posição (a partir de 1) na tabela do assunto. */
  number: number;
  facility?: { name: string; streak: number };
}

/** GetGeneralMatchCallText: metade das vezes comenta um recorde do Battle Frontier, se houver; senão, a fala só dele. */
function generalSpeech(host: ScriptHost, caller: Caller): Speech {
  const records = FACILITIES.map(([facility, topic, name]) => ({ topic, name, streak: frontierRecord(host.state, facility) })).filter(({ streak }) => streak > 1);
  if (!(random16(host) & 1) && records.length) {
    const { topic, name, streak } = records[random16(host) % records.length]!;
    return { topic, number: caller.streak, facility: { name, streak } };
  }
  return { topic: "personal", number: caller.personal };
}

/** ENCOUNTER_CHANCE_LAND_MONS_* e ENCOUNTER_CHANCE_WATER_MONS_* */
const LAND_SLOTS = [20, 40, 50, 60, 70, 80, 85, 90, 94, 98, 99, 100];
const WATER_SLOTS = [60, 90, 95, 99, 100];

/** PopulateSpeciesFromTrainerLocation: um selvagem da rota dele, do mato ou da água. */
function speciesNear(host: ScriptHost, entry: Rematch): string {
  const { land, water } = host.world.maps[entry.map]?.encounters ?? {};
  const found = ([[land, LAND_SLOTS], [water, WATER_SLOTS]] as const).flatMap(([table, slots]) => {
    if (!table) return [];
    const roll = random16(host) % 100;
    return table.mons[slots.findIndex((limit) => roll < limit)]?.species ?? [];
  });
  const species = found.length ? host.speciesDex(found[random16(host) % found.length]!) : undefined;
  return species === undefined ? "" : host.speciesName(species);
}

async function speciesInParty(host: ScriptHost, entry: Rematch): Promise<string> {
  const party = (await host.trainerSpecies?.(lastBeatenTeam(host.state, entry))) ?? [];
  return party.length ? host.speciesName(party[random16(host) % party.length]!) : "";
}

async function callVar(host: ScriptHost, entry: Rematch, name: CallVar, { facility }: Speech): Promise<string> {
  switch (name) {
    case "trainer-name":
      return SPOKESPERSON[entry.trainers[0]!] ?? (await host.trainerName?.(entry.trainers[0]!))?.name ?? "";
    case "map-name":
      return placeName(host.world, entry.map);
    case "species-in-route":
      return speciesNear(host, entry);
    case "species-in-party":
      return speciesInParty(host, entry);
    case "facility-name":
      return facility?.name ?? "";
    case "frontier-streak":
      return String(facility?.streak ?? 0);
  }
}

/** SelectMatchCallMessage: a fala do treinador, uma linha por página. Pedindo batalha de outra rota, ele passa a querer revanche. */
export async function trainerCallText(host: ScriptHost, id: string): Promise<string> {
  const { state } = host;
  const entry = rematchOf(id);
  const caller = entry && MATCH_CALL.callers.find(({ trainer }) => trainer === entry.trainers[0]);
  if (!entry || !caller) return "";
  let speech: Speech;
  if (wantsRematch(state, id) && isHere(host, entry)) speech = { topic: "same", number: caller.same };
  else if (asksForBattle(host, entry)) {
    speech = { topic: "different", number: caller.different };
    askIfDefeated(state, entry);
  } else if (random16(host) % 3) {
    const topic = random16(host) % 3;
    speech = { topic: (["wild", "negative", "positive"] as const)[topic]!, number: caller.battle[topic]! };
  } else speech = generalSpeech(host, caller);
  const line = MATCH_CALL.topics[speech.topic][speech.number - 1]!;
  for (const [index, name] of line.vars.entries()) state.strVars["STR_VAR_" + (index + 1)] = await callVar(host, entry, name, speech);
  return formatText(host, scriptText(host, line.text));
}

/** StartMatchCall e StartMatchCallFromScript: a janela da ligação por cima do mapa. */
export function pushCall(host: ScriptHost, text: string, speaker: Speaker = { name: "PokéNav", emoji: "📞" }): void {
  if (text) host.state.frames.push({ ...snapshot(host, text), speaker, call: text.split("\n")[0]! });
}

/** ExecuteMatchCall: o telefone toca e o treinador fala. */
export async function receiveCall(host: ScriptHost, id: string): Promise<void> {
  const entry = rematchOf(id);
  const who = entry && (await host.trainerName?.(entry.trainers[0]!));
  pushCall(host, await trainerCallText(host, id), who && { name: who.className + " " + who.name, emoji: "📞" });
}

const REMATCH_CALL_START = "REMATCH_CALL_START";

/** MatchCall_BufferCallMessageTextByRematchTeam: os líderes falam da história e, depois dela, da revanche. */
function leaderText(state: CampaignState, { texts = [], rematch }: Contact) {
  const at = texts.findIndex(({ when }) => when === REMATCH_CALL_START || (when !== undefined && !hasFlag(state, when)));
  const last = at < 0 ? texts.length : at;
  if (texts[last]?.when !== REMATCH_CALL_START) return texts[Math.max(0, last - 1)];
  if (!hasFlag(state, "FLAG_SYS_GAME_CLEAR")) return texts[last];
  const entry = rematchOf(rematch!)!;
  return texts[last + (wantsRematch(state, entry.id) ? 2 : battledTeams(state, entry) >= 2 ? 3 : 1)];
}

/** BufferPokedexRatingForMatchCall: o Prof. Birch avalia a Pokédex de Hoenn e, com a nacional, conta a de todos. */
async function dexRating(host: ScriptHost): Promise<string> {
  const { state } = host;
  const dex = await host.pokedex();
  const say = (label: string, seen: number, caught: number) => {
    state.strVars.STR_VAR_1 = String(seen);
    state.strVars.STR_VAR_2 = String(caught);
    return formatText(host, scriptText(host, "gBirchDexRatingText_" + label));
  };
  // GetPokedexRatingLevel: Jirachi e Deoxys não contam para completar
  const level = Math.floor(dex.caught / 10);
  const rating = level < 19 ? "LessThan" + (level + 1) * 10 : dex.hoenn ? "DexCompleted" : "LessThan200";
  const national = hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? [say("OnANationwideBasis", dex.nationalSeen ?? dex.seen, dex.nationalCaught ?? dex.caught)] : [];
  return [...["AreYouCurious", "SoYouveSeenAndCaught", rating].map((label) => say(label, dex.seen, dex.caught)), ...national].join("\n");
}

/** MatchCall_GetMessage: a fala do contato especial (o Sr. Stone, o rival, os líderes...). */
export async function contactText(host: ScriptHost, contact: Contact): Promise<string> {
  const { state } = host;
  if (contact.type === "birch") return dexRating(host);
  const texts = contact.texts ?? [];
  // MatchCall_BufferCallMessageText: o último texto que a história já liberou, ou o primeiro
  const text = contact.type === "leader" ? leaderText(state, contact) : (texts.findLast(({ when }, index) => index > 0 && when !== undefined && hasFlag(state, when)) ?? texts[0]);
  if (!text) return "";
  if (text.set) setFlag(state, text.set);
  return formatText(host, scriptText(host, text.text));
}
