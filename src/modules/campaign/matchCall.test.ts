import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import { trainerCatalog } from "../battle/npcBattle.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { contactText, incomingCall, receiveCall, trainerCallText } from "./emerald/matchCall.js";
import { MATCH_CALL } from "./emerald/matchCallData.js";
import { callEntry, checkTexts, entryName, openPokenav, phoneBook } from "./emerald/pokenav.js";
import { afterTrainerWin, askIfDefeated, battledTeams, countBattle, countRematchStep, lastBeatenTeam, matchCallOf, registeredFlag, rematchOf, rematchTeam, updateRematchesOnMap, wantsRematch } from "./emerald/rematches.js";
import { mapEntry, resumeScript } from "./engine.js";
import { getVar, startScript, trainerFlag, type ScriptHost } from "./script.js";
import { buildScreen, openSession, saveSession, type Session } from "./service.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const BADGES = Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET");

/** rolls: os próximos Random(); acabando, sempre 0. */
async function makeHost(map: string, flags: string[] = []) {
  const state: CampaignState = { ...newHoennGame(), map };
  state.flags.push(...flags);
  const rolls: number[] = [];
  const clock = { days: 2, hours: 10, minutes: 0 };
  const cat = await trainerCatalog();
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: false, trainerId: 0x4321,
    rng: { next32: () => ((rolls.shift() ?? 0) << 16) >>> 0 },
    itemName: (item: string) => item, speciesName: (dex: number) => "#" + dex, speciesDex: (species: string) => (species ? 1 : undefined),
    pokedex: async () => ({ seen: 30, caught: 25, nationalSeen: 40, nationalCaught: 28 }), localTime: () => clock, party: async () => [{ id: 1, dex: 252, level: 50 }, { id: 2, dex: 255, level: 50 }], heal: async () => undefined,
    trainerName: async (id: string) => { const found = cat.trainer("emerald", id); return found && { className: cat.className("emerald", found), name: found.displayName }; },
    trainerSpecies: async (id: string) => cat.trainer("emerald", id)?.party.map((mon) => mon.species) ?? [],
  } as unknown as ScriptHost;
  return { host, state, rolls, clock };
}

const beat = (state: CampaignState, ...trainers: string[]) => trainers.forEach((trainer) => state.flags.push(trainerFlag(trainer)));

test("revanche: 255 passos com 5 insígnias, 31% de chance ao entrar no mapa e a equipe seguinte na batalha", async () => {
  const { host, state, rolls } = await makeHost("MAP_ROUTE118", ["FLAG_HAS_MATCH_CALL", ...BADGES.slice(0, 4)]);
  beat(state, "TRAINER_ROSE_1");
  afterTrainerWin(state, "TRAINER_ROSE_1");
  assert.ok(state.flags.includes(registeredFlag("TRAINER_ROSE_1")), "quem perde entra no Match Call");
  countRematchStep(state, 300);
  assert.equal(matchCallOf(state).steps, 0, "com 4 insígnias os passos não contam");
  state.flags.push(BADGES[4]!);
  countRematchStep(state, 254);
  updateRematchesOnMap(host, "MAP_ROUTE118");
  assert.ok(!wantsRematch(state, "REMATCH_ROSE"), "faltou um passo");
  countRematchStep(state, 10);
  assert.equal(matchCallOf(state).steps, 255);
  rolls.push(31);
  updateRematchesOnMap(host, "MAP_ROUTE118");
  assert.ok(!wantsRematch(state, "REMATCH_ROSE"));
  assert.equal(matchCallOf(state).steps, 255, "ninguém quis: os passos continuam cheios");
  rolls.push(30);
  updateRematchesOnMap(host, "MAP_ROUTE118");
  assert.deepEqual([matchCallOf(state).wants, matchCallOf(state).steps], [{ REMATCH_ROSE: 1 }, 0]);

  await startScript(host, "Route118_EventScript_Rose", mapEntry);
  const pause = state.script?.pause;
  assert.ok(pause?.kind === "battle" && pause.trainer === "TRAINER_ROSE_2", "a revanche é com a segunda equipe");
  state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  state.frames = [];
  await resumeScript(host);
  assert.ok(!wantsRematch(state, "REMATCH_ROSE") && state.flags.includes(trainerFlag("TRAINER_ROSE_2")));
  await startScript(host, "Route118_EventScript_Rose", mapEntry);
  assert.ok(!state.script, "sem querer revanche, ela só conversa");
  assert.equal(state.frames.length, 1);
});

