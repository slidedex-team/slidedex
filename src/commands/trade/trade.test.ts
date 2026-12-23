import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { SaveRepository } from "../../db/saves.js";
import { newGame, newHoennGame } from "../../modules/campaign/state.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRenderer } from "../../modules/sprites/SpriteRenderer.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { openTradeInvite, tradeButton } from "./trade.js";
import { decideMove, resumeMoveFlow } from "../../modules/items/itemFlow.js";

const data = await GameData.load();
const text = await Translations.load();
const sprites = await SpriteRepository.load();
const json = (payload: { components: { toJSON(): unknown }[] }) => JSON.stringify(payload.components.map((component) => component.toJSON()));

async function setup(users = ["a", "b"], extra: Record<string, number[]> = {}) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text, sprites, spriteRenderer: new SpriteRenderer({ scale: 3 }), trainers, pokemon, bag, game, battles: new BattleRepository(db), teamBattles: new TeamBattleRepository(db), pokedex: new PokedexRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  let seed = 1;
  for (const [index, userId] of users.entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    for (const species of [16, 19, ...(extra[userId] ?? [])]) await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: index + 1 }, seededRng(seed++)), null);
  }
  return container;
}

function click(userId: string, values?: string[]) {
  const screens: string[] = [];
  const interaction = {
    user: { id: userId },
    deferred: false,
    replied: false,
    values: values ?? [],
    isStringSelectMenu: () => Boolean(values),
    async update(payload: { components: { toJSON(): unknown }[] }) {
      this.replied = true;
      screens.push(json(payload));
    },
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: { toJSON(): unknown }[] }) {
      screens.push(json(payload));
    },
    async reply(payload: { components: { toJSON(): unknown }[] }) {
      this.replied = true;
      screens.push(json(payload));
    },
  };
  return { interaction: interaction as never, screens };
}

test("troca: o Confirmar clicado duas vezes faz a troca uma vez só e a tela fica com a troca feita", async () => {
  const container = await setup();
  const opened = await openTradeInvite(container, ".", { userId: "a", name: "A" }, { userId: "b", name: "B" });
  assert.ok("payload" in opened);
  const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))?.[1];
  assert.ok(id, json(opened.payload));
  const prefix = tradeButton.prefix;
  const run = (userId: string, args: string[], values?: string[]) => {
    const fake = click(userId, values);
    return { done: tradeButton.execute(fake.interaction, [id, ...args], container), screens: fake.screens };
  };
  await run("b", ["accept"]).done;
  const [a1] = await container.pokemon.party("a");
  const [b1] = await container.pokemon.party("b");
  await run("a", ["pick", "0"], [String(a1!.id)]).done;
  await run("b", ["pick", "1"], [String(b1!.id)]).done;
  await run("b", ["ok"]).done;
  // o Confirmar de A chega duas vezes (clique duplo) antes da tela mudar
  const first = run("a", ["ok"]);
  const second = run("a", ["ok"]);
  await Promise.all([first.done, second.done]);
  assert.ok(prefix);
  const shown = [...first.screens, ...second.screens];
  assert.equal(shown.filter((screen) => /Troca feita/.test(screen)).length, 1, "a troca aparece feita uma vez");
  assert.ok(!shown.some((screen) => /mudou de lugar/.test(screen)), "o segundo clique não troca a tela da troca feita por um erro");
  assert.equal((await container.pokemon.findById(a1!.id))?.ownerId, "b");
  assert.equal((await container.pokemon.findById(b1!.id))?.ownerId, "a");
});

test("troca: dois treinadores se convidando ao mesmo tempo abrem uma troca só", async () => {
  const container = await setup();
  const results = await Promise.all([openTradeInvite(container, ".", { userId: "a", name: "A" }, { userId: "b", name: "B" }), openTradeInvite(container, ".", { userId: "b", name: "B" }, { userId: "a", name: "A" })]);
  assert.equal(results.filter((result) => "payload" in result).length, 1);
  assert.match(results.map((result) => ("error" in result ? result.error : "")).join(""), /já está numa troca/);
});

