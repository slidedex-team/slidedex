import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, settle } from "../engine.js";
import { answerScript, startScript } from "../script.js";
import { choose, data, enterLobby, finish, foe, host, mon, pauseOf, texts, world } from "./frontierKit.js";
import { frontierState, winStreak } from "./frontier.js";
import { frontierData } from "./frontierData.js";
import { spreadEvs, trainerIvs } from "./frontierParty.js";
import type { SavedApprentice } from "./apprentice.js";
import type { TowerPartner } from "./towerPartners.js";

const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_LOBBY";
const PARTNER_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_MULTI_PARTNER_ROOM";
const BATTLE_ROOM = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_MULTI_BATTLE_ROOM";
const ROOM = "BattleFrontier_BattleTowerMultiPartnerRoom_EventScript_";

type Player = ReturnType<typeof host>;

async function toPartnerRoom(player: Player): Promise<void> {
  await enterLobby(player);
  await startScript(player, "BattleFrontier_BattleTowerLobby_EventScript_MultisAttendant", mapEntry);
  await choose(player, "Desafiar");
  await choose(player, "Nível 50");
  assert.deepEqual(pauseOf(player), { kind: "party", purpose: "half", frontier: { size: 2, lvl: 0 } });
  player.state.strVars.SLIDEDEX_HALF_PARTY = "1,2";
  await answerScript(player, 1, mapEntry);
  await choose(player, "Sim");
  await choose(player, "Sim");
  assert.equal(player.state.map, PARTNER_ROOM);
}

/** Conversa com o candidato do lugar, de frente para ele. */
async function talk(player: Player, spot: number): Promise<void> {
  const people = world.maps[PARTNER_ROOM]!.objects.filter((object) => object.script.startsWith(ROOM + "Partner"));
  player.state.vars.VAR_LAST_TALKED = people[spot]!.id;
  player.state.frames = [];
  await startScript(player, ROOM + "Partner" + (spot + 1), mapEntry);
}

test("Multi: seis candidatos de classes diferentes, sem espécie repetida entre eles, cada um com a sua fala", async () => {
  const player = host([mon(143, 50), mon(130, 50)]);
  await toPartnerRoom(player);
  const { mons, trainers } = frontierData();
  const partners = frontierState(player.state).partners! as TowerPartner[];
  assert.equal(partners.length, 6);
  assert.equal(new Set(partners.map(({ trainer }) => trainers[trainer]!.facilityClass)).size, 6);
  const species = partners.flatMap(({ mons: pair }) => pair.map((id) => mons[id]!.species));
  assert.equal(new Set(species).size, 12);
  assert.ok(!species.slice(1).some((dex) => dex === 143 || dex === 130), "ninguém traz o Pokémon do jogador");
  for (const [spot, { trainer, mons: pair }] of partners.entries()) {
    const { facilityClass, name, set } = trainers[trainer]!;
    assert.ok(pair.every((id) => frontierData().monSets[set]!.includes(id) && id <= 849));
    assert.equal(player.state.vars["VAR_OBJ_GFX_ID_" + spot], frontierData().classes[facilityClass]!.gfx);
    await talk(player, spot);
    const said = texts(player);
    assert.doesNotMatch(said, /STR_VAR|undefined/);
    assert.ok(said.toLowerCase().includes(name.toLowerCase()), name + " em " + said);
    for (const id of pair) {
      assert.ok(said.includes("#" + mons[id]!.species));
      assert.ok(said.includes(data.move(mons[id]!.moves[0]!)!.displayName));
    }
    await choose(player, "Não");
    assert.equal(player.state.script, undefined);
    assert.equal(player.state.map, PARTNER_ROOM);
  }
});

