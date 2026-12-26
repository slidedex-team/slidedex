import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditionId } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../gamedata/GameData.js";
import { withEdition } from "./edition.js";
import { televisedOutbreak, tryRandomOutbreak, tvOf } from "./emerald/tv.js";
import { OUTBREAKS } from "./emerald/tvData.js";
import { mapEntry, resumeScript, settle } from "./engine.js";
import { tradeNamed } from "./ingameTrades.js";
import { player } from "./playthroughKit.js";
import { answerScript, startScript } from "./script.js";
import { newHoennGame } from "./state.js";
import { loadWorld } from "./world.js";

const data = await GameData.load();
const dexOf = (species: string) => data.species(species.slice(8).toLowerCase())!.dex;
const worldOf = (edition: EditionId) => withEdition(loadWorld("hoenn"), edition);
const land = (edition: EditionId, map: string) => worldOf(edition).maps[map]!.encounters?.land?.mons.map((mon) => mon.species);

function hoennPlayer(edition: EditionId) {
  const p = player(worldOf(edition));
  Object.assign(p, { state: { ...newHoennGame(), edition }, playerName: "Brendan", speciesDex: dexOf, speciesName: (dex: number) => data.species(dex)!.name });
  return p;
}

test("Ruby e Sapphire: os três NPCs pedem e entregam os Pokémon do cartucho", async () => {
  const pairs = (edition: EditionId) => ["SEEDOT", "PLUSLE", "HORSEA", "MEOWTH"].map((name) => ((trade) => [trade.wanted.slice(8), trade.given.slice(8), trade.nickname])(tradeNamed("INGAME_TRADE_" + name, edition)!));
  const own = [["SLAKOTH", "MAKUHITA", "MAKIT"], ["PIKACHU", "SKITTY", "SKITIT"], ["BELLOSSOM", "CORSOLA", "COROSO"], ["SKITTY", "MEOWTH", "MEOWOW"]];
  assert.deepEqual([pairs("ruby"), pairs("sapphire")], [own, own]);
  assert.deepEqual(pairs("emerald").map(([, given]) => given), ["SEEDOT", "PLUSLE", "HORSEA", "MEOWTH"]);

  const p = hoennPlayer("ruby");
  p.members.push({ id: 1, dex: dexOf("SPECIES_SLAKOTH"), level: 12, moves: ["scratch"] });
  const traded: unknown[] = [];
  p.tradeMon = async (...args) => void traded.push(args);
  await startScript(p, "RustboroCity_House1_EventScript_Trader", mapEntry);
  await settle(p);
  await answerScript(p, 1, mapEntry);
  await settle(p);
  p.state.vars.VAR_0x8004 = 0;
  await resumeScript(p);
  await settle(p);
  assert.deepEqual(traded, [[1, dexOf("SPECIES_MAKUHITA"), tradeNamed("INGAME_TRADE_SEEDOT", "ruby")]]);
});

test("Ruby e Sapphire: a versão decide quem vaga pelas rotas, e o outro fica na Southern Island", async () => {
  const roam = async (edition: EditionId, color: number) => {
    const p = hoennPlayer(edition);
    p.createMon = (species, level) => createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(1));
    p.state.vars.VAR_0x8004 = color;
    await startScript(p, "EventScript_PlayersHouseLatiNewsFlash", mapEntry);
    await settle(p);
    for (let guard = 0; guard < 20 && p.state.script; guard++) {
      await resumeScript(p);
      await settle(p);
    }
    return [p.state.roamer?.pokemon.species, p.state.vars.VAR_ROAMER_POKEMON];
  };
  const [latias, latios] = [dexOf("SPECIES_LATIAS"), dexOf("SPECIES_LATIOS")];
  for (const color of [0, 1]) {
    assert.deepEqual(await roam("ruby", color), [latios, 1]);
    assert.deepEqual(await roam("sapphire", color), [latias, 0]);
    assert.deepEqual(await roam("emerald", color), [color ? latios : latias, undefined]);
  }
});

test("Ruby e Sapphire: o surto da TV é o do cartucho", () => {
  const seen = (edition: EditionId) => {
    const species = new Set<string>();
    for (let seed = 1; seed <= 3000; seed++) {
      const state = { ...newHoennGame(), edition };
      state.flags.push("FLAG_SYS_GAME_CLEAR");
      tryRandomOutbreak({ state, playerName: "Brendan", trainerId: 1, rng: seededRng(seed) });
      const show = tvOf(state).shows.find((entry) => entry?.kind === "MASS_OUTBREAK");
      if (show?.kind === "MASS_OUTBREAK") species.add(show.species + "@" + show.map + ":" + show.level);
    }
    return [...species].sort();
  };
  const own = ["SPECIES_SKITTY@MAP_ROUTE116:15", "SPECIES_SURSKIT@MAP_ROUTE102:3", "SPECIES_SURSKIT@MAP_ROUTE114:15", "SPECIES_SURSKIT@MAP_ROUTE117:15", "SPECIES_SURSKIT@MAP_ROUTE120:28"];
  assert.deepEqual([seen("ruby"), seen("sapphire")], [own, own]);
  assert.deepEqual(seen("emerald"), OUTBREAKS.map((entry) => entry.species + "@" + entry.map + ":" + entry.level).sort());
  assert.equal(televisedOutbreak(newHoennGame()), undefined);
});

