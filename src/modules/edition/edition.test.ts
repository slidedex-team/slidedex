import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseEdition, siteEdition } from "../../commands/game/edition.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { SaveRepository } from "../../db/saves.js";
import { EDITIONS, editionOf, editionsOf, type EditionId } from "../../domain/games.js";
import { createPokemon, settledIn } from "../../domain/pokemon/create.js";
import { pokemonStats } from "../../domain/pokemon/stats.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { withEdition } from "../campaign/edition.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { weeklyPool } from "../chat/pool.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { outbreakFor, OUTBREAKS } from "../events/rules.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { isPostGame } from "../region/postGame.js";
import { editionFacts } from "./facts.js";

const data = await GameData.load();
const PLAYER = "223456789012345678";
const constant = (species: string) => species.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-");
const landOf = (edition: EditionId, map: string) => withEdition(loadWorld(EDITIONS[edition].region), edition).maps[map]!.encounters?.land?.mons.map((mon) => mon.species) ?? [];

async function setup() {
  const db = await openDatabase("file::memory:");
  const saves = new SaveRepository(db);
  await saves.load();
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data, saves, trainers, pokemon, bag, game, emojis: new EmojiRegistry(), pokedex: new PokedexRepository(db),
    battles: new BattleRepository(db), campaigns: new CampaignRepository(db), rooms: new RoomRepository(db), teamBattles: new TeamBattleRepository(db),
    permissions: { isOwner: () => false },
    config: { discord: { prefix: "." } }, logger: { info() {}, warn() {}, error: console.error },
  } as unknown as Container;
  await game.register(PLAYER, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 90 });
  return container;
}

test("versões: o save de antes joga como a versão de base, no mesmo mundo", () => {
  assert.equal(editionOf(newGame()), "firered");
  assert.equal(editionOf({ region: "hoenn" }), "emerald");
  assert.equal(editionOf({ edition: "ruby" }), "firered", "a versão de outra região não vale");
  const world = loadWorld();
  assert.equal(withEdition(world, "firered"), world);
});

test("versões: o mato muda com a versão, e o mundo de base fica como estava", () => {
  const before = JSON.stringify(loadWorld().maps["MAP_ROUTE24"]!.encounters);
  assert.ok(landOf("firered", "MAP_ROUTE24").includes("SPECIES_ODDISH"));
  assert.ok(!landOf("firered", "MAP_ROUTE24").includes("SPECIES_BELLSPROUT"));
  assert.ok(landOf("leafgreen", "MAP_ROUTE24").includes("SPECIES_BELLSPROUT"));
  assert.ok(!landOf("leafgreen", "MAP_ROUTE24").includes("SPECIES_ODDISH"));
  assert.equal(JSON.stringify(loadWorld().maps["MAP_ROUTE24"]!.encounters), before);
});

test("versões: o que uma tem de exclusivo é o que falta na outra", () => {
  const names = (mons: { species: string }[]) => mons.map((mon) => mon.species).sort();
  assert.deepEqual(names(editionFacts("firered").only), names(editionFacts("leafgreen").missing));
  assert.deepEqual(names(editionFacts("leafgreen").only), names(editionFacts("firered").missing));
  assert.deepEqual(editionFacts("leafgreen").prizes.map((prize) => [prize.species, prize.coins]), [["SPECIES_ABRA", 120], ["SPECIES_CLEFAIRY", 750], ["SPECIES_PINSIR", 2500], ["SPECIES_DRATINI", 4600], ["SPECIES_PORYGON", 6500]]);
});

test("versões: em Hoenn, a equipe, o lendário, quem vaga e as trocas são os de cada uma", () => {
  const story = (edition: EditionId) => editionFacts(edition).story;
  assert.deepEqual(story("ruby"), { teams: ["magma"], legend: "SPECIES_GROUDON", roamers: ["SPECIES_LATIOS"] });
  assert.deepEqual(story("sapphire"), { teams: ["aqua"], legend: "SPECIES_KYOGRE", roamers: ["SPECIES_LATIAS"] });
  assert.deepEqual(story("emerald")!.roamers, ["SPECIES_LATIAS", "SPECIES_LATIOS"]);
  assert.equal(story("firered"), undefined);
  // o que o menu promete está no mundo da versão
  for (const edition of ["ruby", "sapphire"] as const) {
    const { scripts } = withEdition(loadWorld("hoenn"), edition).scripts;
    assert.ok(Object.entries(scripts).some(([label, commands]) => label.startsWith("RS_") && commands.some(([op, species]) => op === "setwildbattle" && species === story(edition)!.legend)));
  }
  assert.deepEqual(editionFacts("ruby").trades, [{ wanted: "SPECIES_SLAKOTH", given: "SPECIES_MAKUHITA", place: "Rustboro City" }, { wanted: "SPECIES_PIKACHU", given: "SPECIES_SKITTY", place: "Fortree City" }, { wanted: "SPECIES_BELLOSSOM", given: "SPECIES_CORSOLA", place: "Pacifidlog Town" }]);
  assert.deepEqual(editionFacts("emerald").trades.map((trade) => trade.given), ["SPECIES_SEEDOT", "SPECIES_PLUSLE", "SPECIES_HORSEA"]);
});

