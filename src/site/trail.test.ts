import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { advanceJourney, placeByKey, planJourney, predictJourney, type JourneyVia } from "../modules/campaign/journey.js";
import { scriptTrainer, trainerFlag, type FieldParty, type ScriptHost } from "../modules/campaign/script.js";
import { newGame, type Journey } from "../modules/campaign/state.js";
import { sitePlayer } from "../modules/site/SiteSync.js";
import { loadCatalog } from "./catalog.js";
import { pathSpot } from "./client/map/trip.js";
import { buildMapViews } from "./map.js";
import { parsePlayers, PlayerStore } from "./players.js";
import { travelInfo, TravelRequests } from "./travel.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

function host(world: ScriptHost["world"], seed: number): ScriptHost {
  const state = newGame();
  state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  state.flags.push("FLAG_SYS_B_DASH", "FLAG_BADGE01_GET", "FLAG_BADGE02_GET");
  // na saída leste de Cerulean, já depois da arvorezinha do Cut
  state.map = "MAP_CERULEAN_CITY";
  state.player = { x: 37, y: 10, facing: "right", elevation: 3 };
  state.session = { objects: {}, hidden: [], shown: [] };
  state.rng = { value: seed, frame: 0 };
  return {
    world,
    state,
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    abilities: { moves: { cut: "Mew" }, rods: [], items: [] },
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

const party = (level: number): FieldParty => ({ mons: [{ id: 1, name: "Mew", level, hp: 300, poisoned: false }], friendshipTicks: 0 });

test(
  "viagem no site: o caminho desenhado para onde o bot para de verdade (Route 9 até a Route 10, cada trajeto, com treinadores e selvagens)",
  { skip: !hasAssets && "sem assets (npm run assets)", timeout: 600_000 },
  async () => {
    const catalog = await loadCatalog();
    const world = catalog.world;
    const maps = await buildMapViews(catalog);
    const requests = new TravelRequests();
    const store = new PlayerStore(undefined);
    let checks = 0;
    let stops = 0;
    for (const key of ["p:ROUTE9:40:8", "p:ROUTE9:56:12", "p:ROUTE10:8:16", "p:ROUTE10:16:24"])
      for (const via of [undefined, "treinadores", "desafiar", "mato"] as (JourneyVia | undefined)[])
        for (const [level, seed] of [[5, 7], [100, 99]] as const) {
          const bot = host(world, seed);
          const place = placeByKey(bot, key)!;
          if (!planJourney(bot, { ...place, ...(via ? { via } : {}) })) continue;
          const journey: Journey = { key, label: place.label, map: place.map, x: place.x!, y: place.y!, ...(via ? { via } : {}), channelId: "c", guildId: null, clock: 1_000_000, steps: 0, startedAt: 1_000_000 };
          bot.state.journey = journey;
          for (let leg = 0; leg < 40; leg++) {
            // o bot prevê a parada; o site recebe o jogo (o que o SiteSync manda) e desenha o caminho de travelInfo
            const until = (await predictJourney(bot, journey, party(level), {}, () => undefined)).at;
            journey.until = until;
            const [record] = parsePlayers({ players: [sitePlayer({ userId: "123456789012345678", state: bot.state, updatedAt: new Date(), channelId: "c" } as never, false, undefined, { abilities: bot.abilities!, repels: [], channel: true })] });
            store.put([record!]);
            const viagem = travelInfo(world, maps, store, requests, store.get("123456789012345678")!).viagem!;
            assert.ok(viagem.caminho?.length, key + " " + via + ": o site desenha o caminho");
            const spot = pathSpot({ caminho: viagem.caminho!, saida: viagem.saida, ate: viagem.ate! }, viagem.ate!)!;
            const stop = await advanceJourney(bot, journey, until, party(level));
            const where = maps.place(bot.state.map)!;
            const real = { v: where.view, x: where.ox + bot.state.player.x * 16 + 8, y: where.oy + bot.state.player.y * 16 + 8 };
            checks++;
            assert.deepEqual({ v: spot.v, x: Math.round(spot.x), y: Math.round(spot.y) }, real, key + " " + (via ?? "rápido") + " nível " + level + ", parada " + leg + " (" + (stop?.kind ?? "andando") + "): o boneco do site para onde o bot parou");
            // parado: a linha andada vai até o primeiro ponto do caminho no lugar do jogador (o drawTravel do mapa)
            const stopAt = viagem.caminho!.findIndex((point) => point.v === real.v && point.x === real.x && point.y === real.y);
            assert.equal(stopAt, spot.index, "a linha andada termina onde ele parou");
            if (!stop || stop.kind === "arrived" || stop.kind === "lost") break;
            stops++;
            if (stop.kind === "event" && stop.arrival.kind === "trainer") {
              const object = world.maps[bot.state.map]!.objects.find((entry) => entry.id === (stop.arrival as { object: string }).object);
              const trainer = object && scriptTrainer(world, object.script);
              assert.ok(trainer);
              bot.state.flags.push(trainerFlag(trainer));
            }
            delete bot.state.script;
            bot.state.frames = [];
          }
        }
    assert.ok(checks > 40 && stops > 10, "testou paradas de verdade (" + checks + " previsões, " + stops + " paradas)");
  },
);
