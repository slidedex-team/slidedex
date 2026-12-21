import assert from "node:assert/strict";
import { test } from "node:test";
import { PermissionFlagsBits } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { arrive } from "../campaign/engine.js";
import { flyDestinations } from "../campaign/field.js";
import { advanceJourney, journeyBlocker, planJourney } from "../campaign/journey.js";
import type { ScriptHost } from "../campaign/script.js";
import { newGame, type Journey } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { moderationCommand } from "./commands.js";
import { closedText, GLOBAL, Moderation } from "./moderation.js";
import { placeFrom } from "./places.js";

const NOW = Date.now();
const world = loadWorld();

function host(): ScriptHost {
  const state = newGame();
  state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  state.flags.push("FLAG_SYS_B_DASH");
  const heal = world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_VIRIDIAN_CITY")!;
  state.map = "MAP_VIRIDIAN_CITY";
  state.player = { x: heal.x, y: heal.y, facing: "down", elevation: 3 };
  state.session = { objects: {}, hidden: [], shown: [] };
  return {
    world,
    state,
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    abilities: { moves: {}, rods: [], items: [] },
    itemName: (constant) => constant,
    speciesDex: () => 16,
    speciesName: () => "?",
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    async tradeMon() {},
    giveMon: async () => 1,
    async heal() {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
  };
}

test("lugares: o nome do jogo pega todos os andares, e o resto vira o tempo e o motivo", () => {
  const tower = placeFrom("pokemon tower 2h obras no servidor".split(" "));
  assert.ok(!("error" in tower));
  assert.equal(tower.place.label, "Pokémon Tower");
  assert.ok(tower.place.maps.includes("MAP_POKEMON_TOWER_1F") && tower.place.maps.includes("MAP_POKEMON_TOWER_7F"));
  assert.deepEqual(tower.rest, ["2h", "obras", "no", "servidor"]);
  const corner = placeFrom(["Game", "Corner"]);
  assert.ok(!("error" in corner) && corner.place.maps.includes("MAP_CELADON_CITY_GAME_CORNER"));
  const many = placeFrom(["viridian"]);
  assert.ok("error" in many && /Viridian City/.test(many.error) && /Viridian Forest/.test(many.error), "parecidos: pede o nome inteiro");
  assert.ok("error" in placeFrom(["lugar", "que", "nao", "existe"]));
});

test("lugares: fechar para o servidor, barrar um jogador, o que vence, o global e o que sobrevive ao reinício", async () => {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const moderation = new Moderation(rooms);
  const tower = placeFrom(["Pokémon", "Tower"]);
  const corner = placeFrom(["Game", "Corner"]);
  assert.ok(!("error" in tower) && !("error" in corner));
  await moderation.lock({ guildId: "g1", place: tower.place.key, label: tower.place.label, maps: tower.place.maps, by: "mod", at: NOW, until: NOW + 3_600_000, reason: "evento" });
  await moderation.lock({ guildId: "g1", place: corner.place.key, label: corner.place.label, maps: corner.place.maps, userId: "u1", by: "mod", at: NOW });
  const u1 = await moderation.closedMaps("u1", "g1", NOW);
  assert.ok(u1.has("MAP_POKEMON_TOWER_3F") && u1.has("MAP_CELADON_CITY_GAME_CORNER"));
  assert.match(closedText(u1.get("MAP_CELADON_CITY_GAME_CORNER")!), /fechado para você/);
  assert.match(closedText(u1.get("MAP_POKEMON_TOWER_3F")!), /fechado neste servidor pela moderação, até .* Motivo: evento/);
  const u2 = await moderation.closedMaps("u2", "g1", NOW);
  assert.ok(u2.has("MAP_POKEMON_TOWER_3F") && !u2.has("MAP_CELADON_CITY_GAME_CORNER"), "a barreira é só do u1");
  assert.equal((await moderation.closedMaps("u1", "g2", NOW)).size, 0, "outro servidor não fecha nada");
  assert.ok(!(await moderation.closedMaps("u2", "g1", NOW + 3_600_001)).has("MAP_POKEMON_TOWER_3F"), "venceu");
  await moderation.lock({ guildId: GLOBAL, place: "route 1", label: "Route 1", maps: ["MAP_ROUTE1"], by: "dono", at: NOW });
  assert.ok((await moderation.closedMaps("u9", "g7", NOW)).has("MAP_ROUTE1"), "o global vale em todo servidor");

  // o envio ao site só procura o servidor do jogador se algum lugar fechado depende dele
  assert.equal(await moderation.guildScoped("u1", NOW), true, "a barreira do u1 no g1");
  assert.equal(await moderation.guildScoped("u9", NOW), false, "o do g1 que venceu saiu; o global vale em qualquer servidor");
  const fresh = new Moderation(new RoomRepository(await openDatabase("memory:")));
  await fresh.lock({ guildId: GLOBAL, place: "route 1", label: "Route 1", maps: ["MAP_ROUTE1"], by: "dono", at: NOW });
  await fresh.lock({ guildId: "g1", place: corner.place.key, label: corner.place.label, maps: corner.place.maps, userId: "u1", by: "mod", at: NOW });
  await fresh.lock({ guildId: "g2", place: tower.place.key, label: tower.place.label, maps: tower.place.maps, by: "mod", at: NOW, until: NOW + 1000 });
  assert.equal(await fresh.guildScoped("u2", NOW + 1000), false, "só o global e a barreira de outro jogador: o servidor não muda nada");
  assert.equal(await fresh.guildScoped("u2", NOW), true);
  assert.equal(await fresh.guildScoped("u1", NOW + 1000), true);

  const again = new Moderation(rooms);
  assert.ok((await again.closedMaps("u1", "g1", NOW)).has("MAP_CELADON_CITY_GAME_CORNER"), "o bot reiniciou e continua fechado");
  assert.equal((await again.unlock("g1", corner.place.key, "u1", "mod", NOW + 1))?.label, "Game Corner");
  assert.equal(await again.unlock("g1", corner.place.key, "u1", "mod", NOW + 2), undefined, "já estava liberado");
  assert.deepEqual((await again.logs("g1")).map((entry) => entry.action), ["liberar", "fechar", "barrar", "fechar"]);
});

test("lugares: o .adm fechar, fechados, barrar, liberar, abrir e o registro", async () => {
  const moderation = new Moderation();
  const container = { moderation, config: { discord: { prefix: "." } }, logger: { info: () => undefined }, permissions: { isOwner: (id: string) => id === "dono" } } as unknown as Container;
  const message = (author: string, perms: bigint[] = []) => ({ author: { id: author }, member: { permissions: { has: (flag: bigint) => perms.includes(flag) } }, guild: { id: "g1", members: { fetch: async () => null } } }) as never;
  const mod = message("mod", [PermissionFlagsBits.ManageGuild]);
  assert.equal((await moderationCommand(container, message("qualquer"), ["fechar", "Game", "Corner"])).ok, false, "sem permissão");
  assert.equal((await moderationCommand(container, mod, ["fechar", "Game", "Corner", "global"])).ok, false, "global só o dono");
  const closed = await moderationCommand(container, mod, ["fechar", "Pokémon", "Tower", "2h", "evento", "de", "Halloween"], NOW);
  assert.ok(closed.ok && /Ninguém deste servidor entra mais em \*\*Pokémon Tower\*\*/.test(closed.text) && /Motivo:\*\* evento de Halloween/.test(closed.text), closed.text);
  assert.ok((await moderationCommand(container, mod, ["barrar", "<@111111111111111111>", "Game", "Corner", "7d"], NOW)).ok);
  const list = (await moderationCommand(container, mod, ["fechados"], NOW)).text;
  assert.match(list, /\*\*Pokémon Tower\*\* para o servidor.*evento de Halloween/);
  assert.match(list, /\*\*Game Corner\*\* só para <@111111111111111111>/);
  assert.equal((await moderationCommand(container, mod, ["abrir", "Game", "Corner"], NOW)).ok, false, "o Game Corner não está fechado para o servidor");
  assert.ok((await moderationCommand(container, mod, ["liberar", "<@111111111111111111>", "Game", "Corner"], NOW + 1)).ok);
  assert.ok((await moderationCommand(container, mod, ["abrir", "pokemon", "tower"], NOW + 2)).ok);
  assert.match((await moderationCommand(container, mod, ["fechados"], NOW + 3)).text, /Nenhum lugar está fechado/);
  const log = (await moderationCommand(container, mod, ["registro"])).text;
  assert.match(log, /abriu \*\*Pokémon Tower\*\*[\s\S]*liberou <@111111111111111111> em \*\*Game Corner\*\*/);
  assert.match(log, /barrou <@111111111111111111> de \*\*Game Corner\*\*, até/);
  assert.match(log, /fechou \*\*Pokémon Tower\*\*, até .* · evento de Halloween/);
  assert.match((await moderationCommand(container, mod, ["destravar"])).text, /Uso:/);
});

test("lugares: o lugar fechado não entra no caminho da viagem, a porta não deixa entrar e o Fly não vai", async () => {
  const open = host();
  const plan = planJourney(open, { map: "MAP_PEWTER_CITY" })!;
  const crossing = plan.legs.map((leg) => leg.goal.arrival).find((arrival) => arrival.kind === "connection" && arrival.map === "MAP_ROUTE2");
  assert.ok(crossing, "o caminho normal passa pela Route 2");

  const closed = host();
  closed.closed = new Map([["MAP_ROUTE2", "🚧 **Route 2** está fechado neste servidor pela moderação, sem prazo."]]);
  assert.equal(planJourney(closed, { map: "MAP_PEWTER_CITY" }), null, "sem a Route 2 não há caminho até Pewter");
  assert.match(journeyBlocker(closed, { map: "MAP_ROUTE2" }), /Route 2\*\* está fechado/);
  const result = await arrive(closed, crossing!);
  assert.match(result.closed ?? "", /fechado/);
  assert.equal(closed.state.map, "MAP_VIRIDIAN_CITY", "ficou na divisa");
  const journey = { key: "MAP_PEWTER_CITY", label: "Pewter City", map: "MAP_PEWTER_CITY", channelId: "1", guildId: "g1", clock: 0, steps: 0, startedAt: 0 } as Journey;
  const stop = await advanceJourney(closed, journey, Number.MAX_SAFE_INTEGER, undefined);
  assert.equal(stop?.kind, "closed", "a viagem para avisando do lugar fechado");

  closed.state.flags.push("FLAG_WORLD_MAP_PEWTER_CITY", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  closed.closed = new Map([["MAP_PEWTER_CITY", "fechado"]]);
  const fly = flyDestinations(closed).map((entry) => entry.label);
  assert.ok(fly.includes("Viridian City") && !fly.includes("Pewter City"), fly.join(", "));
});
