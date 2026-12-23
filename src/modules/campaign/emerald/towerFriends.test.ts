import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../../../db/client.js";
import { CampaignRepository } from "../../../db/repositories/CampaignRepository.js";
import { TrainerRepository } from "../../../db/repositories/TrainerRepository.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { answerScript, startScript, type ScriptHost } from "../script.js";
import { choose, data, enterLobby, finish, foe, host, mon, pauseOf, startChallenge, texts, world } from "./frontierKit.js";
import { newHoennGame } from "../state.js";
import type { SavedApprentice } from "./apprentice.js";
import { finishWords } from "./easyChat.js";
import { currentKey, frontierPart, frontierState } from "./frontier.js";
import type { EmeraldContext } from "./parts.js";
import { frontierData } from "./frontierData.js";
import type { TowerFriend } from "./towerFriends.js";
import { tvOf } from "./tv.js";
import { mixRecords, type TrainerRecords } from "./tvMix.js";
import { visitorClass } from "./visitingHouse.js";

const FEELINGS = "BattleFrontier_BattleTowerLobby_EventScript_FeelingsMan";
const PARTNER_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_MULTI_PARTNER_ROOM";
const ROOM = "BattleFrontier_BattleTowerMultiPartnerRoom_EventScript_Partner";

async function win(player: ScriptHost): Promise<void> {
  await finish(player, 1);
  await settle(player);
  await answerScript(player, 0, mapEntry);
  await settle(player);
}

const friendMon = (species: number, level = 50): TowerFriend["party"][number] => ({ species, heldItem: "leftovers", moves: ["surf", "rest"], ppUps: [3, 0], level, evs: [0, 252, 6, 252, 0, 0], ivs: [31, 30, 29, 28, 27, 26], abilityNum: 0, personality: 77, otId: 55, nickname: "Bolha", friendship: 200 });
const friend = (userId: string, streak: number, extra: Partial<TowerFriend> = {}): TowerFriend => ({ userId, name: "ana_dex", facilityClass: frontierData().towerClasses.female[4]!, lvl: 0, streak, greeting: "Cheguei!", won: "Venci!", lost: "Perdi…", party: [friendMon(9), friendMon(131, 40), friendMon(134), friendMon(121)], ...extra });
const records = (userId: string, extra: Partial<TrainerRecords>): TrainerRecords => ({ userId, name: "ana_dex", shows: [], news: [], trends: [], ...extra });
const mix = async (player: ScriptHost, friends: TrainerRecords[]) => {
  player.serverRecords = async () => friends;
  await mixRecords(player, true);
};
const apprentice = (otId: number, number: number): SavedApprentice => ({ id: 3, lvl: 0, number, questions: 2, party: [1, 4, 7].map((species) => ({ species, item: null, moves: ["tackle"] })), otId, master: "M" + otId, speech: [] });

test("saguão da Tower: as três frases têm o padrão do jogo, e cada uma muda sozinha", async () => {
  const player = host();
  await enterLobby(player);
  for (const [option, type, before] of [["Vou batalhar agora!", 1, "Aí vou eu!"], ["Ganhei!", 2, "venci!!"], ["Perdi!", 3, "perdemos…"]] as const) {
    await startScript(player, FEELINGS, mapEntry);
    await settle(player);
    await choose(player, option);
    const pause = pauseOf(player);
    assert.ok(pause?.kind === "words" && pause.type === type, JSON.stringify(pause));
    assert.equal(player.state.battleWords?.[(["start", "won", "lost"] as const)[type - 1]!], undefined, before);
    assert.equal(finishWords(player, pause, ["Frase", String(type), ""]), undefined);
    await resumeScript(player);
    await settle(player);
    assert.equal(player.state.script, undefined);
  }
  assert.deepEqual(player.state.battleWords, { start: ["Frase", "1", ""], won: ["Frase", "2", ""], lost: ["Frase", "3", ""] });
});