/** Dois treinadores novos (as trocas dos testes de cima ficam abertas na memória do módulo) com dois Pokémon cada. */
async function newPair(container: Container, ids: [string, string], seed: number) {
  for (const [index, userId] of ids.entries()) {
    await container.game.register(userId, { trainerId: seed + index, secretId: 7 }, { gender: index ? "female" : "male", clockOffset: 0 });
    for (const species of [16, 19]) await container.game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: seed + index }, seededRng(seed + species)), null);
  }
  const opened = await openTradeInvite(container, ".", { userId: ids[0], name: "Ash" }, { userId: ids[1], name: "Misty" });
  assert.ok("payload" in opened, JSON.stringify(opened));
  const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))?.[1]!;
  const run = async (userId: string, args: string[], values?: string[]) => {
    const fake = click(userId, values);
    await tradeButton.execute(fake.interaction, [id, ...args], container);
  };
  await run(ids[1], ["accept"]);
  return run;
}

test("troca: o treinador original (OT) viaja com o Pokémon e nunca vira o nome de quem recebe", async () => {
  const container = await setup();
  const run = await newPair(container, ["c", "d"], 30);
  const [trainerC, trainerD] = [(await container.trainers.find("c"))!, (await container.trainers.find("d"))!];
  // C manda um Pokémon dele (OT ID de C, sem o nome guardado); D manda um que já veio do Reyley (OT guardado)
  const own = await container.game.addPokemon("c", createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: container.game.otId(trainerC) }, seededRng(50)), null);
  const fromNpc = await container.game.addPokemon("d", { ...createPokemon(data, { species: 122, level: 10, versionGroup: "firered-leafgreen", otId: 1985 }, seededRng(51)), otName: "REYLEY", otGender: "male" }, null);
  assert.notEqual(container.game.otId(trainerD), 1985);
  await run("c", ["pick", "0"], [String(own.owned.id)]);
  await run("d", ["pick", "1"], [String(fromNpc.owned.id)]);
  await run("d", ["ok"]);
  await run("c", ["ok"]);
  const pikachu = (await container.pokemon.findById(own.owned.id))!;
  assert.equal(pikachu.ownerId, "d");
  assert.equal(pikachu.data.otName, "Ash", "o nome de quem mandou fica guardado");
  assert.equal(pikachu.data.otGender, "male");
  const mrMime = (await container.pokemon.findById(fromNpc.owned.id))!;
  assert.equal(mrMime.ownerId, "c");
  assert.equal(mrMime.data.otName, "REYLEY", "o OT que já estava guardado não muda");
});

test("troca: Pokémon de outro treinador sem o OT guardado (trocado antes do campo) continua sem nome inventado", async () => {
  const container = await setup();
  // os Pokémon do newPair têm OT ID 40 e 41, que não são os dos donos ((7 << 16) | n): vieram de outro jogador
  const run = await newPair(container, ["e", "f"], 40);
  const [e1] = await container.pokemon.party("e");
  const [f1] = await container.pokemon.party("f");
  await run("e", ["pick", "0"], [String(e1!.id)]);
  await run("f", ["pick", "1"], [String(f1!.id)]);
  await run("f", ["ok"]);
  await run("e", ["ok"]);
  const moved = (await container.pokemon.findById(e1!.id))!;
  assert.equal(moved.ownerId, "f");
  assert.equal(moved.data.otName, undefined);
});

test("troca: quem recebe registra na Pokédex a espécie que chegou e a evoluída (trade_scene.c e Task_TradeEvolutionScene)", async () => {
  const container = await setup(["c", "d"], { d: [64] });
  const opened = await openTradeInvite(container, ".", { userId: "c", name: "C" }, { userId: "d", name: "D" });
  assert.ok("payload" in opened);
  const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))?.[1];
  const run = (userId: string, args: string[], values?: string[]) => tradeButton.execute(click(userId, values).interaction, [id!, ...args], container);
  await run("d", ["accept"]);
  const [a1] = await container.pokemon.party("c");
  const kadabra = (await container.pokemon.party("d")).find((owned) => owned.data.species === 64)!;
  await run("c", ["pick", "0"], [String(a1!.id)]);
  await run("d", ["pick", "1"], [String(kadabra.id)]);
  await run("d", ["ok"]);
  await run("c", ["ok"]);
  assert.equal((await container.pokemon.findById(kadabra.id))?.data.species, 65);
  const dexC = await container.pokedex!.get("c");
  assert.ok(dexC.caught.has(64) && dexC.caught.has(65));
  assert.ok((await container.pokedex!.get("d")).caught.has(16));
});

