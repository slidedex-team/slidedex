import assert from "node:assert/strict";
import { test } from "node:test";
import type { BattleReport } from "../../domain/battle/results.js";
import { updatePerDay } from "./emerald/daily.js";
import { finishWords, type WordsPause } from "./emerald/easyChat.js";
import { countForFans, fansAfterLinkBattle, noteLinkBattle } from "./emerald/fanClub.js";
import { matchingDigits } from "./emerald/luck.js";
import { mixTrends, setTrendyPhrase, trendsOf, updateTrendsPerDay, type Trend } from "./emerald/trend.js";
import { gabbyOf, putRecordMixShow, putShow, tvOf } from "./emerald/tv.js";
import { martPrice, recordPurchase, startGambling, stopGambling, televiseBase, televiseBattle, televiseBlend, televiseFishing, televiseNickname, televiseRival, televiseShopping } from "./emerald/tvEvents.js";
import { mixRecords, type TrainerRecords } from "./emerald/tvMix.js";
import type { ShowKind } from "./emerald/tvShows.js";
import { mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, startScript, type PartyMember, type ScriptHost } from "./script.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const NAMES: Record<number, string> = { 252: "Treecko", 273: "Seedot", 300: "Skitty" };

/** rng: "low" faz todo sorteio dar 0 (as chances sempre acontecem); um número é a semente do LCG. */
function makeHost(options: { seed?: number | "low"; party?: PartyMember[] } = {}) {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_ROUTE101" };
  let value = typeof options.seed === "number" ? options.seed : 1;
  const clock = { days: 3, hours: 12, minutes: 0 };
  const party = options.party ?? [{ id: 1, dex: 252, level: 20, name: "Folha", friendship: 0x7a, moves: ["pound"], personality: 0x1234beef }];
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: false, trainerId: 0x4321,
    rng: { next32: () => (options.seed === "low" ? 0 : (value = (Math.imul(value, 1103515245) + 24691) >>> 0)) },
    itemName: (item: string) => item, moveName: (move: string) => move, speciesName: (dex: number) => NAMES[dex] ?? "#" + dex, speciesDex: () => undefined,
    speciesByGen3Index: (index: number) => index, seenSpecies: async () => new Set([252, 273, 300]), pokedex: async () => ({ seen: 9, caught: 5, nationalCaught: 7 }),
    party: async () => party, heal: async () => undefined, localTime: () => clock, playHours: async () => 10, addItem: async () => true, itemSpace: async () => true, hasItem: async () => false,
  } as unknown as ScriptHost;
  return { host, state, clock, party };
}

const shows = (state: CampaignState) => tvOf(state).shows.filter((show) => show !== null);
const showOf = (state: CampaignState, kind: ShowKind) => shows(state).find((show) => show.kind === kind);
const bare = (show: object | undefined) => {
  const { kind, active, name, trainerId, id, ...rest } = show as Record<string, unknown>;
  return rest;
};
const report = (extra: Partial<BattleReport> = {}): BattleReport => ({ foe: 273, move: "pound", damaged: false, faints: 0, heals: 0, balls: 0, mons: [252, 0], turns: 2, ...extra });

/** Lê e responde (número para Sim/Não e escolhas, lista para as palavras) até o script acabar. */
async function talk(host: ScriptHost, label: string, answers: (number | string[] | undefined)[]): Promise<string> {
  const { state } = host;
  const read: string[] = [];
  await startScript(host, label, mapEntry);
  for (let guard = 0; guard < 60; guard++) {
    await settle(host);
    for (const frame of state.frames.splice(0)) read.push(frame.text);
    if (!state.script) break;
    const { pause } = state.script;
    if (pause?.kind === "words") {
      assert.equal(finishWords(host, pause, answers.shift() as string[] | undefined), undefined);
      await resumeScript(host);
    } else if (pause?.kind === "yesno" || pause?.kind === "choice") await answerScript(host, answers.shift() as number, mapEntry);
    else await resumeScript(host);
  }
  assert.equal(state.script, undefined, "o script acabou");
  return read.join(" ").replace(/\s+/g, " ");
}