test("revanche: a equipe de cada fase, a última que ele venceu e o Wally só depois da Victory Road", async () => {
  const { host, state } = await makeHost("MAP_ROUTE118", ["FLAG_HAS_MATCH_CALL", ...BADGES]);
  const rose = rematchOf("REMATCH_ROSE")!;
  assert.equal(battledTeams(state, rose), 0);
  askIfDefeated(state, rose);
  assert.ok(!wantsRematch(state, rose.id), "quem nunca lutou não pede revanche");
  beat(state, "TRAINER_ROSE_1", "TRAINER_ROSE_2", "TRAINER_ROSE_3");
  assert.deepEqual([rematchTeam(state, "TRAINER_ROSE_1"), lastBeatenTeam(state, rose), battledTeams(state, rose)], ["TRAINER_ROSE_4", "TRAINER_ROSE_3", 3]);
  beat(state, "TRAINER_ROSE_4", "TRAINER_ROSE_5");
  assert.deepEqual([rematchTeam(state, "TRAINER_ROSE_1"), lastBeatenTeam(state, rose)], ["TRAINER_ROSE_5", "TRAINER_ROSE_5"], "vencidas todas, a última de novo");

  state.flags.push(registeredFlag("TRAINER_WALLY_VR_2"));
  countRematchStep(state, 255);
  updateRematchesOnMap(host, "MAP_VICTORY_ROAD_1F");
  assert.ok(!wantsRematch(state, "REMATCH_WALLY_VR"));
  state.flags.push("FLAG_DEFEATED_WALLY_VICTORY_ROAD");
  updateRematchesOnMap(host, "MAP_VICTORY_ROAD_1F");
  assert.ok(wantsRematch(state, "REMATCH_WALLY_VR"));
});

test("revanche dos líderes: a cada 20 batalhas depois da Liga, os menos vencidos primeiro, e a Roxanne luta em dupla", async () => {
  const { host, state, rolls } = await makeHost("MAP_RUSTBORO_CITY_GYM", BADGES);
  const leaders = MATCH_CALL.rematches.slice(65, 73);
  beat(state, ...leaders.map(({ trainers }) => trainers[0]!));
  for (let battle = 0; battle < 20; battle++) countBattle(host, "TRAINER");
  assert.deepEqual(matchCallOf(state).wants, {}, "antes da Liga ninguém pede");
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  beat(state, "TRAINER_BRAWLY_2");
  for (let battle = 0; battle < 19; battle++) countBattle(host, "TRAINER");
  rolls.push(30, 1);
  countBattle(host, "TRAINER");
  // sem New Mauville o Wattson não entra na conta, e o Brawly já perdeu uma revanche
  assert.deepEqual(matchCallOf(state).wants, { REMATCH_FLANNERY: 1 });
  for (let battle = 0; battle < 60; battle++) countBattle(host, "WILD");
  assert.deepEqual(matchCallOf(state).wants, { REMATCH_FLANNERY: 1, REMATCH_ROXANNE: 1 });
  assert.deepEqual([getVar(state, "SLIDEDEX_STAT_TOTAL_BATTLES"), getVar(state, "SLIDEDEX_STAT_TRAINER_BATTLES")], [100, 40]);

  await startScript(host, "RustboroCity_Gym_EventScript_Roxanne", mapEntry);
  const pause = state.script?.pause;
  assert.ok(pause?.kind === "battle" && pause.trainer === "TRAINER_ROXANNE_2");
});