test("Ruby e Sapphire: o que só o Emerald pôs no chão não aparece, e o Rare Candy da Route 123 fica à vista", async () => {
  const items = (edition: EditionId, map: string) => {
    const world = worldOf(edition);
    const place = world.maps[map]!;
    return { balls: place.objects.flatMap((object) => ((command) => (command?.[0] === "finditem" ? [command[1]] : []))(world.scripts.scripts[object.script]?.[0])).sort(), hidden: place.bgs.flatMap((bg) => bg.item ?? []).sort() };
  };
  assert.deepEqual(items("ruby", "MAP_ROUTE123"), { balls: ["ITEM_CALCIUM", "ITEM_ELIXIR", "ITEM_RARE_CANDY", "ITEM_ULTRA_BALL"], hidden: ["ITEM_HYPER_POTION", "ITEM_REVIVE", "ITEM_SUPER_REPEL"] });
  assert.deepEqual(items("sapphire", "MAP_ROUTE123"), items("ruby", "MAP_ROUTE123"));
  assert.deepEqual(items("emerald", "MAP_ROUTE123").balls, ["ITEM_CALCIUM", "ITEM_ELIXIR", "ITEM_PP_UP", "ITEM_REVIVAL_HERB", "ITEM_ULTRA_BALL"]);
  assert.ok(items("emerald", "MAP_ROUTE105").hidden.includes("ITEM_BIG_PEARL") && !items("ruby", "MAP_ROUTE105").hidden.includes("ITEM_BIG_PEARL"));

  const p = hoennPlayer("ruby");
  p.state.map = "MAP_ROUTE123";
  const ball = p.world.maps.MAP_ROUTE123!.objects.find((object) => object.flag === "FLAG_ITEM_ROUTE_123_RARE_CANDY")!;
  p.state.vars.VAR_LAST_TALKED = ball.id;
  await startScript(p, ball.script, mapEntry);
  await settle(p);
  assert.ok(await p.hasItem("ITEM_RARE_CANDY", 1));
});

test("Ruby e Sapphire: as áreas antigas da Safari Zone têm os selvagens de sempre, e as novas são as do Emerald", () => {
  for (const edition of ["ruby", "sapphire"] as const) {
    assert.ok(land(edition, "MAP_SAFARI_ZONE_NORTH")!.includes("SPECIES_PHANPY") && land(edition, "MAP_SAFARI_ZONE_SOUTH")!.includes("SPECIES_GIRAFARIG"));
    for (const map of ["MAP_SAFARI_ZONE_NORTHEAST", "MAP_SAFARI_ZONE_SOUTHEAST"]) assert.deepEqual(land(edition, map), land("emerald", map));
  }
});

test("Ruby e Sapphire: a versão decide a tenda da Trick House, o boneco da Lanette e a cor da notícia na TV", async () => {
  const own = { ruby: ["DECOR_RED_TENT", "DECOR_SEEDOT_DOLL", /voador azul/, "SPECIES_LATIOS"], sapphire: ["DECOR_BLUE_TENT", "DECOR_LOTAD_DOLL", /voador vermelho/, "SPECIES_LATIAS"] } as const;
  for (const edition of ["ruby", "sapphire"] as const) {
    const [tent, doll, color, species] = own[edition];
    const { scripts, texts } = { scripts: worldOf(edition).scripts.scripts, texts: worldOf(edition).texts };
    const gifts = (label: string) => scripts[label]!.filter(([op]) => op === "givedecoration").map(([, gift]) => gift);
    assert.deepEqual(gifts("Route110_TrickHouseEnd_EventScript_ChooseTent"), [tent]);
    assert.deepEqual(gifts("Route110_TrickHouseEntrance_EventScript_ChooseTent"), [tent]);
    assert.deepEqual(gifts("Route114_LanettesHouse_EventScript_Lanette"), [doll]);
    assert.match(texts.PlayersHouse_1F_Text_LatiEmergencyNewsFlash!.replace(/\\[nlp]/g, " "), color);

    const p = hoennPlayer(edition);
    p.createMon = (wanted, level) => createPokemon(data, { species: wanted, level, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(1));
    Object.assign(p.state, { map: "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F" });
    await startScript(p, "PlayersHouse_1F_EventScript_GetSSTicketAndSeeLatiTV", mapEntry);
    await settle(p);
    for (let guard = 0; guard < 60 && p.state.script; guard++) {
      await resumeScript(p);
      await settle(p);
    }
    assert.equal(p.state.script, undefined, edition + ": a cena da TV termina sem pergunta");
    assert.equal(p.state.roamer?.pokemon.species, dexOf(species));
  }
  assert.match(JSON.stringify(worldOf("emerald").scripts.scripts.PlayersHouse_1F_EventScript_GetSSTicketAndSeeLatiTV), /MULTI_TV_LATI/);
});
