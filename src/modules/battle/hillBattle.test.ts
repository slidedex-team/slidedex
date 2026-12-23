import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import "../campaign/service.js";
import { frontierData, frontierSpeech } from "../campaign/emerald/frontierData.js";
import { hillData, type HillBattle } from "../campaign/emerald/trainerHill.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, continueIntro, currentBattleView } from "./BattleService.js";
import { startHillBattle } from "./npcBattle.js";

const data = await GameData.load();
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const [first, second] = hillData().modes[0]![0]!.trainers;

interface Note {
  outcome?: number;
  blackout: boolean;
}

async function setup(...party: PokemonInstance[]) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Note[] = [];
  const campaigns = { get: async () => undefined, badges: async () => Array<boolean>(8).fill(true), noteBattle: async (_: string, note: Note) => void notes.push(note) };
  const container = { gameData: data, trainers, pokemon, bag, game, campaigns, battles: new BattleRepository(db), emojis: new EmojiRegistry(), sprites: { find: () => undefined }, config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  for (const member of party) await game.addPokemon("u1", member, null);
  return { container, notes, money: async () => (await trainers.find("u1"))!.money, bag, party: async () => (await game.party("u1")).map((owned) => owned.data) };
}

const member = (species: number, level: number, moves: string[]): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 10, ppUps: 0 })),
});

function battle(count: 1 | 2, level = 50): HillBattle {
  const trainers = [first!, second!].slice(0, count);
  return {
    level,
    foes: trainers.map((trainer, slot) => {
      const { trainerClass, pic } = frontierData().classes[trainer.facilityClass]!;
      return { name: trainer.name, trainerClass, pic, party: trainer.mons.slice(slot * 3, slot * 3 + 3).map(({ item, ...mon }) => ({ ...mon, heldItem: item, otId: 0x10000000, nickname: "" })) };
    }),
    playerWon: trainers.map((trainer) => frontierSpeech(trainer.speech[2])),
    playerLost: trainers.map((trainer) => frontierSpeech(trainer.speech[1])),
  };
}

const start = (container: Container, hill: HillBattle) =>
  startHillBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", seed: 0x5eed, battle: hill, battleStyle: "set", field: { environment: "building", background: "building" } as never });

async function play(container: Container): Promise<string[]> {
  const screens: string[] = [];
  for (let step = 0; step < 400; step++) {
    const row = await container.battles.get("u1");
    if (!row) return screens;
    const { view, npc } = currentBattleView(container, row);
    assert.notEqual(view.awaiting, "move-learn");
    let payload;
    if (npc?.meta.intro) payload = await continueIntro(container, "u1");
    else if (view.awaiting === "switch") payload = await battleAction(container, "u1", { kind: "send", partyIndex: view.party.find((entry) => !entry.fainted && !entry.active)!.partyIndex });
    else {
      const index = Math.max(0, view.player.moves.findIndex((slot) => slot.pp > 0 && !slot.disabled));
      payload = await battleAction(container, "u1", { kind: "move", index });
      const double = npc?.double;
      const targets = double?.view.requests.find((entry) => entry.position === double.acting)?.moves.find((entry) => entry.moveIndex === index)?.targets ?? [];
      if (targets.length > 1) payload = await battleAction(container, "u1", { kind: "target", index, target: targets.find((target) => target.startsWith("foe"))! });
    }
    assert.ok(payload);
    screens.push(textOf(payload));
  }
  throw new Error("a batalha não terminou");
}

test("Trainer Hill: vencer mostra a fala, sem EXP nem dinheiro", async () => {
  const mewtwo = member(150, 100, ["psychic", "thunderbolt", "ice-beam", "flamethrower"]);
  const { container, notes, money, party } = await setup(mewtwo);
  const before = await money();
  const started = await start(container, battle(1, 5));
  assert.ok("row" in started);
  const { npc } = currentBattleView(container, started.row);
  assert.ok(npc!.meta.hill && npc!.meta.name.toUpperCase().endsWith(first!.name.toUpperCase()));
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Você derrotou/);
  assert.ok(final.includes(JSON.stringify(battle(1).playerWon[0]).slice(1, -1)));
  assert.equal(await money(), before);
  const [after] = await party();
  assert.deepEqual([after!.level, after!.experience, after!.evs], [100, mewtwo.experience, mewtwo.evs]);
  assert.deepEqual([notes[0]!.outcome, notes[0]!.blackout], [1, false]);
});

test("Trainer Hill: os dois treinadores lutam em dupla, cada um com três Pokémon no nível da equipe do jogador", async () => {
  const { container, notes } = await setup(member(150, 100, ["psychic"]), member(249, 100, ["aeroblast"]));
  const started = await start(container, battle(2, 10));
  assert.ok("row" in started);
  const { npc } = currentBattleView(container, started.row);
  assert.ok(npc!.double);
  assert.ok(npc!.meta.trainer2!.name.toUpperCase().endsWith(second!.name.toUpperCase()));
  const state = JSON.parse(started.row.state) as { state?: { trainers: { party: { level: number; species: number }[] }[] }; trainers?: { party: { level: number; species: number }[] }[] };
  const foes = (state.state?.trainers ?? state.trainers)!.slice(1);
  assert.deepEqual(foes.map((foe) => foe.party.map((mon) => mon.level)), [[10, 10, 10], [10, 10, 10]]);
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Você derrotou/);
  for (const line of battle(2).playerWon) assert.ok(final.includes(JSON.stringify(line).slice(1, -1)), line);
  assert.equal(notes[0]!.outcome, 1);
});

test("Trainer Hill: perder mostra a fala do adversário, sem apagar nem tirar dinheiro", async () => {
  const { container, notes, money } = await setup(member(129, 5, ["splash"]));
  const before = await money();
  await start(container, battle(1));
  const final = (await play(container)).at(-1)!;
  assert.ok(final.includes(JSON.stringify(battle(1).playerLost[0]).slice(1, -1)));
  assert.doesNotMatch(final, /apagou|pagou/);
  assert.equal(await money(), before);
  assert.deepEqual([notes[0]!.outcome, notes[0]!.blackout], [2, false]);
});

test("Trainer Hill: a mochila do jogador vale, e Fugir vira Desistir (B_OUTCOME_FORFEITED)", async () => {
  const { container, notes, bag } = await setup(member(150, 50, ["psychic"]));
  await bag.add("u1", "x-attack", 1);
  await start(container, battle(1));
  const screen = textOf((await continueIntro(container, "u1"))!);
  assert.match(screen, /Desistir/);
  assert.doesNotMatch(textOf((await battleAction(container, "u1", { kind: "item", item: "x-attack" }))!), /Não dá para usar itens agora/);
  assert.match(textOf((await battleMenu(container, "u1", { kind: "forfeit" }))!), /Quer desistir da partida/);
  assert.match(textOf((await battleAction(container, "u1", { kind: "run" }))!), /Ash desistiu da batalha/);
  assert.equal(notes[0]!.outcome, 9);
  assert.equal((await bag.get("u1"))["x-attack"] ?? 0, 0, "o item usado sai da mochila no fim da batalha");
});
