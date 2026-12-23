import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { itemConstant } from "../mysteryGift/script.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { decideEvolution, decideMove, useItemFromBag } from "../items/itemFlow.js";
import { finishWords } from "./emerald/easyChat.js";
import { giftItems } from "./emerald/giveScreens.js";
import { FAVORS, ladyOf, QUIZZES, resetLady, type FavorLady, type QuizLady } from "./emerald/lilycoveLady.js";
import { offerDecoration, oldManOf, ownDecorations, storyLabel, type OldMan } from "./emerald/mauvilleMan.js";
import { emeraldAct, emeraldScreen } from "./emerald/screens.js";
import { gameStat } from "./emerald/tv.js";
import { mixRecords, type TrainerRecords } from "./emerald/tvMix.js";
import { countBattleStats, enterSafari, recordPurchase } from "./emerald/tvEvents.js";
import { arrive, mapEntry, resumeScript, settle, walk, type Route } from "./engine.js";
import { useFieldAction } from "./field.js";
import { incrementGameStat } from "./gameStats.js";
import { answerScript, startScript, type ScriptHost } from "./script.js";
import { openSession, saveSession } from "./service.js";
import { newHoennGame, type CampaignState } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const OLD_MAN = "MauvilleCity_PokemonCenter_1F_EventScript_MauvilleOldMan";
const LADY = "LilycoveCity_PokemonCenter_1F_EventScript_LilycoveLady";

/** trainerId decide quem aparece: o último algarismo / 2 em Mauville e o resto por 6 / 2 em Lilycove. */
function makeHost(trainerId: number, seed = 1) {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_MAUVILLE_CITY_POKEMON_CENTER_1F" };
  let value = seed;
  const bag: Record<string, number> = {};
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: false, trainerId,
    rng: { next32: () => (value = (Math.imul(value, 1103515245) + 24691) >>> 0) },
    itemName: (item: string) => item, moveName: (move: string) => move, speciesName: (dex: number) => "#" + dex, speciesDex: () => undefined,
    seenSpecies: async () => new Set([252, 273]), pokedex: async () => ({ seen: 2, caught: 1 }), party: async () => [], heal: async () => undefined, localTime: () => ({ days: 1, hours: 12, minutes: 0 }),
    addItem: async (item: string, quantity: number) => { bag[item] = (bag[item] ?? 0) + quantity; return true; },
    removeItem: async (item: string, quantity: number) => { if ((bag[item] ?? 0) < quantity) return false; bag[item]! -= quantity; return true; },
    itemSpace: async () => true, hasItem: async () => false,
  } as unknown as ScriptHost;
  return { host, state, bag };
}

type Answer = number | string | string[] | undefined;

/** Lê e responde: número para Sim/Não e listas, palavras para as janelas, ITEM_* para a mochila e a posição para o Trader. */
async function talk({ host, state }: { host: ScriptHost; state: CampaignState }, label: string, answers: Answer[], always?: number): Promise<string> {
  const read: string[] = [];
  await startScript(host, label, mapEntry);
  for (let guard = 0; guard < 80; guard++) {
    await settle(host);
    for (const frame of state.frames.splice(0)) read.push(frame.text);
    if (!state.script) break;
    const { pause } = state.script;
    if (pause?.kind === "words") {
      assert.equal(finishWords(host, pause, answers.shift() as string[] | undefined), undefined);
      await resumeScript(host);
    } else if (pause?.kind === "give-item") {
      const item = answers.shift() as string | undefined;
      if (item) state.vars.VAR_ITEM_ID = item;
      state.vars.VAR_RESULT = item ? 1 : 0;
      await resumeScript(host);
    } else if (pause?.kind === "offer-decor") {
      offerDecoration(host, answers.shift() as number | undefined);
      await resumeScript(host);
    } else if (pause?.kind === "yesno" || pause?.kind === "choice") {
      const answer = answers.length ? answers.shift() : always;
      assert.equal(typeof answer, "number", "faltou responder: " + read.at(-1));
      await answerScript(host, answer as number, mapEntry);
    }
    else await resumeScript(host);
  }
  assert.equal(state.script, undefined, "o script acabou");
  assert.equal(answers.length, 0, "todas as respostas foram usadas");
  assert.doesNotMatch(read.join("\n"), /STR_VAR|undefined/);
  return read.join("\n");
}

