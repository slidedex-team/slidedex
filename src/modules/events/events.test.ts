import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { lcgRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../gamedata/GameData.js";
import { encounterStep } from "../campaign/engine.js";
import { newGame } from "../campaign/state.js";
import { cellAt, cellEncounter, loadWorld, type WorldMap } from "../campaign/world.js";
import type { SiteFeedEvent } from "../site/SiteSync.js";
import { eventAt, manualEvent, OUTBREAK_PERCENT, OUTBREAKS, scheduledEvent, upcomingEvents, type GameEvent } from "./rules.js";
import { currentEvent, EventHerald, expMultiplier, setManualEvent, shinyRolls, startManualEvent } from "./service.js";
import { ClockLease } from "../../core/clockLease.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";

const HOUR = 3_600_000;
/** 19/12/2026 (sábado) à meia-noite de Brasília. */
const SATURDAY = Date.UTC(2026, 11, 19, 3);
const dayOf = (at: number) => Math.floor((at - 3 * HOUR) / 86_400_000);

test("eventos: agenda de Brasília (19h às 23h na semana, meio-dia às 23h no fim de semana) e um tipo diferente a cada dia", () => {
  const saturday = scheduledEvent(dayOf(SATURDAY));
  assert.equal(saturday.start, SATURDAY + 12 * HOUR);
  assert.equal(saturday.end, SATURDAY + 23 * HOUR);
  const monday = scheduledEvent(dayOf(SATURDAY) + 2);
  assert.equal(monday.start, SATURDAY + 2 * 24 * HOUR + 19 * HOUR);
  assert.equal(monday.end, SATURDAY + 2 * 24 * HOUR + 23 * HOUR);
  const kinds = [0, 1, 2].map((offset) => scheduledEvent(dayOf(SATURDAY) + offset).kind);
  assert.deepEqual([...kinds].sort(), ["brilho", "experiencia", "surto"]);
  for (let offset = 0; offset < 30; offset++) {
    const event = scheduledEvent(dayOf(SATURDAY) + offset);
    assert.equal(Boolean(event.outbreak), event.kind === "surto", "só o Surto tem lugar e espécie");
    assert.equal(scheduledEvent(dayOf(SATURDAY) + offset).id, event.id, "o mesmo dia é sempre o mesmo evento");
  }
  assert.equal(eventAt(SATURDAY + 11 * HOUR), undefined, "antes do meio-dia de sábado, nada");
  assert.equal(eventAt(SATURDAY + 12 * HOUR)?.id, saturday.id);
  assert.equal(eventAt(SATURDAY + 23 * HOUR), undefined, "às 23h acaba");
  const next = upcomingEvents(SATURDAY + 23 * HOUR, 3);
  assert.equal(next[0]!.start, SATURDAY + 24 * HOUR + 12 * HOUR, "o próximo é o de domingo");
  assert.equal(next.length, 3);
});

test("eventos: o do dono do bot vale no lugar do da agenda enquanto durar", () => {
  const now = SATURDAY + 13 * HOUR;
  const manual = manualEvent("brilho", now, 2);
  assert.equal(eventAt(now + HOUR, manual), manual);
  assert.equal(eventAt(now + 3 * HOUR, manual)?.id, scheduledEvent(dayOf(SATURDAY)).id, "depois que acaba, volta a agenda");
  const surto = manualEvent("surto", now, 1);
  assert.ok(surto.outbreak && OUTBREAKS.includes(surto.outbreak), "o Surto sorteia um lugar da lista");
  setManualEvent({ ...manualEvent("brilho", Date.now() - 1000, 1) });
  assert.equal(shinyRolls(), 8);
  assert.equal(expMultiplier(), 1);
  setManualEvent(manualEvent("experiencia", Date.now() - 1000, 1));
  assert.equal(expMultiplier(), 2);
  assert.equal(shinyRolls(), 1);
  setManualEvent(undefined);
});

test("Surto: todo lugar tem mato e a espécie existe e não é do mato de lá; metade dos encontros vira ela", async () => {
  const world = loadWorld();
  const data = await GameData.load();
  for (const outbreak of OUTBREAKS) {
    const map = world.maps[outbreak.map];
    assert.ok(map?.encounters?.land, outbreak.map + " tem mato");
    assert.ok(data.species(outbreak.species.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-")), outbreak.species + " existe");
    assert.ok(!map.encounters.land.mons.some((mon) => mon.species === outbreak.species), outbreak.species + " já é de " + outbreak.map);
    assert.ok(outbreak.min <= outbreak.max);
  }
  const outbreak = OUTBREAKS.find((entry) => entry.map === "MAP_ROUTE7")!;
  const grassOf = (map: WorldMap) => {
    for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (cellEncounter(cellAt(map, x, y)!) === 1) return cellAt(map, x, y)!;
    throw new Error("sem mato");
  };
  const roll = (map: WorldMap) => {
    const state = newGame();
    state.map = map.id;
    const rng = lcgRng(7);
    const found: string[] = [];
    for (let i = 0; i < 4000; i++) {
      state.encounter.steps = 99;
      state.encounter.prevBehavior = -1;
      const wild = encounterStep(map, grassOf(map), state, rng, { outbreak });
      if (wild) found.push(wild.species + ":" + wild.level);
    }
    return found;
  };
  const route7 = roll(world.maps.MAP_ROUTE7!);
  const vulpix = route7.filter((entry) => entry.startsWith("SPECIES_VULPIX:"));
  const share = (vulpix.length / route7.length) * 100;
  assert.ok(Math.abs(share - OUTBREAK_PERCENT) < 5, "perto de metade: " + share.toFixed(1) + "%");
  assert.ok(vulpix.every((entry) => [18, 19, 20].includes(Number(entry.split(":")[1]))), "no nível do Surto");
  assert.equal(roll(world.maps.MAP_ROUTE8!).filter((entry) => entry.startsWith("SPECIES_VULPIX:")).length, 0, "em outro mapa, nada muda");
});

test("eventos: o aviso sai uma vez no canal de avisos de cada servidor e no Acontecendo do site", async () => {
  const sent: unknown[] = [];
  const saved = new Map<string, unknown>();
  const container = {
    config: { discord: { prefix: "." } },
    gameData: await GameData.load(),
    emojis: { pokemon: () => "" },
    rooms: { save: async (_kind: string, id: string, value: unknown) => void saved.set(id, value), get: async () => undefined, list: async () => [], delete: async () => undefined },
    guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "avisos" }, { guildId: "fora", announceChannelId: "outro" }] },
    logger: { warn: () => undefined },
  } as unknown as Container;
  const client = {
    guilds: { cache: { has: (id: string) => id === "g1" } },
    channels: { fetch: async (id: string) => (id === "avisos" ? { isSendable: () => true, send: async (payload: unknown) => void sent.push(payload) } : null) },
  } as unknown as Client;
  const site: SiteFeedEvent[] = [];
  const herald = new EventHerald(client, container, (event) => site.push(event));
  const event: GameEvent = manualEvent("surto", Date.now() - 1000, 1, OUTBREAKS.find((entry) => entry.map === "MAP_ROUTE7"));
  setManualEvent(event);
  assert.equal(currentEvent()?.id, event.id);
  assert.equal(await herald.tick(), 1);
  assert.equal(await herald.tick(), 0, "uma vez só");
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent[0]), /Surto de .*Vulpix.* começou!/);
  assert.match(JSON.stringify(sent[0]), /Route 7/);
  assert.deepEqual(site.map((entry) => entry.tipo === "evento" && [entry.evento, entry.especie, entry.lugar]), [["surto", 37, "Route 7"]]);
  assert.ok(saved.has(event.id), "o aviso fica guardado (não repete depois de reiniciar)");
  setManualEvent(undefined);
});

