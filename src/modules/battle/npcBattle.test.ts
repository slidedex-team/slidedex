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
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, battleMenu, continueIntro, currentBattleView } from "./BattleService.js";
import { findTrainers, startNpcBattle } from "./npcBattle.js";

const data = await GameData.load();
// batalhas com semente fixa: o resultado não depende da sorte (sem ela, de vez em quando o teste perdia por um crítico)
const SEED = 0x5eed;
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

async function setup(species: number, level: number) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  await game.addPokemon("u1", createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: (2 << 16) | 1, shiny: false }, seededRng(7)), null);
  return { container, trainers };
}

async function play(container: Container): Promise<string> {
  let last = "";
  for (let step = 0; step < 400; step++) {
    const row = await container.battles.get("u1");
    if (!row) return last;
    const { view, npc } = currentBattleView(container, row);
    let payload;
    if (npc?.meta.intro) payload = await continueIntro(container, "u1");
    else if (view.awaiting === "move-learn") payload = await battleAction(container, "u1", { kind: "learn", slot: null });
    else if (view.awaiting === "switch") {
      if (npc?.shift) payload = await battleAction(container, "u1", { kind: "noshift" });
      else payload = await battleAction(container, "u1", { kind: "send", partyIndex: view.party.find((member) => !member.fainted && !member.active)!.partyIndex });
    } else {
      const index = Math.max(0, view.player.moves.findIndex((slot) => slot.pp > 0 && !slot.disabled));
      payload = await battleAction(container, "u1", { kind: "move", index });
    }
    assert.ok(payload);
    last = textOf(payload);
  }
  throw new Error("a batalha não terminou");
}

test("batalha contra o Brock: abertura, vitória e prêmio", async () => {
  const { container, trainers } = await setup(9, 50);
  const [brock] = await findTrainers("firered-leafgreen", "brock");
  assert.equal(brock?.id, "TRAINER_LEADER_BROCK");
  const before = (await trainers.find("u1"))!.money;
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED });
  assert.ok("row" in started);
  assert.match(started.row.log.join("\n"), /quer batalhar/);
  const final = await play(container);
  assert.match(final, /Você derrotou/);
  assert.match(final, /1\.400|1400/);
  assert.equal((await trainers.find("u1"))!.money, before + 1400);
});

test("batalha contra treinador: o estilo de batalha das Opções vai para a batalha (FIXO não pergunta se quer trocar)", async () => {
  const { container } = await setup(9, 50);
  const [brock] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_BROCK");
  const set = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED, battleStyle: "set" });
  assert.ok("row" in set);
  const saved = typeof set.row.state === "string" ? set.row.state : JSON.stringify(set.row.state);
  assert.match(saved, /"battleStyle":"set"/);
});

test("batalha contra o Brock: derrota perde dinheiro e cura a equipe", async () => {
  const { container, trainers } = await setup(10, 3);
  const [brock] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_BROCK");
  const before = (await trainers.find("u1"))!.money;
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED });
  const final = await play(container);
  assert.match(final, /pagou/);
  assert.ok((await trainers.find("u1"))!.money < before);
  const party = await container.game.party("u1");
  assert.equal(party[0]!.data.hp ?? null, null);
});

test("fugir de treinador não vale e não gasta o turno", async () => {
  const { container } = await setup(9, 50);
  const [brock] = await findTrainers("firered-leafgreen", "brock");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED });
  await continueIntro(container, "u1");
  const payload = await battleAction(container, "u1", { kind: "run" });
  assert.match(textOf(payload!), /Não dá para fugir/);
  assert.ok(await container.battles.get("u1"));
});