const flat = (text: string) => text.replace(/\s+/g, " ");

test("o ID do treinador decide quem está em Mauville e em Lilycove", () => {
  assert.deepEqual([10, 12, 14, 16, 18, 19].map((id) => oldManOf(makeHost(id).host).kind), ["bard", "hipster", "trader", "storyteller", "giddy", "giddy"]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((id) => ladyOf(makeHost(id).host).id), [0, 0, 1, 1, 2, 2]);
});

test("Bardo: canta a música dele, aceita uma letra nova e só uma por vez", async () => {
  const game = makeHost(10);
  const first = await talk(game, OLD_MAN, [1, 1, ["OLÁ", "MUNDO", "DE NOVO", "SIM"], 1]);
  assert.match(first, /♪ SACODE ISSO E FAZ ♪/);
  assert.match(first, /♪ OLÁ MUNDO ♪/);
  assert.deepEqual(game.state.oldMan, { kind: "bard", song: ["OLÁ", "MUNDO", "DE NOVO", "SIM"], changed: true });
  assert.match(await talk(game, OLD_MAN, [1]), /♪ OLÁ MUNDO ♪/);
});

test("Bardo: a letra recusada não fica, e a mesma letra é desistência", async () => {
  const game = makeHost(10);
  await talk(game, OLD_MAN, [1, 1, ["A", "B", "C", "D"], 0, undefined]);
  const man = game.state.oldMan as Extract<OldMan, { kind: "bard" }>;
  assert.deepEqual([man.song, man.changed], [undefined, undefined]);
});

test("Hipster: ensina uma gíria nova por mistura", async () => {
  const game = makeHost(12);
  await talk(game, OLD_MAN, []);
  assert.equal(game.state.sayings?.length, 1);
  assert.ok(game.state.flags.includes("FLAG_UNLOCKED_TRENDY_SAYINGS"));
  await talk(game, OLD_MAN, []);
  assert.equal(game.state.sayings?.length, 1, "já ensinou");
});

test("Trader: troca uma decoração guardada; a que está em uso não vai", async () => {
  const game = makeHost(14);
  assert.match(flat(await talk(game, OLD_MAN, [1, 0, 1])), /decora/i, "sem decorações ele não troca");
  game.state.decorations = ["DECOR_SMALL_DESK", "DECOR_PIKACHU_DOLL"];
  game.state.roomDecorations = [{ id: "DECOR_PIKACHU_DOLL", x: 1, y: 1 }] as CampaignState["roomDecorations"];
  const own = ownDecorations(game.state).map(({ id }) => id);
  const text = await talk(game, OLD_MAN, [1, 0, 1, own.indexOf("DECOR_PIKACHU_DOLL"), own.indexOf("DECOR_SMALL_DESK"), 1]);
  assert.match(text, /Tristan/);
  assert.deepEqual([...game.state.decorations].sort(), ["DECOR_DUSKULL_DOLL", "DECOR_PIKACHU_DOLL"]);
  const trader = game.state.oldMan as Extract<OldMan, { kind: "trader" }>;
  assert.deepEqual([trader.offers[0], trader.traded], [{ name: "Brendan", decoration: "DECOR_SMALL_DESK" }, true]);
  await talk(game, OLD_MAN, [1]);
});