test("versões: o que só aparece depois da Liga vem separado do que se pega na história", () => {
  const { only } = editionFacts("firered");
  const names = (later: boolean) => only.filter((mon) => Boolean(mon.postGame) === later).map((mon) => mon.species);
  assert.ok(names(false).includes("SPECIES_EKANS") && names(false).includes("SPECIES_GROWLITHE"));
  assert.ok(names(true).includes("SPECIES_SKARMORY") && names(true).includes("SPECIES_DELIBIRD"));
  assert.deepEqual(only.map((mon) => Boolean(mon.postGame)), [...only.map((mon) => Boolean(mon.postGame))].sort((a, b) => Number(a) - Number(b)));
  assert.ok(isPostGame("MAP_CERULEAN_CAVE_1F", "kanto") && isPostGame("MAP_SIX_ISLAND_GREEN_PATH", "kanto") && isPostGame("MAP_MT_EMBER_RUBY_PATH_1F", "kanto"));
  assert.ok(!isPostGame("MAP_ONE_ISLAND_KINDLE_ROAD", "kanto") && !isPostGame("MAP_THREE_ISLAND_BERRY_FOREST", "kanto") && !isPostGame("MAP_MT_EMBER_EXTERIOR", "kanto") && !isPostGame("MAP_SAFARI_ZONE_NORTH", "kanto"));
});

test("versões: o Pokémon da semana vive no mato da história nas duas versões, para todo mundo ter como achar", () => {
  const pool = weeklyPool(data);
  const common = pool.filter((entry) => entry.weight >= 3);
  assert.ok(common.length >= 20, "variedade: " + common.length);
  const maps = Object.keys(loadWorld().maps).filter((map) => !isPostGame(map, "kanto"));
  for (const edition of editionsOf("kanto")) {
    const living = new Set(maps.flatMap((map) => landOf(edition, map)).map((name) => data.species(constant(name))!.dex));
    assert.deepEqual(pool.map((entry) => entry.dex).filter((dex) => !living.has(dex)), [], edition);
  }
});

test("versões: o Surto traz, em cada versão, um Pokémon que não vive naquele mato", () => {
  for (const outbreak of OUTBREAKS) for (const edition of editionsOf("kanto")) {
    const { species } = outbreakFor(outbreak, edition);
    assert.ok(data.species(constant(species)), species);
    assert.ok(!landOf(edition, outbreak.map).includes(species), edition + ": " + species + " já vive em " + outbreak.map);
  }
});

test("versões: escolher não mexe em nada do progresso de quem já joga, e vale uma vez só", async () => {
  const container = await setup();
  const fresh = newGame();
  const state = { ...fresh, flags: [...fresh.flags, "FLAG_BADGE01_GET", "FLAG_SYS_POKEDEX_GET"], vars: { ...fresh.vars, VAR_MAP_SCENE_PALLET_TOWN_OAK: 2 }, map: "MAP_ROUTE3", player: { x: 10, y: 8, facing: "left" as const, elevation: 3 } };
  await container.campaigns.save(PLAYER, state);
  await container.trainers.setMoney(PLAYER, 4321);
  await container.bag.add(PLAYER, "poke-ball", 7);
  const otId = container.game.otId((await container.trainers.find(PLAYER))!);
  await container.game.addPokemon(PLAYER, createPokemon(data, { species: 25, level: 20, versionGroup: "firered-leafgreen", otId }, seededRng(1)), null);
  const snapshot = async () => {
    const { edition, ...rest } = (await container.campaigns.get(PLAYER))!.state;
    return { edition, rest: JSON.stringify([rest.map, rest.player, rest.flags, rest.vars]), money: (await container.trainers.find(PLAYER))!.money, bag: JSON.stringify(await container.bag.get(PLAYER)), party: JSON.stringify((await container.pokemon.party(PLAYER)).map((owned) => owned.data)) };
  };
  const before = await snapshot();
  assert.equal(before.edition, undefined);
  const ash = { id: PLAYER, username: "ash" };
  assert.match(JSON.stringify(await chooseEdition(container, ash, "ruby")), /outra região/);
  assert.deepEqual(await chooseEdition(container, ash, "leafgreen"), { edition: "leafgreen" });
  assert.deepEqual(await snapshot(), { ...before, edition: "leafgreen" });
  assert.match(JSON.stringify(await chooseEdition(container, ash, "firered")), /já escolheu/);
  assert.equal((await snapshot()).edition, "leafgreen");
});