test("Multi: o escolhido luta o desafio inteiro, contra catorze treinadores diferentes", async () => {
  const player = host([mon(143, 50, "leftovers"), mon(130, 48), mon(94, 50)]);
  await toPartnerRoom(player);
  const frontier = frontierState(player.state);
  const chosen = structuredClone(frontier.partners![2]!);
  await talk(player, 2);
  await choose(player, "Sim");
  assert.equal(player.state.map, BATTLE_ROOM);
  assert.deepEqual(frontier.partner, chosen);
  assert.equal(new Set(frontier.trainers).size, 14);
  assert.ok(!frontier.trainers.includes(chosen.trainer));
  const { classes, mons, trainers } = frontierData();
  assert.equal(player.state.vars.VAR_OBJ_GFX_ID_E, classes[trainers[chosen.trainer]!.facilityClass]!.gfx);
  for (let battle = 0; battle < 7; battle++) {
    const current = foe(player);
    assert.equal(frontier.team!.length, 2);
    assert.deepEqual([frontier.opponent, frontier.opponentB], frontier.trainers.slice(battle * 2, battle * 2 + 2));
    assert.deepEqual(current.foes.map(({ name }) => name), [frontier.opponent, frontier.opponentB!].map((id) => trainers[id]!.name));
    const enemies = current.foes.flatMap(({ party }) => party);
    assert.equal(enemies.length, 4);
    assert.equal(new Set(enemies.map((member) => member.species)).size, 4);
    const items = enemies.flatMap((member) => member.heldItem ?? []);
    assert.equal(new Set(items).size, items.length);
    const partner = current.partner!;
    assert.equal(partner.name, trainers[chosen.trainer]!.name);
    assert.deepEqual(
      partner.party.map(({ species, heldItem, moves, evs, ivs, personality }) => ({ species, heldItem, moves, evs, iv: ivs[0], nature: personality % 25 })),
      chosen.mons.map((id) => ({ species: mons[id]!.species, heldItem: mons[id]!.item, moves: mons[id]!.moves, evs: spreadEvs(mons[id]!.evs), iv: trainerIvs(chosen.trainer), nature: mons[id]!.nature })),
    );
    player.state.frames = [];
    await finish(player, 1);
    if (battle < 6) await choose(player, "Continuar");
  }
  assert.equal(player.state.map, LOBBY);
  assert.equal(winStreak(player.state), 7);
  assert.equal(frontier.records["tower-2-0"], 7);
  assert.equal(frontier.points, frontierData().battlePoints[0]![0]![2]);
  assert.equal(frontier.team, undefined);
});

test("Multi: quem descansa volta com o mesmo parceiro, e quem perde escolhe outro", async () => {
  const player = host([mon(143, 50), mon(130, 48)]);
  await toPartnerRoom(player);
  await talk(player, 0);
  await choose(player, "Sim");
  const frontier = frontierState(player.state);
  const { partner } = frontier;
  await finish(player, 1);
  const next = frontier.trainers.slice(2, 4);
  await choose(player, "Descansar");
  await choose(player, "Sim");
  assert.equal(pauseOf(player)?.kind, "frontier");
  assert.equal(player.state.map, LOBBY);
  await answerScript(player, 0, mapEntry);
  await enterLobby(player);
  const inside = () => player.state.map === BATTLE_ROOM;
  for (let step = 0; step < 6 && !inside(); step++) await choose(player, "Sim");
  assert.ok(inside());
  if (pauseOf(player)?.kind === "choice") await choose(player, "Continuar");
  assert.deepEqual(frontier.partner, partner);
  assert.deepEqual([frontier.opponent, frontier.opponentB], next);
  assert.ok(foe(player).partner);
  await finish(player, 2);
  assert.equal(player.state.map, LOBBY);
  assert.equal(frontier.team, undefined);
  await toPartnerRoom(player);
  assert.equal(frontier.partners!.length, 6);
});

const graduate = (species: number[], questions = 2): SavedApprentice => ({ id: 3, lvl: 0, number: 2, questions, party: species.map((dex) => ({ species: dex, item: null, moves: ["tackle", "growl"] })), otId: 9, master: "Ash", speech: [] });

test("Multi: o aprendiz formado espera na sala, fala do mestre e luta com dois dos três dele", async () => {
  const player = host([mon(143, 50), mon(130, 50)]);
  player.state.apprentices = [graduate([1, 4, 7]), graduate([143, 4, 7]), null, null];
  await toPartnerRoom(player);
  const frontier = frontierState(player.state);
  const waiting = structuredClone(frontier.partners![6]!);
  assert.equal(waiting.trainer, 400, "o que tem Snorlax não aparece para quem leva um");
  assert.ok(!player.state.flags.includes("FLAG_HIDE_BATTLE_TOWER_MULTI_BATTLE_PARTNER_ALT_1"));
  assert.ok(player.state.flags.includes("FLAG_HIDE_BATTLE_TOWER_MULTI_BATTLE_PARTNER_ALT_2"));
  await talk(player, 6);
  assert.match(texts(player), /Ash/);
  assert.doesNotMatch(texts(player), /STR_VAR|undefined/);
  await choose(player, "Sim");
  const { partner } = foe(player);
  assert.deepEqual(partner!.party.map(({ species }) => species), waiting.mons.map((member) => [1, 4, 7][member]));
  assert.notEqual(waiting.mons[0], waiting.mons[1]);
});

test("Multi: o aprendiz de sequência mais alta ainda não aparece, e desistir na sala volta para o saguão", async () => {
  const player = host([mon(143, 50), mon(130, 50)]);
  player.state.apprentices = [graduate([1, 4, 7], 9), null, null, null];
  await toPartnerRoom(player);
  assert.equal(frontierState(player.state).partners!.length, 6);
  await startScript(player, ROOM + "Attendant", mapEntry);
  await choose(player, "Sim");
  await settle(player);
  assert.equal(player.state.map, LOBBY);
  assert.equal(player.state.script, undefined);
});