test("TV: uma captura com apelido vira Pokémon Today, e com o nome da espécie não", () => {
  const { host, state } = makeHost({ seed: "low" });
  televiseBattle(host, report({ balls: 3, ball: "great-ball" }), 7, 55);
  televiseNickname(host, 55, "Bolota");
  assert.deepEqual(bare(showOf(state, "POKEMON_TODAY_CAUGHT")), { species: 273, nickname: "Bolota", balls: 3, ball: "ITEM_GREAT_BALL" });
  assert.equal(showOf(state, "POKEMON_TODAY_CAUGHT")!.active, false);
  const other = makeHost({ seed: "low" });
  televiseBattle(other.host, report({ balls: 1, ball: "poke-ball" }), 7, 56);
  televiseNickname(other.host, 56, "seedot");
  assert.equal(showOf(other.state, "POKEMON_TODAY_CAUGHT"), undefined);
});

test("TV: bolas gastas à toa, shiny e golpe mal escolhido também viram programa; a Safari Zone não", () => {
  const { host, state } = makeHost({ seed: "low" });
  const seminar = { foeSpecies: 273, species: 252, move: "pound", others: ["absorb"], better: "absorb" };
  televiseBattle(host, report({ balls: 3, shiny: true, seminar }), 6);
  assert.deepEqual(bare(showOf(state, "POKEMON_TODAY_FAILED")), { species: 252, foeSpecies: 273, balls: 3, outcome: 6, map: "MAP_ROUTE101" });
  assert.deepEqual(bare(showOf(state, "BREAKING_NEWS")), { map: "MAP_ROUTE101", species: 252, foeSpecies: 273, outcome: 3 });
  assert.deepEqual(bare(showOf(state, "BATTLE_SEMINAR")), seminar);
  const safari = makeHost({ seed: "low" });
  televiseBattle(safari.host, report({ balls: 5, shiny: true, offAir: true }), 6);
  assert.equal(shows(safari.state).length, 0);
});

test("TV: 20 capturas no dia viram o World of Masters no dia seguinte", () => {
  const { host, state, clock } = makeHost();
  updatePerDay(host);
  for (let n = 0; n < 20; n++) televiseBattle(host, report({ balls: 1 }), 7, n);
  clock.days++;
  updatePerDay(host);
  const show = showOf(state, "WORLD_OF_MASTERS");
  assert.ok(show?.kind === "WORLD_OF_MASTERS");
  assert.equal(show.caught, 20);
});

test("TV: a pescaria, as compras e as fichas", () => {
  const { host, state } = makeHost({ seed: "low" });
  for (let n = 0; n < 5; n++) televiseFishing(host, undefined);
  assert.equal(shows(state).length, 0);
  televiseFishing(host, 273);
  assert.deepEqual(bare(showOf(state, "FISHING_ADVICE")), { bites: 0, fails: 5, species: 273 });

  recordPurchase(state, "potion", 5, 300);
  recordPurchase(state, "poke-ball", 15, 200);
  recordPurchase(state, "poke-ball", 10, 200);
  televiseShopping(host);
  assert.deepEqual(bare(showOf(state, "SMART_SHOPPER")), { map: "MAP_ROUTE101", items: [{ item: "ITEM_POKE_BALL", quantity: 25, price: 200 }, { item: "ITEM_POTION", quantity: 5, price: 300 }], sale: false });

  startGambling(state, "slots", 300);
  stopGambling(host, 201);
  assert.equal(showOf(state, "FIND_THAT_GAMER"), undefined);
  startGambling(state, "slots", 300);
  stopGambling(host, 200);
  assert.deepEqual(bare(showOf(state, "FIND_THAT_GAMER")), { game: "slots", won: false, coins: 100 });
});

test("TV: na liquidação de Slateport só o Energy Guru vende pela metade", () => {
  const { host, state } = makeHost();
  tvOf(state).news.push({ kind: 1, state: "active", days: 0 });
  assert.equal(martPrice(host, 9801), 9801);
  Object.assign(state, { map: "MAP_SLATEPORT_CITY" });
  state.vars.VAR_LAST_TALKED = "LOCALID_SLATEPORT_ENERGY_GURU";
  assert.equal(martPrice(host, 9801), 4900);
});