async function playDouble(container: Container): Promise<{ final: string; targets: number; undo: boolean }> {
  let last = "";
  let targets = 0;
  let undo = false;
  for (let step = 0; step < 800; step++) {
    const row = await container.battles.get("u1");
    if (!row) return { final: last, targets, undo };
    const { view, npc } = currentBattleView(container, row);
    const double = npc!.double!;
    let payload;
    if (npc?.meta.intro) payload = await continueIntro(container, "u1");
    else if (view.awaiting === "move-learn") payload = await battleAction(container, "u1", { kind: "learn", slot: null });
    else if (view.awaiting === "switch") {
      const request = double.view.requests.find((entry) => entry.trainer === "u1")!;
      payload = await battleAction(container, "u1", { kind: "send", partyIndex: request.switchTo[0]! });
    } else if (double.canUndo && !undo) {
      payload = await battleAction(container, "u1", { kind: "undo" });
      assert.equal(currentBattleView(container, (await container.battles.get("u1"))!).npc!.double!.acting, "player");
      undo = true;
    } else {
      const request = double.view.requests.find((entry) => entry.position === double.acting)!;
      const option = request.moves.find((entry) => entry.usable) ?? request.moves[0]!;
      payload = await battleAction(container, "u1", { kind: "move", index: option.moveIndex });
      if (option.usable && option.targets.length > 1) {
        assert.match(textOf(payload!), /Em quem/);
        const foe = option.targets.find((target) => (target === "foe" || target === "foe2") && (double.view.positions[target]?.hp ?? 0) > 0) ?? option.targets[0]!;
        payload = await battleAction(container, "u1", { kind: "target", index: option.moveIndex, target: foe });
        targets++;
      }
    }
    assert.ok(payload);
    last = textOf(payload);
  }
  throw new Error("a batalha dupla não terminou");
}

test("batalha dupla contra Tate & Liza: alvo, voltar, vitória e prêmio em dobro", async () => {
  const { container, trainers } = await setup(260, 70);
  await container.game.addPokemon("u1", createPokemon(data, { species: 257, level: 70, versionGroup: "emerald", otId: (2 << 16) | 1, shiny: false }, seededRng(9)), null);
  const [tate] = await findTrainers("emerald", "TRAINER_TATE_AND_LIZA_1");
  assert.ok(tate?.doubleBattle);
  const before = (await trainers.find("u1"))!.money;
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "emerald", trainer: tate!, seed: SEED });
  assert.ok("row" in started);
  const { final, targets, undo } = await playDouble(container);
  assert.match(final, /Você derrotou/);
  assert.ok(targets > 0);
  assert.ok(undo);
  assert.ok((await trainers.find("u1"))!.money > before);
});

test("batalha dupla recusa quem só tem um Pokémon", async () => {
  const { container } = await setup(260, 70);
  const [tate] = await findTrainers("emerald", "TRAINER_TATE_AND_LIZA_1");
  const started = await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "emerald", trainer: tate!, seed: SEED });
  assert.ok("error" in started);
  assert.match(started.error, /2 Pokémon/);
});

test("registro: depois do Continuar e da troca obrigatória não repete o que já foi mostrado; a troca obrigatória não tem Voltar", async () => {
  const { container } = await setup(10, 3);
  Object.assign(container, { sprites: await SpriteRepository.load() });
  await container.game.addPokemon("u1", createPokemon(data, { species: 13, level: 3, versionGroup: "firered-leafgreen", otId: (2 << 16) | 1, shiny: false }, seededRng(8)), null);
  const [misty] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_MISTY");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: misty!, seed: SEED });
  await continueIntro(container, "u1");
  const opened = (await container.battles.get("u1"))!.log;
  assert.ok(opened.some((line) => line.includes("enviou")));
  assert.ok(!opened.some((line) => line.startsWith("*“") || line.includes("quer batalhar")));
  // a troca voluntária tem o Voltar (sem ▲▼ nem Cancelar)
  assert.match(textOf((await battleMenu(container, "u1", { kind: "party" }))!), /"label":"Voltar"/);
  for (let step = 0; step < 50; step++) {
    const row = (await container.battles.get("u1"))!;
    const { view } = currentBattleView(container, row);
    if (view.awaiting === "switch") {
      const party = textOf((await battleMenu(container, "u1", { kind: "main" }))!);
      assert.match(party, /Escolha o próximo Pokémon/);
      assert.doesNotMatch(party, /"label":"(Voltar|Cancelar)"/);
      const next = view.party.find((member) => !member.fainted && !member.active)!;
      await battleAction(container, "u1", { kind: "send", partyIndex: next.partyIndex });
      const log = (await container.battles.get("u1"))!.log;
      assert.ok(!log.some((line) => line.includes("desmaiou")), log.join("\n"));
      assert.match(log.join("\n"), /Vai! \*\*Weedle\*\*!/);
      return;
    }
    await battleAction(container, "u1", { kind: "move", index: 0 });
  }
  assert.fail("o primeiro Pokémon não desmaiou");
});

