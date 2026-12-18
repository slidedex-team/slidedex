import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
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
import { avatarOf, freeSpot, isPresent, PLAYER_OBJECT, PRESENCE_MS, travelerSpot } from "./meet.js";
import { buildScreen, openSession, otherPlayers, saveSession, type Session } from "./service.js";
import { snapshot } from "./script.js";
import type { Journey } from "./state.js";
import { isSurfable, liveCell } from "./world.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const hasAssets = existsSync(path.join(paths.assets, "overworld"));
const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const OUT = path.join(paths.root, ".cache", "work", "live");

let guilds = 0;
function fakeGuild(): Guild {
  const cache = new Map([
    ["u1", { user: { username: "leaf" } }],
    ["u2", { user: { username: "red" } }],
  ]);
  return { id: "avatar-test-" + ++guilds, members: { cache, fetch: async () => undefined } } as unknown as Guild;
}

/** Dois saves em Pallet Town, na mesma tela, jogando agora: a leaf (u1) vê o red (u2). */
async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  const guild = fakeGuild();
  const sessions: Session[] = [];
  for (const [userId, name, gender, x] of [
    ["u1", "Leaf", "female", 12],
    ["u2", "Red", "male", 8],
  ] as const) {
    await game.register(userId, { trainerId: userId === "u1" ? 1 : 3, secretId: 2 }, { gender, clockOffset: 0 });
    for (const species of [1, 16]) await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: 1 }), null);
    const session = (await openSession(container, userId, name, guild.id, guild)) as Session;
    session.state.map = "MAP_PALLET_TOWN";
    session.state.player = { x, y: 10, facing: "down", elevation: 3 };
    session.state.flags.push("FLAG_SYS_POKEDEX_GET");
    await saveSession(session);
    await trainers.touch(userId);
    sessions.push(session);
  }
  return { viewer: sessions[0]!, mover: sessions[1]! };
}

/** Põe o red em (x, y) e salva, como o fim de uma caminhada. */
async function moveTo(session: Session, x: number, y = 10): Promise<void> {
  session.state.player = { ...session.state.player, x, y };
  await saveSession(session);
}

test("presença: 30 minutos desde a última ação no bot (dá para ficar lendo a tela sem sumir)", () => {
  const now = 1_000_000_000;
  assert.equal(PRESENCE_MS, 30 * 60_000);
  assert.equal(isPresent(now - 20 * 60_000, now), true, "parado lendo há 20 min continua no mapa");
  assert.equal(isPresent(now - PRESENCE_MS - 1, now), false);
});

test("o outro jogador aparece de Bicycle, surfando ou a pé como na tela dele, e não em cima de ninguém", async () => {
  const { viewer, mover } = await setup();
  const gfx = async () => (await otherPlayers(viewer, snapshot(viewer.host, ""))).objects.find((object) => object.id === PLAYER_OBJECT + "u2")?.gfx;
  assert.equal(await gfx(), "OBJ_EVENT_GFX_RED_NORMAL");
  mover.state.flags.push("FLAG_GOT_BICYCLE");
  await saveSession(mover);
  assert.equal(avatarOf(mover.host.world, mover.state), "bike");
  assert.equal(await gfx(), "OBJ_EVENT_GFX_RED_BIKE", "na rua, com a Bicycle, ele está pedalando");
  const map = viewer.host.world.maps.MAP_PALLET_TOWN!;
  let water: { x: number; y: number } | undefined;
  for (let y = 0; y < map.height && !water; y++) for (let x = 0; x < map.width && !water; x++) if (isSurfable(viewer.host.world, liveCell(map, undefined, x, y) ?? 0)) water = { x, y };
  assert.ok(water, "Pallet Town tem água");
  mover.state.surfing = true;
  await moveTo(mover, water.x, water.y);
  assert.equal(await gfx(), "OBJ_EVENT_GFX_RED_SURF", "na água, surfando");
  // andando: a tela mostra ele no ponto de onde saiu, como ele estava lá
  mover.state.surfing = false;
  mover.state.travel = { until: Date.now() + 60_000, label: "", arrival: { kind: "none" }, scene: { map: "MAP_PALLET_TOWN", player: { x: 8, y: 10, facing: "up" }, objects: [], avatar: "bike" } };
  await saveSession(mover);
  const walking = (await otherPlayers(viewer, snapshot(viewer.host, ""))).objects.find((object) => object.id === PLAYER_OBJECT + "u2");
  assert.deepEqual([walking?.x, walking?.y, walking?.gfx], [8, 10, "OBJ_EVENT_GFX_RED_BIKE"]);
  delete mover.state.travel;
  // no mesmo bloco da leaf (a mesma porta, o mesmo balcão): ele aparece no bloco livre do lado
  mover.state.flags = mover.state.flags.filter((flag) => flag !== "FLAG_GOT_BICYCLE");
  await moveTo(mover, 12, 10);
  const beside = (await otherPlayers(viewer, snapshot(viewer.host, ""))).objects.find((object) => object.id === PLAYER_OBJECT + "u2");
  assert.ok(beside, "não some");
  assert.equal(Math.abs(beside.x - 12) + Math.abs(beside.y - 10) >= 1, true);
  assert.ok(Math.abs(beside.x - 12) <= 1 && Math.abs(beside.y - 10) <= 1, "do lado");
  assert.deepEqual(freeSpot(viewer.host.world, "MAP_PALLET_TOWN", { x: 5, y: 5 }, []), { x: 5, y: 5 });
  if (hasAssets) {
    mkdirSync(OUT, { recursive: true });
    mover.state.flags.push("FLAG_GOT_BICYCLE");
    await moveTo(mover, 9, 10);
    const screen = await buildScreen(viewer);
    const file = screen.files[0] as unknown as { attachment: Buffer };
    writeFileSync(path.join(OUT, "mapa-outro-de-bicycle.png"), file.attachment);
  }
});

test("quem viaja aparece no ponto do caminho em que está (e some do lugar de onde saiu)", async () => {
  const { viewer, mover } = await setup();
  const clock = Date.now() - 60_000;
  const journey: Journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "c2", guildId: null, clock, until: Date.now() + 600_000, steps: 0, startedAt: clock };
  mover.state.journey = journey;
  const world = mover.host.world;
  assert.deepEqual(travelerSpot(world, "u2", mover.state, undefined, clock).player, { x: 8, y: 10, facing: "down" }, "na saída, onde estava");
  const later = travelerSpot(world, "u2", mover.state, undefined, clock + 60_000);
  assert.notDeepEqual([later.map, later.player.x, later.player.y], ["MAP_PALLET_TOWN", 8, 10], "um minuto depois já andou");
  const far = travelerSpot(world, "u2", mover.state, undefined, clock + 10 * 60_000);
  assert.notEqual(far.map, "MAP_PALLET_TOWN");
  await saveSession(mover);
  // a leaf em Route 1, onde o red está passando agora
  viewer.state.map = later.map;
  viewer.state.player = { x: later.player.x + 2, y: later.player.y, facing: "left", elevation: 3 };
  await saveSession(viewer);
  const seen = (await otherPlayers(viewer, snapshot(viewer.host, ""))).objects.find((object) => object.id === PLAYER_OBJECT + "u2");
  assert.ok(seen, "o viajante aparece no mapa por onde está passando");
  assert.equal(Math.abs(seen.x - later.player.x) + Math.abs(seen.y - later.player.y) <= 2, true);
});