test("Match Call: a ligação chega a cada 10 passos e 10 minutos, com 30% de chance, só ao ar livre e fora de uma viagem", async () => {
  const { host, state, rolls, clock } = await makeHost("MAP_ROUTE102", ["FLAG_HAS_MATCH_CALL"]);
  const map = world.maps.MAP_ROUTE102!;
  const walk = (roll: number, lead?: { ability: string }) => {
    rolls.splice(0, rolls.length, roll);
    return incomingCall(host, map, 10, lead);
  };
  assert.equal(walk(0), undefined, "ninguém registrado");
  state.flags.push(registeredFlag("TRAINER_ROSE_1"));
  assert.equal(walk(0), undefined, "os 10 minutos ainda não passaram");
  clock.minutes = 30;
  assert.equal(walk(3), undefined, "a chance é de 30%");
  assert.equal(walk(0), undefined, "e a contagem recomeça mesmo sem ligação");
  clock.minutes = 40;
  assert.equal(incomingCall(host, map, 9), undefined);
  assert.equal(incomingCall(host, map, 1), "REMATCH_ROSE");
  clock.minutes = 50;
  assert.equal(walk(5, { ability: "lightning-rod" }), "REMATCH_ROSE", "o Lightning Rod dobra a chance");
  clock.hours = 11;
  assert.equal(incomingCall(host, world.maps.MAP_PETALBURG_CITY_GYM!, 10), undefined);
  clock.hours = 12;
  state.map = "MAP_ROUTE118";
  assert.equal(incomingCall(host, world.maps.MAP_ROUTE118!, 10), undefined, "na mesma rota, só quem quer revanche liga");
  clock.hours = 13;
  matchCallOf(state).wants.REMATCH_ROSE = 1;
  assert.equal(incomingCall(host, world.maps.MAP_ROUTE118!, 10), "REMATCH_ROSE");
  await receiveCall(host, "REMATCH_ROSE");
  const [frame] = state.frames;
  assert.match(frame!.speaker!.name, /Rose$/);
  assert.equal(frame!.call, frame!.text.split("\n")[0], "a janela mostra a primeira página");
  assert.match(frame!.text, /Route 118/, "a fala de quem está na mesma rota");
});

test("Match Call: todas as falas dos 64 treinadores saem completas, em português, em qualquer sorteio", async () => {
  const { host, state, rolls } = await makeHost("MAP_ROUTE101", ["FLAG_HAS_MATCH_CALL", ...BADGES]);
  (state as { frontier?: object }).frontier = { records: { "tower-0-0": 21, "dome-0-1": 3, "pike-0-0": 14, "pyramid-0-0": 7, "factory-1-1": 1 } };
  beat(state, ...MATCH_CALL.callers.map(({ trainer }) => trainer));
  for (const { id } of MATCH_CALL.rematches.slice(0, 64)) {
    for (const start of [[1, 0], [1, 1], [1, 2], [0, 1], [0, 0, 0], [0, 0, 1], [0, 0, 2], [0, 0, 3]]) {
      rolls.splice(0, rolls.length, ...start);
      const text = await trainerCallText(host, id);
      assert.ok(text.length > 20 && !/[{}\\]|undefined|  | ,/.test(text), id + ": " + text);
    }
    matchCallOf(state).wants[id] = 1;
    state.map = rematchOf(id)!.map;
    assert.ok((await trainerCallText(host, id)).length > 20);
    state.map = "MAP_ROUTE101";
    delete matchCallOf(state).wants[id];
  }
  const asked = new Set<string>();
  for (let battles = 0; battles < 400; battles++) {
    state.vars.SLIDEDEX_STAT_TRAINER_BATTLES = battles;
    rolls.splice(0, rolls.length);
    await trainerCallText(host, "REMATCH_ROSE");
    if (wantsRematch(state, "REMATCH_ROSE")) asked.add("REMATCH_ROSE");
    delete matchCallOf(state).wants.REMATCH_ROSE;
  }
  assert.equal(asked.size, 1, "de outra rota, ela às vezes pede batalha e passa a querer revanche");
});

