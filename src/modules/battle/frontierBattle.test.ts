import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { lcgRng, seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { FrontierBattle } from "../campaign/emerald/frontier.js";
import { frontierData } from "../campaign/emerald/frontierData.js";
import { brainParty, fillTrainerParty } from "../campaign/emerald/frontierParty.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, continueIntro, currentBattleView } from "./BattleService.js";
import { startFrontierBattle } from "./npcBattle.js";

const data = await GameData.load();
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

interface Note {
  outcome?: number;
  blackout: boolean;
  team?: PokemonInstance[];
}

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Note[] = [];
  const campaigns = { get: async () => undefined, badges: async () => [], noteBattle: async (_: string, note: Note) => void notes.push(note) };
  const container = { gameData: data, trainers, pokemon, bag, game, campaigns, battles: new BattleRepository(db), emojis: new EmojiRegistry(), sprites: { find: () => undefined }, config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  return { container, notes, trainers };
}

const member = (species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 10, ppUps: 0 })),
  heldItem,
});

const place = { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", seed: 0x5eed };

function battle(count: number, extra: Partial<FrontierBattle> = {}): FrontierBattle {
  const trainer = frontierData().trainers[0]!;
  const { trainerClass, pic } = frontierData().classes[trainer.facilityClass]!;
  return { facility: "tower", level: 50, foes: [{ name: trainer.name, trainerClass, pic, party: fillTrainerParty(lcgRng(9), { trainerId: 0, count, level: 50 }) }], playerWon: ["Boa luta!"], playerLost: ["Ganhei!"], ...extra };
}

async function play(container: Container): Promise<string[]> {
  const screens: string[] = [];
  for (let step = 0; step < 400; step++) {
    const row = await container.battles.get("u1");
    if (!row) return screens;
    const { view, npc } = currentBattleView(container, row);
    assert.ok(!npc?.shift, "o Battle Frontier não pergunta se quer trocar");
    assert.notEqual(view.awaiting, "move-learn");
    let payload;
    if (npc?.meta.intro) payload = await continueIntro(container, "u1");
    else if (view.awaiting === "switch") payload = await battleAction(container, "u1", { kind: "send", partyIndex: view.party.find((entry) => !entry.fainted && !entry.active)!.partyIndex });
    else payload = await battleAction(container, "u1", { kind: "move", index: Math.max(0, view.player.moves.findIndex((slot) => slot.pp > 0 && !slot.disabled)) });
    assert.ok(payload);
    screens.push(textOf(payload));
  }
  throw new Error("a batalha não terminou");
}

test("Battle Tower: vencer não dá EXP nem dinheiro, mostra a fala do adversário e devolve a equipe do desafio", async () => {
  const { container, notes, trainers } = await setup();
  const before = (await trainers.find("u1"))!.money;
  const team = [member(150, 100, ["psychic", "thunderbolt", "ice-beam", "flamethrower"], "leftovers")];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3) });
  assert.ok("row" in started);
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Você derrotou/);
  assert.match(final, /Boa luta!/);
  assert.equal((await trainers.find("u1"))!.money, before);
  assert.equal(notes[0]!.outcome, 1);
  assert.equal(notes[0]!.team![0]!.experience, team[0]!.experience);
  assert.deepEqual(notes[0]!.team![0]!.evs, team[0]!.evs);
  assert.ok(notes[0]!.team![0]!.moves.some((slot) => slot.pp < 10));
});

test("Battle Tower: perder mostra só a fala do adversário, sem apagar nem tirar dinheiro", async () => {
  const { container, notes, trainers } = await setup();
  const before = (await trainers.find("u1"))!.money;
  await startFrontierBattle(container, { ...place, team: [member(129, 5, ["splash"])], battle: battle(3) });
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Ganhei!/);
  assert.doesNotMatch(final, /apagou|pagou/);
  assert.equal((await trainers.find("u1"))!.money, before);
  assert.deepEqual([notes[0]!.outcome, notes[0]!.blackout], [2, false]);
});

test("Battle Tower: Desistir pergunta antes e termina com B_OUTCOME_FORFEITED", async () => {
  const { container, notes } = await setup();
  await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(3) });
  await continueIntro(container, "u1");
  assert.match(textOf((await battleMenu(container, "u1", { kind: "forfeit" }))!), /Quer desistir da partida/);
  const final = textOf((await battleAction(container, "u1", { kind: "run" }))!);
  assert.match(final, /Ash desistiu da batalha/);
  assert.doesNotMatch(final, /Ganhei!/);
  assert.equal(notes[0]!.outcome, 9);
});

test("Battle Tower: a mochila não pode ser usada, e o adversário rouba item com Thief", async () => {
  const { container, notes } = await setup();
  const thief = { ...fillTrainerParty(lcgRng(9), { trainerId: 0, count: 1, level: 50 })[0]!, species: 215, heldItem: null, moves: ["thief"] };
  const foes = [{ ...battle(1).foes[0]!, party: [thief] }];
  await startFrontierBattle(container, { ...place, team: [member(143, 50, ["splash"], "leftovers")], battle: battle(1, { foes }) });
  await continueIntro(container, "u1");
  assert.match(textOf((await battleAction(container, "u1", { kind: "item", item: "potion" }))!), /Não dá para usar itens agora/);
  await play(container);
  assert.equal(notes[0]!.team![0]!.heldItem, null);
});

test("Battle Tower: a Anabel luta com o nome, a foto e os Pokémon de prata dela", async () => {
  const { container } = await setup();
  const { mons, trainer } = frontierData().brains[0]!;
  const foes = [{ brain: trainer, name: "Anabel", trainerClass: "", pic: null, party: brainParty(lcgRng(3), mons[0]) }];
  const started = await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(3, { foes }) });
  assert.ok("row" in started);
  const { npc } = currentBattleView(container, started.row);
  assert.match(npc!.meta.name, /Anabel$/);
  assert.equal(npc!.meta.pic, "salon-maiden-anabel");
});

test("Battle Palace: Lutar não abre os golpes nem pergunta o alvo, e a batalha roda sozinha até o fim", async () => {
  const { container, notes } = await setup();
  const team = [member(143, 60, ["body-slam", "earthquake"]), member(94, 60, ["shadow-ball", "psychic"]), member(130, 60, ["surf", "strength"])];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3, { facility: "palace", double: true }) });
  assert.ok("row" in started);
  await continueIntro(container, "u1");
  const menu = textOf((await battleMenu(container, "u1", { kind: "main" }))!);
  assert.doesNotMatch(menu, /menu:fight/);
  assert.match(menu, /move:0/);
  const screens = await play(container);
  assert.doesNotMatch(screens.join("\n"), /target:/);
  assert.ok([1, 2, 3].includes(notes[0]!.outcome!));
});

test("Battle Arena: ninguém troca nem escolhe o próximo, e o árbitro aparece no registro", async () => {
  const { container, notes } = await setup();
  const team = [member(143, 50, ["splash", "rest"]), member(94, 50, ["splash"]), member(130, 50, ["splash"])];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3, { facility: "arena" }) });
  assert.ok("row" in started);
  await continueIntro(container, "u1");
  const party = textOf((await battleMenu(container, "u1", { kind: "party" }))!);
  assert.match(party, /o Pokémon só sai quando a luta dele é decidida/);
  assert.match(party, /"custom_id":"[^"]*switch:0"[^}]*"disabled":true|"disabled":true[^}]*"custom_id":"[^"]*switch:0"/);
  const screens = await play(container);
  assert.match(screens.join("\n"), /Árbitro/);
  assert.equal(notes[0]!.outcome, 2);
});