test("Storyteller: a lenda nasce de um número do jogador e cresce com ele", async () => {
  const game = makeHost(16);
  await talk(game, OLD_MAN, [1, 1]);
  assert.deepEqual((game.state.oldMan as Extract<OldMan, { kind: "storyteller" }>).tales, [], "sem nenhum número, nada vira lenda");
  game.state.vars.SLIDEDEX_STAT_USED_SPLASH = 7;
  assert.match(await talk(game, OLD_MAN, [1, 1]), /7/);
  const teller = game.state.oldMan as Extract<OldMan, { kind: "storyteller" }>;
  assert.deepEqual(teller.tales, [{ stat: "USED_SPLASH", name: "Brendan", value: 7 }]);
  game.state.vars.SLIDEDEX_STAT_USED_SPLASH = 9;
  assert.match(await talk(game, OLD_MAN, [1, 0]), /Brendan/);
  assert.equal(teller.tales[0]!.value, 9);
  await talk(game, OLD_MAN, [1, 1]);
});

test("Storyteller: as 36 histórias têm título, ação e texto", () => {
  const labels = Object.keys(world.texts).filter((label) => /^MauvilleCity_PokemonCenter_1F_Text_\w+Title$/.test(label));
  assert.equal(labels.length, 36);
  for (const part of ["Title", "Action", "Story"] as const) assert.ok(world.texts[storyLabel("USED_CUT", part)]);
});