test("TV: o rival de hoje, a base decorada e o Pokéblock", async () => {
  const { host, state } = makeHost();
  state.flags.push("FLAG_BADGE01_GET", "FLAG_BADGE02_GET", "FLAG_SYS_TOWER_SILVER");
  await televiseRival(host);
  await televiseRival(host);
  assert.equal(shows(state).length, 1, "o de antes é trocado");
  assert.deepEqual(bare(shows(state)[0]), { map: "MAP_ROUTE101", badges: 2, dex: 5, silver: 1, gold: 0, battlePoints: 0 });
  await televiseBase(host, ["DECOR_RED_BRICK", "DECOR_RED_BRICK", "DECOR_TIRE"]);
  const visit = showOf(state, "SECRET_BASE_VISIT");
  assert.ok(visit?.kind === "SECRET_BASE_VISIT");
  assert.deepEqual([[...visit.decorations].sort(), visit.level, visit.species, visit.move], [["DECOR_RED_BRICK", "DECOR_TIRE"], 20, 252, "pound"]);
  assert.equal(televiseBlend(host, "Ana", 2, 30), true);
  assert.equal(televiseBlend(host, "Ana", 2, 30), false, "o de antes ainda não passou");
  assert.equal(showOf(state, "3_CHEERS_FOR_POKEBLOCKS")!.active, true);
});

test("Entrevista: o repórter do museu guarda a frase, e ela vai ao ar", async () => {
  const { host, state } = makeHost();
  state.map = "MAP_SLATEPORT_CITY_OCEANIC_MUSEUM_1F";
  await talk(host, "SlateportCity_OceanicMuseum_1F_EventScript_Reporter", [1, ["EU", "ADORO", "O", "MAR"]]);
  const show = showOf(state, "RECENT_HAPPENINGS");
  assert.deepEqual(bare(show), { words: ["EU", "ADORO", "O", "MAR"] });
  assert.equal(show!.active, true);
  assert.equal(state.vars.SLIDEDEX_STAT_GOT_INTERVIEWED, 1);
  await talk(host, "SlateportCity_OceanicMuseum_1F_EventScript_Reporter", []);
  assert.equal(shows(state).length, 1, "enquanto não passa, ele não pergunta de novo");
});

test("Entrevista: desistir das palavras não põe nada no ar", async () => {
  const { host, state } = makeHost();
  state.map = "MAP_SLATEPORT_CITY_OCEANIC_MUSEUM_1F";
  await talk(host, "SlateportCity_OceanicMuseum_1F_EventScript_Reporter", [1, undefined]);
  assert.equal(shows(state).length, 0);
});

test("Entrevista: no fã-clube, o Pokémon com apelido rende duas perguntas", async () => {
  const { host, state } = makeHost();
  state.map = "MAP_SLATEPORT_CITY_POKEMON_FAN_CLUB";
  await talk(host, "SlateportCity_PokemonFanClub_EventScript_Reporter", [1, ["FELIZ"], ["AMIGOS"]]);
  const show = showOf(state, "PKMN_FAN_CLUB_OPINIONS");
  assert.ok(show?.kind === "PKMN_FAN_CLUB_OPINIONS");
  assert.deepEqual([show.species, show.nickname, show.friendship, show.words], [252, "Folha", 7, ["FELIZ", "AMIGOS"]]);
});

test("Easy Chat: a entrevista do concurso não deixa desistir e a frase da moda precisa das duas palavras", () => {
  const { host, state } = makeHost();
  const pause = (type: number): WordsPause => ({ kind: "words", type, at: 0 });
  assert.match(finishWords(host, pause(11), undefined)!, /desistir/);
  assert.match(finishWords(host, pause(9), ["UMA", ""])!, /duas palavras/);
  assert.equal(finishWords(host, pause(10), ["INCRÍVEL"]), undefined);
  assert.equal(gabbyOf(state).quote, "INCRÍVEL");
});