async function tradeWith(container: Container, give: number, take: number): Promise<string> {
  const opened = await openTradeInvite(container, ".", { userId: "c", name: "C" }, { userId: "d", name: "D" });
  assert.ok("payload" in opened);
  const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))?.[1];
  const screens: string[] = [];
  const run = async (userId: string, args: string[], values?: string[]) => {
    const clicked = click(userId, values);
    await tradeButton.execute(clicked.interaction, [id!, ...args], container);
    screens.push(...clicked.screens);
  };
  await run("d", ["accept"]);
  await run("c", ["pick", "0"], [String(give)]);
  await run("d", ["pick", "1"], [String(take)]);
  await run("d", ["ok"]);
  await run("c", ["ok"]);
  return screens.at(-1) ?? "";
}

test("troca: o golpe da evolução que não cabe abre a escolha de esquecer para quem recebeu (T_EVOSTATE_REPLACE_MOVE)", async () => {
  const container = await setup(["c", "d"]);
  const kadabra = { ...createPokemon(data, { species: 64, level: 21, versionGroup: "firered-leafgreen", otId: 2 }, seededRng(64)), moves: ["teleport", "kinesis", "confusion", "disable"].map((move) => ({ move, pp: 10, ppUps: 0 })) };
  const { owned } = await container.game.addPokemon("d", kadabra, null);
  const [given] = await container.pokemon.party("c");
  const screen = await tradeWith(container, given!.id, owned.id);
  assert.equal((await container.pokemon.findById(owned.id))?.data.species, 65);
  assert.match(screen, /está tentando aprender \*\*Psybeam\*\*/);
  assert.ok(screen.includes('"custom_id":"learnopen:c:' + owned.id + '"'));
  const prompt = JSON.stringify((await resumeMoveFlow(container, "c", owned.id)).components.map((component) => component.toJSON()));
  assert.match(prompt, /Esquecer qual golpe/);
  await decideMove(container, "c", owned.id, 3);
  assert.deepEqual((await container.pokemon.findById(owned.id))?.data.moves.map((slot) => slot.move), ["teleport", "kinesis", "confusion", "psybeam"]);
});

test("troca sem a National Dex: Onix com Metal Coat começa a evoluir e para sozinho com \"……?\", e o item fica (Task_TradeEvolutionScene)", async () => {
  const container = await setup(["c", "d"]);
  const onix = { ...createPokemon(data, { species: 95, level: 20, versionGroup: "firered-leafgreen", otId: 2 }, seededRng(95)), heldItem: "metal-coat" };
  const { owned } = await container.game.addPokemon("d", onix, null);
  const [given] = await container.pokemon.party("c");
  const screen = await tradeWith(container, given!.id, owned.id);
  const after = (await container.pokemon.findById(owned.id))!.data;
  assert.deepEqual([after.species, after.heldItem], [95, "metal-coat"]);
  assert.match(screen, /está evoluindo!/);
  assert.match(screen, /……\?/);
});

test("troca: o Spinda recebido grava a personalidade dele na Pokédex de quem recebe (HandleSetPokedexFlag, trade_scene.c:1042)", async () => {
  // CanTradeSelectedMon: o Spinda (Hoenn) só passa com a National Dex dos dois
  const container = { ...(await setup(["c", "d"], { d: [327] })), campaigns: { get: async () => ({ state: { flags: ["FLAG_SYS_NATIONAL_DEX"] } }), isTraveling: () => false } } as unknown as Container;
  const opened = await openTradeInvite(container, ".", { userId: "c", name: "C" }, { userId: "d", name: "D" });
  assert.ok("payload" in opened);
  const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))?.[1];
  const run = (userId: string, args: string[], values?: string[]) => tradeButton.execute(click(userId, values).interaction, [id!, ...args], container);
  await run("d", ["accept"]);
  const [a1] = await container.pokemon.party("c");
  const spinda = (await container.pokemon.party("d")).find((owned) => owned.data.species === 327)!;
  await run("c", ["pick", "0"], [String(a1!.id)]);
  await run("d", ["pick", "1"], [String(spinda.id)]);
  await run("d", ["ok"]);
  await run("c", ["ok"]);
  const dexC = await container.pokedex!.get("c");
  assert.ok(dexC.caught.has(327));
  assert.equal(dexC.personalities?.get(327), spinda.data.personality >>> 0);
});