test("Shift: a pergunta “vai mandar” aparece uma vez só na tela de Pokémon", async () => {
  const { container } = await setup(25, 45);
  Object.assign(container, { sprites: await SpriteRepository.load() });
  await container.game.addPokemon("u1", createPokemon(data, { species: 16, level: 45, versionGroup: "firered-leafgreen", otId: (2 << 16) | 1, shiny: false }, seededRng(8)), null);
  const [misty] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_MISTY");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: misty!, seed: SEED });
  await continueIntro(container, "u1");
  for (let step = 0; step < 30; step++) {
    const row = (await container.battles.get("u1"))!;
    const { view, npc } = currentBattleView(container, row);
    if (npc?.shift) {
      const card = textOf((await battleMenu(container, "u1", { kind: "main" }))!);
      assert.equal(card.split("vai mandar").length - 1, 1, card);
      return;
    }
    if (view.awaiting === "move-learn") await battleAction(container, "u1", { kind: "learn", slot: null });
    else await battleAction(container, "u1", { kind: "move", index: 0 });
  }
  assert.fail("a Misty não chegou a mandar o segundo Pokémon");
});

test("canal de atividade: perder para o Brock vira uma linha; vencer treinador comum não", async () => {
  const { container } = await setup(10, 3);
  const events: unknown[] = [];
  Object.assign(container, { activity: (event: unknown) => events.push(event) });
  const [brock] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_BROCK");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED });
  await play(container);
  assert.deepEqual(events, [{ kind: "trainer-battle", userId: "u1", trainer: "Líder Brock", trainerId: "TRAINER_LEADER_BROCK", victory: false, emoji: "npc_brock" }]);
  const later: unknown[] = [];
  const { container: strong } = await setup(9, 50);
  Object.assign(strong, { activity: (event: unknown) => later.push(event) });
  const [youngster] = await findTrainers("firered-leafgreen", "TRAINER_YOUNGSTER_BEN");
  await startNpcBattle(strong, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: youngster! });
  await play(strong);
  assert.deepEqual(later, []);
});

test("começar contra Líder dá FRIENDSHIP_EVENT_LEAGUE_BATTLE para a equipe; metLocation igual ao lugar soma +1 (pokemon.c:5478-5498)", async () => {
  const { container } = await setup(9, 50);
  const [lead] = await container.game.party("u1");
  await container.pokemon.update(lead!.id, { metLocation: "Pewter City" });
  const [brock] = await findTrainers("firered-leafgreen", "TRAINER_LEADER_BROCK");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: SEED, location: "MAPSEC_PEWTER_CITY" });
  assert.match(await play(container), /Você derrotou/);
  // Blastoise: amizade base 70 (nível 0 da tabela: +3) e +1 por estar onde foi encontrado
  assert.equal((await container.game.party("u1"))[0]!.data.friendship, 74);
});

test("treinador comum não dá FRIENDSHIP_EVENT_LEAGUE_BATTLE (só TRAINER_CLASS_LEADER, ELITE_FOUR e CHAMPION)", async () => {
  const { container } = await setup(9, 50);
  const [youngster] = await findTrainers("firered-leafgreen", "TRAINER_YOUNGSTER_BEN");
  await startNpcBattle(container, { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: youngster!, seed: SEED });
  assert.match(await play(container), /Você derrotou/);
  assert.equal((await container.game.party("u1"))[0]!.data.friendship, 70);
});