test("Giddy: conta até dez coisas e para", async () => {
  const game = makeHost(18);
  const text = await talk(game, OLD_MAN, [1], 1);
  assert.match(text, /conversar de novo|Tchau/i);
  const giddy = game.state.oldMan as Extract<OldMan, { kind: "giddy" }>;
  assert.equal(giddy.words.length, 10);
  assert.equal(giddy.told, 0, "a próxima conversa sorteia outras");
  assert.ok(giddy.words.slice(6).every((word) => word === null || /^#(252|273)$/.test(word)), "da sétima em diante a palavra é um Pokémon visto");
});

test("Favor Lady: cinco presentes de que ela gosta valem o prêmio", async () => {
  const game = makeHost(2);
  game.state.lady = { id: 1, state: "ready", favor: 3, best: "nugget", given: 0 };
  const refused = await talk(game, LADY, [1, undefined, 1]);
  assert.match(refused, /brilhante/);
  assert.match(await talk(game, LADY, [1, "ITEM_POTION"]), /ITEM_POTION/);
  const lady = game.state.lady as FavorLady;
  assert.deepEqual([lady.state, lady.given, lady.last?.liked], ["completed", 0, false]);
  await talk(game, LADY, []);
  for (let times = 1; times <= 4; times++) {
    game.state.lady = resetLady(game.state.lady!);
    await talk(game, LADY, [1, "ITEM_PEARL"]);
  }
  assert.equal((game.state.lady as FavorLady).given, 4);
  game.state.lady = resetLady(game.state.lady!);
  await talk(game, LADY, [1, "ITEM_STARDUST"]);
  assert.equal(game.bag.ITEM_HEART_SCALE, 1);
  assert.deepEqual([(game.state.lady as FavorLady).state, (game.state.lady as FavorLady).given], ["completed", 0]);
});

test("Favor Lady: o item preferido vale na hora", async () => {
  const game = makeHost(2);
  game.state.lady = { id: 1, state: "ready", favor: 0, best: "max-repel", given: 0 };
  await talk(game, LADY, [1, "ITEM_MAX_REPEL"]);
  assert.equal(game.bag.ITEM_LUXURY_BALL, 1);
});

test("Quiz Lady: a resposta certa ganha o prêmio e a errada não", async () => {
  const game = makeHost(0);
  game.state.lady = { id: 0, state: "ready", question: 0, answer: "POKÉDEX", prize: "ITEM_GLITTER_MAIL" };
  await talk(game, LADY, [1, ["poke dex"], 0]);
  assert.equal(game.bag.ITEM_GLITTER_MAIL, 1);
  game.state.lady = { id: 0, state: "ready", question: 0, answer: "POKÉDEX", prize: "ITEM_GLITTER_MAIL" };
  assert.match(await talk(game, LADY, [1, ["CÂMERA"], 0]), /POKÉDEX/);
  assert.equal(game.bag.ITEM_GLITTER_MAIL, 1);
});

test("Quiz Lady: o quiz do jogador leva o prêmio dele e outro treinador responde", async () => {
  const game = makeHost(0);
  game.bag.ITEM_NUGGET = 1;
  game.state.lady = { id: 0, state: "completed", question: 0, answer: "POKÉDEX", prize: "ITEM_GLITTER_MAIL" };
  await talk(game, LADY, [1, "ITEM_NUGGET", ["Qual é o meu inicial?", "TREECKO"]]);
  assert.equal(game.bag.ITEM_NUGGET, 0);
  const quiz = game.state.lady as QuizLady;
  assert.deepEqual([quiz.question, quiz.answer, quiz.author?.name, quiz.waiting], ["Qual é o meu inicial?", "TREECKO", "Brendan", true]);
  await talk(game, LADY, []);

  const friend = makeHost(2);
  const records: TrainerRecords[] = [{ userId: "u1", name: "Brendan", shows: [], news: [], trends: [], lady: quiz, oldMan: { kind: "hipster", taught: true } }];
  Object.assign(friend.host, { playerName: "May", clock: () => 1, serverRecords: async () => records });
  await mixRecords(friend.host);
  assert.deepEqual(friend.state.oldMan, { kind: "hipster" }, "o que chega atende de novo");
  assert.equal(quiz.waiting, true, "o do dono não muda");
  await talk(friend, LADY, [1, ["Treecko"], 0]);
  assert.equal(friend.bag.ITEM_NUGGET, 1);
});

test("contagens do Storyteller: degrau, chuva, pescaria, Itemfinder, Safari, árvore, compra, batalha e jogo salvo", async () => {
  const { host, state } = makeHost(16);
  state.map = "MAP_ROUTE101";
  const count = (name: string) => gameStat(state, name);
  const step = (path: { x: number; y: number }[]) => walk(host, { path: path.map((at) => ({ ...at, z: 3 })), destination: { label: "x" } } as unknown as Route, host.rng!);
  step([{ x: 10, y: 10 }, { x: 10, y: 12 }, { x: 10, y: 13 }]);
  assert.equal(count("JUMPED_DOWN_LEDGES"), 1);
  state.session.weather = "WEATHER_RAIN";
  step([{ x: 10, y: 13 }, { x: 10, y: 14 }, { x: 10, y: 15 }]);
  assert.equal(count("GOT_RAINED_ON"), 1, "a mesma chuva conta uma vez");
  state.session.weather = "WEATHER_SUNNY";
  step([{ x: 10, y: 14 }, { x: 10, y: 15 }]);
  state.session.weather = "WEATHER_RAIN_THUNDERSTORM";
  step([{ x: 10, y: 15 }, { x: 10, y: 14 }]);
  assert.equal(count("GOT_RAINED_ON"), 2);

  state.map = "MAP_ROUTE102";
  Object.assign(host, { speciesDex: () => 129 });
  let bites = 0;
  for (let times = 0; times < 20; times++) if ((await arrive(host, { kind: "fish", rod: "old-rod" })).encounter) bites++;
  assert.ok(bites > 0 && bites < 20);
  assert.equal(count("FISHING_ENCOUNTERS"), bites, "só quando fisga");

  Object.assign(host, { abilities: { moves: {}, rods: [], items: new Set(["itemfinder"]) } });
  await useFieldAction(host, "f:itemfinder", host.rng!);
  assert.equal(count("USED_ITEMFINDER"), 1);
  enterSafari(state);
  assert.equal(count("ENTERED_SAFARI_ZONE"), 1);
  recordPurchase(state, "potion", 5, 300);
  assert.equal(count("SHOPPED"), 1, "uma compra, não cinco");
  countBattleStats(state, { caught: 7, report: { foe: 1, damaged: false, faints: 0, heals: 0, balls: 1, mons: [1, 0], turns: 3, splashes: 2, struggles: 1 } });
  countBattleStats(state, { caught: 8, safariBalls: 3 });
  assert.deepEqual([count("POKEMON_CAPTURES"), count("USED_SPLASH"), count("USED_STRUGGLE")], [1, 2, 1]);
  state.frames = [];
  state.script = { stack: [], pause: { kind: "yesno", multichoice: false, save: true } };
  await answerScript(host, 1, mapEntry);
  assert.equal(count("SAVED_GAME"), 1);
  state.script = undefined;
  state.frames = [];
  for (const label of ["EventScript_UseCut", "EventScript_UseRockSmash"]) {
    await startScript(host, label, mapEntry);
    state.script = undefined;
  }
  assert.deepEqual([count("USED_CUT"), count("USED_ROCK_SMASH")], [1, 1]);
  assert.equal(newHoennGame().vars.SLIDEDEX_STAT_SHOPPED, undefined);
});

test("mochila: os itens das ladies existem, e a tela só entrega o que pode sair", async () => {
  await inRegion("hoenn", async () => {
    const data = await GameData.load();
    for (const { items, prize } of FAVORS) for (const item of [...items, prize.slice(5).toLowerCase().replace(/_/g, "-")]) assert.ok(data.item(item), item);
    for (const { prize, options, answer } of QUIZZES) assert.ok(options[answer] && data.item(prize.slice(5).toLowerCase().replace(/_/g, "-")), prize);
    const db = await openDatabase("file::memory:");
    const [trainers, pokemon, bag, battles, campaigns] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new BattleRepository(db), new CampaignRepository(db)];
    const game = new TrainerService(data, trainers, pokemon, bag);
    const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), trainers, pokemon, bag, game, battles, campaigns, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
    await game.register("u1", { trainerId: 2, secretId: 2 }, { gender: "female", clockOffset: 0 });
    const opened = await openSession(container, "u1", "May", null);
    assert.ok(!("error" in opened));
    if ("error" in opened) return;
    const { host, state } = opened;
    for (const item of ["pearl", "hm01", "tm15", "mach-bike", "enigma-berry"]) await bag.add("u1", item, 1);
    assert.deepEqual((await giftItems(opened)).map(({ item }) => item).filter((item) => item !== "potion"), ["pearl", "tm15"]);
    state.lady = { id: 1, state: "ready", favor: 3, best: "pearl", given: 0 };
    state.script = undefined;
    state.frames = [];
    await startScript(host, LADY, mapEntry);
    await settle(host);
    state.frames = [];
    await answerScript(host, 1, mapEntry);
    await settle(host);
    state.frames = [];
    assert.equal(state.script!.pause?.kind, "give-item");
    assert.ok(await emeraldScreen(opened, "### x"));
    await emeraldAct(opened, ["ok", "pearl"], []);
    assert.equal((await bag.get("u1")).pearl ?? 0, 0);
    assert.equal(state.vars.VAR_ITEM_ID, itemConstant("pearl"));
    state.script = undefined;
    await saveSession(opened);
    await incrementGameStat(container, ["u1"], "SLIDEDEX_STAT_CHECKED_POKEDEX");
    const saved = (await campaigns.get("u1"))!.state;
    assert.equal(gameStat(saved, "CHECKED_POKEDEX"), 1);
    const { owned } = await game.addPokemon("u1", createPokemon(data, { species: 252, level: 15, versionGroup: "emerald", otId: 1, shiny: false }, seededRng(5)), null);
    await bag.add("u1", "rare-candy", 1);
    let card = JSON.stringify((await useItemFromBag(container, "u1", "rare-candy", 0)).components);
    for (let guard = 0; card.includes('"learn:') && guard < 5; guard++) card = JSON.stringify((await decideMove(container, "u1", owned.id, -1)).components);
    await decideEvolution(container, "u1", owned.id, true);
    assert.equal((await pokemon.findById(owned.id))!.data.species, 253);
    assert.equal(gameStat((await campaigns.get("u1"))!.state, "EVOLVED_POKEMON"), 1);
    assert.deepEqual((await campaigns.records()).find((row) => row.userId === "u1")?.lady, saved.lady);
  });
});