test("Dewford: a primeira frase do jogador vira a da moda; depois ela disputa, e quem perde vai para a TV", () => {
  const { host, state } = makeHost({ seed: 9 });
  assert.equal(trendsOf(host).length, 5);
  assert.ok(trendsOf(host).every((trend) => trend.words.every(Boolean)));
  assert.equal(setTrendyPhrase(host, ["BOLO", "GRÁTIS"]), true);
  assert.deepEqual(state.trends![0]!.words, ["BOLO", "GRÁTIS"]);
  assert.equal(setTrendyPhrase(host, ["bolo", "grátis"]), false, "a mesma frase não conta");
  for (const trend of state.trends!) Object.assign(trend, { trendiness: 1000, max: 1000 });
  assert.equal(setTrendyPhrase(host, ["SOL", "FORTE"]), false);
  assert.deepEqual(state.trends![4]!.words, ["SOL", "FORTE"]);
  assert.deepEqual(bare(showOf(state, "TREND_WATCHER")), { female: false, words: ["SOL", "FORTE"] });
});

test("Dewford: a moda sobe até o máximo, volta e zera", () => {
  const { host, state } = makeHost();
  const trend = (extra: Partial<Trend>): Trend => ({ words: ["A", "B"], trendiness: 0, max: 50, gaining: true, rand: 0, ...extra });
  state.trends = [trend({ trendiness: 48 }), trend({ words: ["C", "D"], trendiness: 5, gaining: false }), trend({ words: ["E", "F"], trendiness: 3, gaining: false })];
  updateTrendsPerDay(host, 1);
  const of = (word: string) => state.trends!.find((entry) => entry.words[0] === word)!;
  assert.deepEqual([of("A").trendiness, of("A").gaining], [47, false]);
  assert.deepEqual([of("C").trendiness, of("C").gaining], [0, true]);
  assert.deepEqual([of("E").trendiness, of("E").gaining], [2, true]);
});

test("Mistura: os programas dos outros passam uma vez só, com o nome de quem fez", async () => {
  const { host, state } = makeHost();
  const ana = makeHost();
  putRecordMixShow(ana.host, "TREND_WATCHER", () => ({ female: true, words: ["A", "B"] }));
  putShow(ana.host, 0, "BATTLE_UPDATE", { opponent: "Beto", battleType: 0, move: "pound", species: 999, foeSpecies: 252 }, true);
  const friends: TrainerRecords[] = [{ userId: "u2", name: "Ana", shows: structuredClone(shows(ana.state)), news: [{ kind: 2, days: 3, state: "upcoming" }], trends: [] }];
  let now = 1_000_000;
  Object.assign(host, { clock: () => now, serverRecords: async () => friends });
  await mixRecords(host);
  const show = showOf(state, "TREND_WATCHER")!;
  assert.deepEqual([show.name, show.active, show.id], ["Ana", true, "u2:1"]);
  assert.equal(showOf(state, "BATTLE_UPDATE")!.active, false, "uma espécie nunca vista fica fora do ar");
  assert.deepEqual(tvOf(state).news, [{ kind: 2, days: 3, state: "inactive" }], "antes de zerar o jogo a notícia não passa");
  assert.ok(state.flags.includes("FLAG_SYS_MIX_RECORD"));
  show.active = false;
  now += 3_600_000;
  await mixRecords(host);
  assert.equal(shows(state).length, 0, "já passaram e não voltam");
});

test("Mistura: das frases de todos ficam as cinco mais na moda, sem repetir", () => {
  const { host, state } = makeHost();
  trendsOf(host);
  mixTrends(state, [[{ words: ["TOP", "DEMAIS"], trendiness: 500, max: 500, gaining: true, rand: 1 }], [{ words: ["top", "demais"], trendiness: 400, max: 500, gaining: true, rand: 1 }]]);
  assert.equal(state.trends!.length, 5);
  assert.deepEqual([state.trends![0]!.words, state.trends![0]!.trendiness], [["TOP", "DEMAIS"], 500]);
  assert.notEqual(state.trends![1]!.words[0].toUpperCase(), "TOP");
});

