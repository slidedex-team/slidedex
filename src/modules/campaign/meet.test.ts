import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Guild } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { paths } from "../../shared/paths.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { arrive, walk } from "./engine.js";
import { isPresent, MEET_KEY, MEET_OPTIONS, meetDestination, meetProblem, meetTarget, meetWindow, NO_MEET_MAPS, playerSpot, PRESENCE_MS } from "./meet.js";
import { buildScreen, meetPlayers, openSession, routeLabels, saveSession, visibleRoutes, type Session } from "./service.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const noEncounters = { next32: () => 0xfffffffe };

let guilds = 0;
/** Um servidor de mentira onde u1 (leaf) e u2 (red) são membros (cada teste com o seu, por causa do cache de nomes). */
function fakeGuild(): Guild {
  const cache = new Map([
    ["u1", { user: { username: "leaf" } }],
    ["u2", { user: { username: "red" } }],
  ]);
  return { id: "meet-test-" + ++guilds, members: { cache, fetch: async () => undefined } } as unknown as Guild;
}

/** Dois saves em Pallet Town, na mesma tela, os dois com a Pokédex e 2 Pokémon e jogando agora. */
async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  const guild = fakeGuild();
  const sessions: Session[] = [];
  for (const [userId, name, gender, x, facing] of [
    ["u1", "Leaf", "female", 12, "left"],
    ["u2", "Red", "male", 8, "down"],
  ] as const) {
    await game.register(userId, { trainerId: userId === "u1" ? 1 : 3, secretId: 2 }, { gender, clockOffset: 0 });
    for (const species of [1, 16]) await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: 1 }), null);
    const session = (await openSession(container, userId, name, guild.id, guild)) as Session;
    session.state.map = "MAP_PALLET_TOWN";
    session.state.player = { x, y: 10, facing, elevation: 3 };
    session.state.flags.push("FLAG_SYS_POKEDEX_GET");
    await saveSession(session);
    await trainers.touch(userId);
    sessions.push(session);
  }
  return { container, session: sessions[0]!, other: sessions[1]! };
}

test("encontro no mapa: presença, o destino do lado dele e quem pode (Pokédex e 2 Pokémon, como a Union Room)", () => {
  const now = 1_000_000_000;
  assert.equal(isPresent(now - PRESENCE_MS, now), true);
  assert.equal(isPresent(now - PRESENCE_MS - 1, now), false, "quem saiu há mais de 30 min não conta");
  assert.equal(isPresent(null, now), false);
  const destination = meetDestination({ userId: "u2", name: "red", x: 8, y: 10 });
  assert.equal(destination.key, MEET_KEY + "u2");
  assert.equal(destination.label, "Falar com red");
  assert.deepEqual(destination.targets, [{ x: 8, y: 10 }]);
  // os 4 lados, sempre virado para ele
  assert.deepEqual(
    destination.goals.map(({ x, y, facing }) => x + "," + y + "," + facing).sort(),
    ["7,10,right", "8,11,up", "8,9,down", "9,10,left"].sort(),
  );
  assert.equal(meetTarget(destination.goals[0]!.arrival), "u2");
  assert.equal(meetTarget({ kind: "talk", object: "LOCALID_PALLET_FAT_MAN" }), undefined, "falar com gente do mapa não é encontro");
  assert.equal(meetProblem({ flags: [] }, 6), "no-dex");
  assert.equal(meetProblem({ flags: ["FLAG_SYS_POKEDEX_GET"] }, 1), "party");
  assert.equal(meetProblem({ flags: ["FLAG_SYS_POKEDEX_GET"] }, 2), undefined);
  for (const map of ["MAP_UNION_ROOM", "MAP_BATTLE_COLOSSEUM_2P", "MAP_TRADE_CENTER", "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F"]) assert.ok(NO_MEET_MAPS.has(map), map);
  // andando, o personagem fica no ponto de onde saiu (como o mapa desenha)
  const travel = { until: now + 1, arrival: { kind: "none" as const }, label: "", scene: { map: "MAP_ROUTE1", player: { x: 1, y: 2, facing: "up" as const }, objects: [] } };
  assert.equal(playerSpot({ map: "MAP_PALLET_TOWN", player: { x: 5, y: 5, facing: "down", elevation: 3 }, travel }, now).map, "MAP_ROUTE1");
  assert.equal(playerSpot({ map: "MAP_PALLET_TOWN", player: { x: 5, y: 5, facing: "down", elevation: 3 }, travel }, now + 1).map, "MAP_PALLET_TOWN");
  // a lista da tela não desenha CANCELAR nem SAIR: a saída é o botão Voltar
  assert.deepEqual(meetWindow().options, [...MEET_OPTIONS]);
  assert.ok(!meetWindow().options.some((option) => /cancel|sair/i.test(option)));
});