test("troca: a do Cable Club e a do mapa contam em POKéMON TRADES; a da Union Room em UNION TRADES & BATTLES (trade_scene.c:2606, union_room.c:1727)", async () => {
  const { newGame } = await import("../../modules/campaign/state.js");
  const container = await setup(["e", "f"]);
  const campaigns = container.campaigns;
  await campaigns.save("e", newGame());
  await campaigns.save("f", newGame());
  const trade = async (union: boolean) => {
    const opened = await openTradeInvite(container, ".", { userId: "e", name: "E" }, { userId: "f", name: "F" }, union ? { union: true } : {});
    assert.ok("payload" in opened, JSON.stringify(opened));
    const id = /"custom_id":"tr[a-z]*:([0-9a-f]+):accept"/.exec(json(opened.payload))![1]!;
    const run = (userId: string, args: string[], values?: string[]) => tradeButton.execute(click(userId, values).interaction, [id, ...args], container);
    await run("f", ["accept"]);
    const [a1] = await container.pokemon.party("e");
    const [b1] = await container.pokemon.party("f");
    await run("e", ["pick", "0"], [String(a1!.id)]);
    await run("f", ["pick", "1"], [String(b1!.id)]);
    await run("f", ["ok"]);
    await run("e", ["ok"]);
  };
  const stats = async (userId: string) => {
    const vars = (await campaigns.get(userId))!.state.vars;
    return [vars.SLIDEDEX_STAT_POKEMON_TRADES, vars.SLIDEDEX_STAT_UNION_ROOM];
  };
  await trade(false);
  assert.deepEqual(await stats("e"), [1, undefined]);
  assert.deepEqual(await stats("f"), [1, undefined]);
  await trade(true);
  assert.deepEqual(await stats("e"), [1, 1]);
  assert.deepEqual(await stats("f"), [1, 1]);
});

test("troca entre Kanto e Hoenn: só depois da máquina do Celio de um lado e da Liga do outro", async () => {
  const [kanto, hoenn] = ["111111111111111111", "222222222222222222"];
  const container = await setup([]);
  const saves = new SaveRepository((container.trainers as unknown as { db: never }).db);
  await saves.load();
  await container.game.register(kanto, { trainerId: 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
  await saves.activate(hoenn, "hoenn");
  await container.game.register(hoenn, { trainerId: 2, secretId: 9 }, { gender: "male", clockOffset: 0 });
  for (const [id, first, versionGroup] of [[kanto, 16, "firered-leafgreen"], [hoenn, 252, "emerald"]] as const)
    for (const species of [first, 25]) await container.game.addPokemon(id, createPokemon(data, { species, level: 10, versionGroup, otId: 1 }, seededRng(species)), null);
  const ready = (id: string, state: ReturnType<typeof newGame>, ...flags: string[]) => container.campaigns.save(id, { ...state, flags });
  const invite = () => openTradeInvite(container, ".", { userId: kanto, name: "A" }, { userId: hoenn, name: "B" });
  await ready(kanto, newGame());
  await ready(hoenn, newHoennGame());
  assert.match(JSON.stringify(await invite()), /ao Celio/);
  await ready(kanto, newGame(), "FLAG_SYS_CAN_LINK_WITH_RS", "FLAG_SYS_NATIONAL_DEX");
  assert.match(JSON.stringify(await invite()), /vencer a Liga Pokémon de Hoenn/);
  await ready(hoenn, newHoennGame(), "FLAG_SYS_GAME_CLEAR", "FLAG_SYS_NATIONAL_DEX");
  assert.ok("payload" in (await invite()));
});