test("Fã-clube: os três primeiros fãs, os pontos e as batalhas contra outros jogadores", async () => {
  const { host, state } = makeHost({ seed: "low" });
  await talk(host, "LilycoveCity_PokemonTrainerFanClub_EventScript_Lass", []);
  const { FAN_CLUB_PART } = await import("./emerald/fanClub.js");
  const call = async (name: string) => {
    let value: number | undefined;
    await FAN_CLUB_PART.special!({ host, state, run: { stack: [] }, collectText: true, entry: mapEntry }, name, (result) => (value = result));
    return value;
  };
  await call("UpdateTrainerFanClubGameClear");
  assert.equal(await call("GetNumFansOfPlayerInTrainerFanClub"), 3);
  assert.equal(state.vars.VAR_LILYCOVE_FAN_CLUB_STATE, 1);
  state.vars.VAR_LILYCOVE_FAN_CLUB_STATE = 2;
  await fansAfterLinkBattle(host, true);
  assert.equal(await call("GetNumFansOfPlayerInTrainerFanClub"), 4);
  await fansAfterLinkBattle(host, false);
  await fansAfterLinkBattle(host, false);
  assert.equal(await call("GetNumFansOfPlayerInTrainerFanClub"), 2);
  for (let n = 0; n < 9; n++) countForFans(host, 0);
  assert.equal(await call("GetNumFansOfPlayerInTrainerFanClub"), 2);
  assert.equal(countForFans(host, 0), 0, "20 pontos trazem um fã e a conta recomeça");
  assert.equal(await call("GetNumFansOfPlayerInTrainerFanClub"), 3);
});

test("linkBattleRecords: os cinco com mais batalhas, na ordem", () => {
  const { state } = makeHost();
  for (let n = 1; n <= 6; n++) for (let times = 0; times <= n; times++) noteLinkBattle(state, { trainerId: n, name: "T" + n }, "win");
  assert.deepEqual(state.linkRecords!.map((record) => record.name), ["T6", "T5", "T4", "T3", "T2"]);
});

test("Loteria: os algarismos contam do último para o primeiro e o prêmio sai na hora", async () => {
  assert.deepEqual([matchingDigits(12345, 45), matchingDigits(12345, 12345), matchingDigits(12345, 12344), matchingDigits(7, 7)], [2, 5, 0, 5]);
  const { host, state } = makeHost();
  state.map = "MAP_LILYCOVE_CITY_DEPARTMENT_STORE_1F";
  state.vars.VAR_POKELOT_RND1 = 12345;
  const given: string[] = [];
  Object.assign(host, { lotteryEntries: async () => [{ name: "Folha", otId: 345, boxed: false }, { name: "Pedra", otId: 0xffff0000 + 12345, boxed: true }], addItem: async (item: string) => Boolean(given.push(item)) });
  const read = await talk(host, "LilycoveCity_DepartmentStore_1F_EventScript_LotteryClerk", [1]);
  assert.match(read, /12345/);
  assert.match(read, /Pedra/);
  assert.deepEqual(given, ["ITEM_MASTER_BALL"]);
  assert.deepEqual(bare(showOf(state, "LOTTO_WINNER")), { prize: 0, item: "ITEM_MASTER_BALL" });
  await talk(host, "LilycoveCity_DepartmentStore_1F_EventScript_LotteryClerk", []);
  assert.equal(given.length, 1, "um bilhete por dia");
});

test("Mirage Island: aparece quando o número do dia é o de um Pokémon da equipe", async () => {
  const { host, state } = makeHost();
  await mapEntry.enterMap(host, "MAP_ROUTE130", 30, 20, "up");
  assert.ok(state.flags.includes("FLAG_TEMP_HIDE_MIRAGE_ISLAND_BERRY_TREE"));
  const hidden = Object.keys(state.session.tiles ?? {}).length;
  state.vars.VAR_MIRAGE_RND_H = 0xbeef;
  await mapEntry.enterMap(host, "MAP_ROUTE130", 30, 20, "up");
  assert.ok(!state.flags.includes("FLAG_TEMP_HIDE_MIRAGE_ISLAND_BERRY_TREE"));
  assert.ok(Object.keys(state.session.tiles ?? {}).length > hidden, "a ilha está no mapa");
});