test('encontro no mapa: o outro jogador na tela vira "Falar com", o jogador anda até o lado dele e abre batalhar/trocar/cartão', async () => {
  const { session } = await setup();
  const routes = await visibleRoutes(session);
  const meet = routes.find((route) => route.destination.key === MEET_KEY + "u2");
  assert.ok(meet, "red aparece no menu do mapa");
  assert.equal(meet.destination.label, "Falar com red");
  assert.equal(routes[0], meet, "quem está por perto vem primeiro no menu");
  assert.deepEqual(routeLabels(routes).filter((label) => label.text === "red"), [], "o nome já está em cima dele (sem etiqueta repetida)");
  const body = json(await buildScreen(session));
  assert.match(body, /"label":"Falar com red"/);
  assert.match(body, /"value":"p:u2"/);
  const walked = walk(session.host, meet, noEncounters);
  assert.equal(meetTarget(walked.arrival), "u2");
  await arrive(session.host, walked.arrival);
  assert.deepEqual([session.state.player.x, session.state.player.y, session.state.player.facing], [9, 10, "left"], "do lado dele, virado para ele");
  assert.equal(session.state.script, undefined, "falar com outro jogador não roda script nenhum");
  const screen = await buildScreen(session, { meet: "u2" });
  const menu = json(screen);
  assert.match(menu, /red:\*\* Opa! Tem alguma coisa que você queria fazer\?/);
  for (const id of ["jg:u1:mbattle:u2:single", "jg:u1:mbattle:u2:double", "jg:u1:mtrade:u2", "jg:u1:mcard:u2", "jg:u1:stay"]) assert.ok(menu.includes('"custom_id":"' + id + '"'), id);
  assert.doesNotMatch(menu, /"disabled":true/);
  assert.doesNotMatch(menu, /Cancelar/);
  assert.equal(screen.files.length, hasAssets ? 1 : 0);
});

test("encontro no mapa: só quem jogou há pouco, tem Pokédex e 2 Pokémon, não está viajando e fora da Union Room", async () => {
  const { container, session, other } = await setup();
  assert.deepEqual((await meetPlayers(session)).map((player) => player.userId), ["u2"]);
  // saiu do bot há mais de 30 minutos: some do menu e a lista aberta avisa
  await container.trainers.touch("u2", Date.now() - PRESENCE_MS - 60_000);
  assert.deepEqual(await meetPlayers(session), []);
  assert.ok(!(await visibleRoutes(session)).some((route) => route.destination.key.startsWith(MEET_KEY)));
  assert.match(json(await buildScreen(session, { meet: "u2" })), /não está mais por aqui/);
  await container.trainers.touch("u2");
  assert.equal((await meetPlayers(session)).length, 1);
  // viajando (andando sozinho até outra cidade): não dá para batalhar nem trocar
  other.state.journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", until: Date.now() + 60_000 } as never;
  await saveSession(other);
  assert.deepEqual(await meetPlayers(session), []);
  delete other.state.journey;
  // sem a Pokédex, o 2º andar do Centro Pokémon ainda está "em ajustes"
  other.state.flags = other.state.flags.filter((flag) => flag !== "FLAG_SYS_POKEDEX_GET");
  await saveSession(other);
  assert.deepEqual(await meetPlayers(session), []);
  other.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await saveSession(other);
  assert.equal((await meetPlayers(session)).length, 1);
  // na Union Room a sala tem o menu dela
  for (const who of [session, other]) who.state.map = "MAP_UNION_ROOM";
  await saveSession(other);
  assert.deepEqual(await meetPlayers(session), []);
});

test("encontro no mapa: com 1 Pokémon só (o outro é ovo), batalhar e trocar ficam desativados e o cartão continua", async () => {
  const { container, session } = await setup();
  const party = await container.game.party("u1");
  await container.pokemon.update(party[1]!.id, { isEgg: true });
  const menu = json(await buildScreen(session, { meet: "u2" }));
  assert.match(menu, /pelo menos dois Pokémon/);
  for (const id of ["mbattle:u2:single", "mbattle:u2:double", "mtrade:u2"]) assert.match(menu, new RegExp('"custom_id":"jg:u1:' + id + '"[^{}]*"disabled":true'), id);
  assert.doesNotMatch(menu, /"custom_id":"jg:u1:mcard:u2"[^{}]*"disabled":true/);
});

test("encontro no mapa: a tela busca quem está por perto uma vez só (o menu e a imagem usam a mesma busca), e de novo depois que um save muda", async () => {
  const { container, session, other } = await setup();
  const repo = container.campaigns;
  let lookups = 0;
  for (const name of ["onMap", "traveling", "around"] as const) {
    const original = (repo as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>)[name]!.bind(repo);
    Object.assign(repo, { [name]: (...args: unknown[]) => (lookups++, original(...args)) });
  }
  const body = json(await buildScreen(session));
  assert.match(body, /"label":"Falar com red"/);
  assert.equal(lookups, 1, "uma consulta para o menu e a imagem");
  other.state.player = { ...other.state.player, x: 6 };
  await saveSession(other);
  assert.deepEqual((await meetPlayers(session)).map((player) => player.x), [6], "o save do outro mudou: busca de novo");
  assert.equal(lookups, 2);
});