test("Match Call: os contatos da história, os líderes, o Birch, a página VER DADOS e o aviso de quem está ao lado", async () => {
  const { host, state } = await makeHost("MAP_RUSTBORO_CITY", ["FLAG_HAS_MATCH_CALL"]);
  assert.deepEqual(phoneBook(host).map(({ contact }) => contact?.id), ["MR_STONE"]);
  const [stone] = phoneBook(host);
  const first = await contactText(host, stone!.contact!);
  assert.ok(state.flags.includes("FLAG_ENABLE_MR_STONE_POKENAV"), "a primeira ligação marca a flag");
  assert.notEqual(await contactText(host, stone!.contact!), first);
  state.flags.push("FLAG_ENABLE_ROXANNE_MATCH_CALL", "FLAG_ENABLE_RIVAL_MATCH_CALL", "FLAG_ENABLE_PROF_BIRCH_MATCH_CALL", "FLAG_ENABLE_WALLY_MATCH_CALL", "FLAG_HIDE_MAUVILLE_CITY_WALLY", registeredFlag("TRAINER_ROSE_1"), registeredFlag("TRAINER_ROXANNE_1"));
  const book = phoneBook(host);
  assert.deepEqual(book.map(({ contact, rematch }) => contact?.id ?? rematch?.id), ["MR_STONE", "PROF_BIRCH", "MAY", "WALLY", "ROXANNE", "REMATCH_ROSE"], "a líder não aparece duas vezes");
  assert.deepEqual(book.map(({ section }) => section), ["MAPSEC_RUSTBORO_CITY", undefined, undefined, undefined, "MAPSEC_RUSTBORO_CITY", "MAPSEC_ROUTE_118"], "o Wally viajando não tem lugar");
  assert.equal(await entryName(host, book[5]!).then(({ name }) => name), "Rose");
  assert.deepEqual(book.map((entry) => checkTexts(host, entry)?.length), [undefined, undefined, 4, 4, 4, 4]);

  const roxanne = book[4]!.contact!;
  const said = [await contactText(host, roxanne)];
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  said.push(await contactText(host, roxanne));
  matchCallOf(state).wants.REMATCH_ROXANNE = 1;
  said.push(await contactText(host, roxanne));
  delete matchCallOf(state).wants.REMATCH_ROXANNE;
  beat(state, "TRAINER_ROXANNE_1", "TRAINER_ROXANNE_2");
  said.push(await contactText(host, roxanne));
  assert.equal(new Set(said).size, 4, "antes da Liga, depois dela, querendo revanche e já vencida numa");
  const rating = await contactText(host, book[1]!.contact!);
  assert.match(rating, /30/);
  assert.match(rating, /25/);

  openPokenav(state);
  const pause = state.script?.pause;
  assert.ok(pause?.kind === "pokenav");
  state.map = "MAP_ROUTE118";
  pause.view = { at: "calls", index: 5 };
  await callEntry(host, pause);
  assert.deepEqual(pause.view, { at: "calls", index: 5, mode: "close-by" });
  state.map = "MAP_RUSTBORO_CITY_GYM";
  pause.view = { at: "calls", index: 5 };
  await callEntry(host, pause);
  assert.match(pause.view.at === "calls" ? pause.view.call! : "", /\S/, "dentro de casa não há sinal");
});