test("Tower: quem para no meio do desafio deixa a equipe, a sequência e as frases para os outros", async () => {
  const player = host();
  player.trainerId = 7;
  player.state.battleWords = { start: ["Olá", "", "você"] };
  await startChallenge(player);
  await finish(player, 2);
  await settle(player);
  assert.equal(frontierState(player.state).record, undefined, "sem vencer nenhuma, nada é guardado");
  await startChallenge(player);
  await win(player);
  await win(player);
  await finish(player, 2);
  await settle(player);
  const show = () => tvOf(player.state).shows.filter((entry) => entry?.kind === "FRONTIER");
  assert.deepEqual(show().map((entry) => ({ ...entry, id: "" })), [{ kind: "FRONTIER", active: false, name: "Ash", trainerId: 7, id: "", streak: 2, facility: 1, species: [254, 257, 260] }], "o recorde vira programa para os outros");
  const record = frontierState(player.state).record!;
  const party = (await player.partyPokemon!()).slice(0, 3).map(({ data: owned }) => owned);
  assert.deepEqual([record.name, record.lvl, record.streak], ["Ash", 0, 2]);
  assert.equal(record.facilityClass, visitorClass(false, player.otId! & 0xffff, player.otId! >>> 16));
  assert.deepEqual([record.greeting, record.won, record.lost], ["Olá você", "Oba! Oba!! Eu venci!!", "Que pena… Nós perdemos…"]);
  assert.deepEqual(record.party.map(({ species, level, heldItem, personality, moves }) => ({ species, level, heldItem, personality, moves })), party.map((owned) => ({ species: owned.species, level: owned.level, heldItem: owned.heldItem, personality: owned.personality, moves: owned.moves.map(({ move }) => move) })));
});

test("TV: só um recorde novo, com mais de uma vitória, vira programa, e o novo tira o anterior", async () => {
  const player = host();
  const { state } = player;
  const frontier = frontierState(state);
  frontier.team = [mon(254, 50), mon(257, 50), mon(260, 50), mon(150, 50)];
  const air = async (facility: number, mode: number, streak: number) => {
    Object.assign(state.vars, { VAR_FRONTIER_FACILITY: facility, VAR_FRONTIER_BATTLE_MODE: mode });
    frontier.streaks[currentKey(state)] = streak;
    await frontierPart.command!({ host: player, state } as unknown as EmeraldContext, "frontier_checkairshow", []);
    return tvOf(state).shows.flatMap((show) => (show?.kind === "FRONTIER" ? [[show.facility, show.streak, show.species.length]] : []));
  };
  assert.deepEqual(await air(0, 0, 1), []);
  assert.deepEqual(await air(0, 1, 9), [[2, 9, 4]]);
  assert.deepEqual(await air(0, 1, 9), [[2, 9, 4]], "igual ao recorde não conta");
  // na ordem de FRONTIER_FACILITY_*: Tower Multi, Dome, Palace, Arena, Factory, Pike e Pyramid
  for (const [facility, mode, show, size] of [[0, 2, 3, 2], [1, 1, 6, 3], [2, 1, 12, 3], [3, 0, 10, 3], [4, 0, 7, 3], [5, 0, 9, 3], [6, 0, 13, 3]] as const) assert.deepEqual(await air(facility, mode, 5), [[show, 5, size]]);
});

test("Tower: o treinador recebido espera na sequência em que parou, com a equipe, o nível e as frases dele", async () => {
  const player = host();
  frontierState(player.state);
  await mix(player, [records("u2", { tower: friend("u2", 1) })]);
  assert.equal(player.state.frontier!.friends!.length, 1);
  await startChallenge(player);
  assert.ok(frontierState(player.state).opponent < 300);
  player.state.frames = [];
  await win(player);
  assert.equal(frontierState(player.state).opponent, 300);
  assert.match(texts(player), /Cheguei!/);
  assert.equal(player.state.vars.VAR_OBJ_GFX_ID_0, frontierData().classes[friend("u2", 1).facilityClass]!.gfx);
  const { foes, playerWon, playerLost } = foe(player);
  assert.equal(foes[0]!.name, "ana_dex");
  assert.deepEqual(foes[0]!.party.map(({ species, level, nickname }) => [species, level, nickname]), [[9, 50, "Bolha"], [131, 40, "Bolha"], [134, 50, "Bolha"]]);
  assert.deepEqual([playerWon, playerLost], [["Perdi…"], ["Venci!"]]);
});