test("versões: o pedido do site escolhe do mesmo jeito, e só aceita uma versão que existe", async () => {
  const container = await setup();
  await container.campaigns.save(PLAYER, newGame());
  const client = { users: { fetch: async () => ({ id: PLAYER, username: "ash" }) } } as never;
  const ask = (item?: string) => siteEdition(client, container, { id: "a", userId: PLAYER, acao: "versao", at: 0, ...(item ? { item } : {}) });
  assert.match(JSON.stringify(await ask("yellow")), /Escolha uma das versões/);
  assert.deepEqual(await ask("leafgreen"), { aviso: "Você joga Pokémon LeafGreen!" });
  assert.deepEqual(await ask("firered"), { erro: "Você já escolheu a sua versão: Pokémon LeafGreen." });
});

test("versões: o Deoxys tem a forma do cartucho de quem recebe", () => {
  const make = (edition: EditionId) => createPokemon(data, { species: 386, level: 30, versionGroup: "firered-leafgreen", otId: 1, edition }, seededRng(3));
  assert.equal(make("firered").form, "attack");
  assert.equal(make("leafgreen").form, "defense");
  assert.ok(make("leafgreen").moves.some((slot) => slot.move === "spikes"), "os golpes por nível são os da forma Defense");
  const species = data.species(386)!;
  assert.ok(pokemonStats(make("leafgreen"), species).defense > pokemonStats(make("firered"), species).defense);
  // trocado para o outro jogo, vira o de lá
  const moved = settledIn(make("leafgreen"), species, "firered-leafgreen", "firered");
  assert.deepEqual([moved.form, moved.leafGreen, pokemonStats(moved, species)], ["attack", undefined, pokemonStats(make("firered"), species)]);
});

test("versões: em Hoenn o Deoxys é Speed no Emerald e Normal em Ruby e Sapphire, com os atributos e os golpes de cada um", () => {
  const species = data.species(386)!;
  const make = (edition: EditionId) => createPokemon(data, { species: 386, level: 50, versionGroup: "emerald", otId: 1, edition }, seededRng(3));
  const [emerald, ruby, sapphire] = [make("emerald"), make("ruby"), make("sapphire")];
  assert.deepEqual([emerald.form, ruby.form, sapphire.form], ["speed", "normal", "normal"]);
  assert.deepEqual([emerald, ruby].map((mon) => mon.moves.map((slot) => slot.move)), [["agility", "recover", "psycho-boost", "extreme-speed"], ["cosmic-power", "recover", "psycho-boost", "hyper-beam"]]);
  assert.ok(pokemonStats(emerald, species).speed > pokemonStats(ruby, species).speed);
  assert.deepEqual(pokemonStats(ruby, species), pokemonStats(ruby, species, { link: true }));
  // o que vem do FireRed pega a forma do Emerald, e na volta é o Attack de novo
  const fireRed = createPokemon(data, { species: 386, level: 50, versionGroup: "firered-leafgreen", otId: 1, edition: "firered" }, seededRng(3));
  const moved = settledIn(fireRed, species, "emerald", "emerald");
  assert.deepEqual([moved.form, pokemonStats(moved, species)], ["speed", pokemonStats(emerald, species)]);
  assert.deepEqual(settledIn(moved, species, "firered-leafgreen", "firered"), fireRed);
});

test("versões: o Deoxys de quem já jogava pega a forma da versão escolhida", async () => {
  const container = await setup();
  await container.campaigns.save(PLAYER, newGame());
  const otId = container.game.otId((await container.trainers.find(PLAYER))!);
  await container.game.addPokemon(PLAYER, createPokemon(data, { species: 386, level: 30, versionGroup: "firered-leafgreen", otId }, seededRng(1)), null);
  assert.ok("edition" in (await chooseEdition(container, { id: PLAYER, username: "ash" }, "leafgreen")));
  const [deoxys] = await container.pokemon.party(PLAYER);
  assert.deepEqual([deoxys!.data.form, deoxys!.data.leafGreen], ["defense", true]);
});