test("eventos: o dono começa um no mesmo instante da volta do relógio e o aviso sai uma vez só", async () => {
  const sent: unknown[] = [];
  const container = {
    config: { discord: { prefix: "." } },
    gameData: await GameData.load(),
    emojis: { pokemon: () => "" },
    guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "avisos" }] },
    logger: { warn: () => undefined },
  } as unknown as Container;
  const client = {
    guilds: { cache: { has: () => true } },
    channels: { fetch: async () => ({ isSendable: () => true, send: async (payload: unknown) => void sent.push(payload) }) },
  } as unknown as Client;
  const herald = new EventHerald(client, container);
  setManualEvent(manualEvent("surto", Date.now() - 1000, 1, OUTBREAKS.find((entry) => entry.map === "MAP_ROUTE7")));
  await Promise.all([herald.tick(), herald.tick()]);
  assert.equal(sent.length, 1);
  setManualEvent(undefined);
});

test("eventos com duas instâncias do bot (o deploy): só a que segura o relógio avisa, e a nova não repete depois que a velha solta", async () => {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const gameData = await GameData.load();
  const sent: unknown[] = [];
  const client = {
    guilds: { cache: { has: () => true } },
    channels: { fetch: async () => ({ isSendable: () => true, send: async (payload: unknown) => void sent.push(payload) }) },
  } as unknown as Client;
  const instance = () => {
    const clock = new ClockLease(rooms);
    const container = {
      config: { discord: { prefix: "." } },
      gameData,
      emojis: { pokemon: () => "" },
      rooms,
      clock,
      guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "avisos" }] },
      logger: { warn: () => undefined },
    } as unknown as Container;
    return { clock, container, herald: new EventHerald(client, container) };
  };
  const old = instance();
  const fresh = instance();
  await startManualEvent(old.container, manualEvent("surto", Date.now() - 1000, 1, OUTBREAKS.find((entry) => entry.map === "MAP_ROUTE7")));
  await Promise.all([old.herald.tick(), fresh.herald.tick()]);
  assert.equal(sent.length, 1, "um aviso só com as duas ligadas");
  await old.clock.release();
  assert.equal(await fresh.herald.tick(), 0, "a nova pega o relógio e não repete o que a velha já avisou");
  assert.equal(sent.length, 1);
  assert.equal(await fresh.clock.held(), true);
  assert.equal(await old.clock.held(), false, "a velha, desligando, não pega de novo");
  setManualEvent(undefined);
});