test("Tower Multi: o treinador recebido é o oitavo candidato, sem Pokémon repetido, e luta no nível do desafio", async () => {
  const player = host([mon(9, 50), mon(130, 50)]);
  frontierState(player.state).friends = [friend("u2", 6)];
  await enterLobby(player);
  await startScript(player, "BattleFrontier_BattleTowerLobby_EventScript_MultisAttendant", mapEntry);
  await choose(player, "Desafiar");
  await choose(player, "Nível 50");
  player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2";
  await answerScript(player, 1, mapEntry);
  await choose(player, "Sim");
  await choose(player, "Sim");
  assert.equal(player.state.map, PARTNER_ROOM);
  const { partners } = frontierState(player.state);
  assert.equal(partners![6], null);
  const waiting = partners![7]!;
  assert.equal(waiting.trainer, 300);
  assert.ok(!waiting.mons.includes(0), "o Blastoise repetiria o do jogador");
  assert.ok(!player.state.flags.includes("FLAG_HIDE_BATTLE_TOWER_MULTI_BATTLE_PARTNER_ALT_2"));
  player.state.vars.VAR_LAST_TALKED = world.maps[PARTNER_ROOM]!.objects.find(({ script }) => script === ROOM + "8")!.id;
  player.state.frames = [];
  await startScript(player, ROOM + "8", mapEntry);
  const said = texts(player);
  assert.match(said, /ana_dex/);
  assert.ok(waiting.mons.every((member) => said.includes("#" + friend("u2", 6).party[member]!.species)), said);
  assert.ok(said.includes(data.move("surf")!.displayName));
  await choose(player, "Sim");
  const { partner } = foe(player);
  assert.equal(partner!.name, "ana_dex");
  assert.deepEqual(partner!.party.map(({ species, level }) => [species, level]), waiting.mons.map((member) => [friend("u2", 6).party[member]!.species, undefined]));
});

test("mistura da Tower: cinco lugares, o mesmo treinador no lugar dele e o de menor sequência sai; no meio do desafio nada muda", async () => {
  const player = host();
  const frontier = frontierState(player.state);
  for (const [index, streak] of [9, 3, 12, 8, 20].entries()) await mix(player, [records("u" + index, { tower: friend("u" + index, streak) })]);
  await mix(player, [records("u0", { tower: friend("u0", 30) })]);
  assert.deepEqual(frontier.friends!.map(({ streak }) => streak), [30, 3, 12, 8, 20]);
  await mix(player, [records("novo", { tower: friend("novo", 5) })]);
  assert.deepEqual(frontier.friends!.map(({ userId }) => userId), ["u0", "novo", "u2", "u3", "u4"]);
  frontier.status = 2;
  await mix(player, [records("outro", { tower: friend("outro", 50) })]);
  assert.ok(!frontier.friends!.some(({ userId }) => userId === "outro"));
});

test("mistura dos aprendizes: chegam o último formado e um recebido, sem repetir e sem tocar no do jogador", async () => {
  const player = host();
  const own = apprentice(player.otId!, 1);
  player.state.apprentices = [own, null, null, null];
  const offer = records("u2", { apprentices: { saved: [apprentice(50, 4), apprentice(50, 3), apprentice(60, 1), null], slot: 0 } });
  await mix(player, [offer]);
  const ids = () => player.state.apprentices!.map((saved) => saved && [saved.otId, saved.number]);
  assert.deepEqual(ids(), [[player.otId, 1], [60, 1], [50, 4], null]);
  assert.equal(player.state.apprenticeSlot, 2);
  await mix(player, [offer]);
  assert.deepEqual(ids(), [[player.otId, 1], [60, 1], [50, 4], null], "os mesmos não entram de novo");
  await mix(player, [records("u3", { apprentices: { saved: [apprentice(70, 1), null, null, null], slot: 0 } })]);
  assert.deepEqual(ids()[3], [70, 1]);
});

test("mistura da Battle Tower: a equipe, as frases e os aprendizes de um save saem do banco como foram guardados", async () => {
  const db = await openDatabase("file::memory:");
  for (const id of ["u1", "u2"]) await new TrainerRepository(db).create(id, { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const campaigns = new CampaignRepository(db);
  const player = host();
  const { userId: _, ...record } = friend("a", 12);
  const apprentice: SavedApprentice = { id: 3, lvl: 0, number: 1, questions: 5, party: [{ species: 9, item: "leftovers", moves: ["surf"] }], otId: 55, master: "ana_dex", speech: ["Venci!"] };
  const state = { ...newHoennGame(), frontier: { ...frontierState(player.state), record }, apprentices: [apprentice, null, null, null], apprenticeSlot: 2 };
  await campaigns.save("u1", state);
  await campaigns.save("u2", newHoennGame());
  const [row, ...others] = await campaigns.records();
  assert.equal(others.length, 0);
  assert.equal(row!.userId, "u1");
  assert.deepEqual(row!.tower, record);
  assert.deepEqual(row!.apprentices, { saved: state.apprentices, slot: 2 });
});
