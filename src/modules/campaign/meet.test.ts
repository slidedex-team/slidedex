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
import { isPresent, meetProblem, PLAYER_OBJECT, playerSpot, PRESENCE_MS } from "./meet.js";
import { snapshot } from "./script.js";
import { buildScreen, openSession, otherPlayers, saveSession, visibleRoutes, type Session } from "./service.js";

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

test("encontro no mapa: presença, onde o outro aparece e quem pode (Pokédex e 2 Pokémon, como a Union Room)", () => {
  const now = 1_000_000_000;
  assert.equal(isPresent(now - PRESENCE_MS, now), true);
  assert.equal(isPresent(now - PRESENCE_MS - 1, now), false, "quem saiu há mais de 30 min não conta");
  assert.equal(isPresent(null, now), false);
  assert.equal(meetProblem({ flags: [] }, 6), "no-dex");
  assert.equal(meetProblem({ flags: ["FLAG_SYS_POKEDEX_GET"] }, 1), "party");
  assert.equal(meetProblem({ flags: ["FLAG_SYS_POKEDEX_GET"] }, 2), undefined);
  // andando, o personagem fica no ponto de onde saiu (como o mapa desenha)
  const travel = { until: now + 1, arrival: { kind: "none" as const }, label: "", scene: { map: "MAP_ROUTE1", player: { x: 1, y: 2, facing: "up" as const }, objects: [] } };
  assert.equal(playerSpot({ map: "MAP_PALLET_TOWN", player: { x: 5, y: 5, facing: "down", elevation: 3 }, travel }, now).map, "MAP_ROUTE1");
  assert.equal(playerSpot({ map: "MAP_PALLET_TOWN", player: { x: 5, y: 5, facing: "down", elevation: 3 }, travel }, now + 1).map, "MAP_PALLET_TOWN");
});

test("encontro no mapa: o outro jogador aparece na tela com o nome, mas não entra no menu do .jogar (é pelo mapa do site)", async () => {
  const { session } = await setup();
  const others = await otherPlayers(session, snapshot(session.host, ""));
  assert.deepEqual(others.objects.map((object) => [object.id, object.x, object.y]), [[PLAYER_OBJECT + "u2", 8, 10]]);
  assert.deepEqual(others.labels.map((label) => label.text), ["red"]);
  assert.ok(!(await visibleRoutes(session)).some((route) => /red/i.test(route.destination.label)));
  assert.doesNotMatch(json(await buildScreen(session)), /Falar com red|"value":"p:u2"/);
});

test("encontro no mapa: quem saiu do bot há mais de 30 minutos some da tela", async () => {
  const { container, session } = await setup();
  await container.trainers.touch("u2", Date.now() - PRESENCE_MS - 60_000);
  assert.deepEqual((await otherPlayers(session, snapshot(session.host, ""))).objects, []);
});