test("PokéNav no bot: o tutorial só deixa ligar para o Sr. Stone, e o menu, o mapa, a condição, a busca, as fitas e a lista", async () => {
  await inRegion("hoenn", async () => {
    const data = await GameData.load();
    const db = await openDatabase("file::memory:");
    const trainers = new TrainerRepository(db);
    const pokemon = new PokemonRepository(db);
    const bag = new BagRepository(db);
    const game = new TrainerService(data, trainers, pokemon, bag);
    const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
    await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
    const opened = (await openSession(container, "u1", "May", null)) as Session;
    for (const dex of [252, 255]) await opened.host.giveMon(dex, 20);
    opened.state.map = "MAP_RUSTBORO_CITY";
    opened.state.flags.push("FLAG_HAS_MATCH_CALL", "FLAG_ADDED_MATCH_CALL_TO_POKENAV", "FLAG_SYS_RIBBON_GET", "FLAG_SYS_POKENAV_GET");
    opened.state.vars.VAR_RUSTBORO_CITY_STATE = 6;
    await startScript(opened.host, "RustboroCity_EventScript_MatchCallTutorial", mapEntry);
    while (opened.state.script?.pause?.kind !== "pokenav") {
      opened.state.frames = [];
      opened.state.vars.VAR_RESULT = 3;
      await resumeScript(opened.host);
    }
    await saveSession(opened);
    const { playButton } = await import("../../commands/game/play.js");
    let last = "";
    const send = async (args: string[], values?: string[]) => {
      await playButton.execute(
        {
          user: { id: "u1", username: "May" }, guildId: null, guild: null, channelId: "c", message: { id: "m1" }, deferred: false, replied: false, values,
          isStringSelectMenu: () => values !== undefined, isButton: () => values === undefined, isModalSubmit: () => false,
          async deferUpdate() {},
          async editReply(payload: { components: unknown[]; files?: unknown[] }) { last = JSON.stringify(payload.components); return { id: "m1" }; },
        } as never,
        ["u1", ...args],
        container,
      );
      return ((await openSession(container, "u1", "May", null)) as Session).state;
    };
    const view = (state: CampaignState) => (state.script?.pause?.kind === "pokenav" ? state.script.pause.view : undefined);
    const press = async (...args: string[]) => view(await send(["em", ...args]));
    assert.deepEqual(await press("off"), { at: "menu", menu: "main", cursor: 0 }, "no tutorial não dá para desligar");
    assert.deepEqual(await press("open", "hoenn-map"), { at: "menu", menu: "main", cursor: 0 });
    assert.deepEqual(await press("open", "match-call"), { at: "calls", index: 0 });
    assert.deepEqual(await press("back"), { at: "calls", index: 0 }, "nem voltar antes de ligar");
    await press("call");
    assert.match(last, /📞/);
    await press("back");
    assert.deepEqual(await press("back"), { at: "menu", menu: "main", cursor: 2 });
    const after = await send(["em", "off"]);
    assert.equal(view(after), undefined);
    assert.ok(after.frames.length > 0, "o script de Rustboro continua");

    const session = (await openSession(container, "u1", "May", null)) as Session;
    session.state.frames = [];
    session.state.script = undefined;
    await saveSession(session);
    assert.match(JSON.stringify((await buildScreen(session)).components), /f:pokenav/);
    await send(["field"], ["f:pokenav"]);
    assert.match(last, /attachment:\/\/pokenav/);
    await press("open", "hoenn-map");
    assert.match(last, /RUSTBORO/i);
    assert.match(last, /"label":"EVER GRANDE CITY"/, "o menu tem as cidades");
    assert.equal((await press("move", "0", "1"))?.at, "map");
    await press("zoom");
    await send(["em", "cell"], ["8,14"]);
    await press("back");
    await press("open", "condition");
    await press("open", "party");
    assert.deepEqual(view(await send(["em", "pick"], ["1"])), { at: "condition", index: 1 });
    await press("back");
    await press("open", "search");
    await press("open", "cute");
    assert.deepEqual(await press("see"), { at: "search", by: "cute", index: 0, open: true });
    await press("back");
    await press("back");
    await press("back");
    await press("back");
    assert.deepEqual(await press("open", "ribbons"), { at: "menu", menu: "main", cursor: 3, noRibbons: true }, "sem fitas, a tela avisa");
    const ribboned = await pokemon.party("u1");
    await pokemon.update(ribboned[1]!.id, { ...ribboned[1]!.data, ribbons: ["champion", "effort"] } as never);
    const kept = (await pokemon.party("u1"))[1]!.data as { ribbons?: string[] };
    if (kept.ribbons) {
      assert.deepEqual(await press("open", "ribbons"), { at: "ribbons", index: 0 });
      await press("see");
      assert.deepEqual(view(await send(["em", "ribbon"], ["effort"])), { at: "ribbons", index: 0, open: true, ribbon: "effort" });
      await press("back");
      await press("back");
      await press("back");
    }
    assert.equal((await send(["em", "off"])).script, undefined);
  });
});
