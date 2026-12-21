import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg, hatchEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { INGAME_TRADES } from "../campaign/ingameTrades.js";
import { mapEntry } from "../campaign/engine.js";
import { startScript } from "../campaign/script.js";
import { openSession, type Session } from "../campaign/service.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { eventPokemon } from "../mysteryGift/host.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { originalTrainer, stampOriginalTrainer, UNKNOWN_OT_NAME } from "./originalTrainer.js";
import { summaryMon } from "./summary.js";
import { memoInput } from "../summary-render/common.js";
import { SUMMARY_TEXT } from "../summary-render/labels.js";
import { IN_GAME_TRADE } from "./metLocation.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  const otId = game.otId(session.trainer);
  const add = async (instance: Parameters<TrainerService["addPokemon"]>[1]) => (await game.addPokemon("u1", instance, null)).owned;
  const mon = (species: number, monOtId = otId, seed = species) => createPokemon(data, { species, level: 20, versionGroup: "firered-leafgreen", otId: monOtId, shiny: false, heldItem: null }, seededRng(seed));
  return { container, session, otId, add, mon };
}

const leaf = { name: "Leaf", gender: "female" as const, otId: 0x20001 };

test("OT: o guardado vale; sem ele, o OT ID do dono é dele, o de troca com NPC é do NPC e o resto fica ?????", () => {
  const base = createPokemon(data, { species: 25, level: 5, versionGroup: "firered-leafgreen", otId: leaf.otId }, seededRng(1));
  assert.deepEqual(originalTrainer(base, leaf), { name: "Leaf", gender: "female" });
  assert.deepEqual(originalTrainer({ ...base, otName: "REYLEY", otGender: "male" }, leaf), { name: "REYLEY", gender: "male" });
  // Mystery Gift: o nome sem o bit de gênero (0 = MALE)
  assert.deepEqual(originalTrainer({ ...base, otId: 777, otName: "EVENTO" }, leaf), { name: "EVENTO", gender: "male" });
  // trocado com a Norma antes do campo existir: OT ID 60042 e personalidade 0x5c77ecfa do ingame_trades.h
  const norma = INGAME_TRADES.INGAME_TRADE_TANGELA!;
  assert.deepEqual(originalTrainer({ ...base, otId: norma.otId, personality: norma.personality }, leaf), { name: "NORMA", gender: "female" });
  // o mesmo OT ID com outra personalidade não é o da Norma: veio de outro jogador e o nome não se sabe
  assert.deepEqual(originalTrainer({ ...base, otId: norma.otId, personality: 1 }, leaf), { name: UNKNOWN_OT_NAME, gender: "male" });
  // sem saber o OT ID do dono (sem cadastro), fica o dono, como antes
  assert.deepEqual(originalTrainer({ ...base, otId: 5 }, { name: "Leaf", gender: "female" }), { name: "Leaf", gender: "female" });
});

test("OT na troca entre jogadores: o do remetente é guardado; o já guardado e o desconhecido não mudam", () => {
  const sender = { name: "Ash", gender: "male" as const, otId: 99 };
  const own = createPokemon(data, { species: 25, level: 5, versionGroup: "firered-leafgreen", otId: 99 }, seededRng(2));
  assert.deepEqual([stampOriginalTrainer(own, sender).otName, stampOriginalTrainer(own, sender).otGender], ["Ash", "male"]);
  assert.equal(stampOriginalTrainer({ ...own, otName: "Leaf", otGender: "female" }, sender).otName, "Leaf");
  assert.equal(stampOriginalTrainer({ ...own, otId: 12345 }, sender).otName, undefined);
});

test("OT na troca com NPC: o Pokémon do Reyley e o da Elyssa vêm com o nome e o gênero do ingame_trades.h", async () => {
  const { container, session, add, mon } = await setup();
  const abra = await add(mon(63));
  const reyley = INGAME_TRADES.INGAME_TRADE_MR_MIME!;
  await session.host.tradeMon(abra.id, 122, reyley);
  const mrMime = (await container.pokemon.findById(abra.id))!;
  assert.equal(mrMime.data.otId, 1985);
  assert.deepEqual([mrMime.data.otName, mrMime.data.otGender], ["REYLEY", "male"]);
  const summary = summaryMon(container, mrMime, "firered-leafgreen", { name: "Leaf", gender: "female", otId: container.game.otId(session.trainer) });
  assert.deepEqual([summary.otName, summary.otGender, summary.otId], ["REYLEY", "male", 1985]);
  // a Elyssa está como MALE no original
  const spearow = await add(mon(21));
  await session.host.tradeMon(spearow.id, 83, INGAME_TRADES.INGAME_TRADE_FARFETCHD!);
  const farfetchd = (await container.pokemon.findById(spearow.id))!;
  assert.deepEqual([farfetchd.data.otName, farfetchd.data.otGender], ["ELYSSA", "male"]);
});

test("OT do ovo chocado: quem chocou (CreateMon com OT_ID_PLAYER_ID), mesmo que o ovo tenha vindo de outro", async () => {
  const { container, session, otId, add } = await setup();
  await add(createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId, shiny: false, heldItem: null }, seededRng(3)));
  const gift = { ...createGiftEgg(data, 175, 4321, seededRng(4)), otName: "Ash", otGender: "male" as const, friendship: 0 };
  await add(gift);
  const hatched = await session.host.eggs!.hatch(1);
  assert.ok(hatched);
  const togepi = (await container.pokemon.findById(hatched.id))!;
  assert.equal(togepi.data.otId, otId);
  assert.deepEqual([togepi.data.otName, togepi.data.otGender], ["Leaf", "female"]);
  // sem o OT de quem chocou, o hatchEgg não deixa o nome de quem mandou o ovo
  assert.equal(hatchEgg(data, gift, otId, "Five Island").otName, undefined);
});

test("OT do Mystery Gift: o nome do treinador do presente", () => {
  const mew = eventPokemon(data, { kind: "pokemon", species: 151, level: 10, moves: [], otName: "EVENTO", otId: 4242 }, seededRng(5));
  assert.deepEqual([mew.otName, mew.otGender, mew.otId], ["EVENTO", undefined, 4242]);
});

test("OT no banco: as colunas ot_name e ot_gender guardam e devolvem; vazias, o Pokémon não ganha o campo", async () => {
  const { container, add, mon } = await setup();
  const saved = await add({ ...mon(122, 1985), otName: "REYLEY", otGender: "male" });
  const again = (await container.pokemon.findById(saved.id))!;
  assert.deepEqual([again.data.otName, again.data.otGender], ["REYLEY", "male"]);
  const plain = (await container.pokemon.findById((await add(mon(25))).id))!;
  assert.equal("otName" in plain.data, false);
  assert.equal("otGender" in plain.data, false);
});

test("OT no resumo e na Day-Care: os de antes caem no dono quando o OT ID é dele, no NPC da troca ou em ?????", async () => {
  const { container, session, otId, add, mon } = await setup();
  const owner = { name: "Leaf", gender: "female" as const, otId };
  const own = await add(mon(25));
  const garett = INGAME_TRADES.INGAME_TRADE_SEEL!;
  const oldTrade = await add({ ...mon(86, garett.otId), personality: garett.personality });
  const fromPlayer = await add(mon(19, 31337));
  assert.deepEqual([own, oldTrade, fromPlayer].map((owned) => summaryMon(container, owned, "firered-leafgreen", owner).otName), ["Leaf", "GARETT", "?????"]);
  // GetDaycareMonNicknames: gStringVar3 é o OT do primeiro Pokémon da Day-Care
  for (const [owned, expected] of [[own, "Leaf"], [oldTrade, "GARETT"], [fromPlayer, "?????"]] as const) {
    session.state.eggDaycare = { mons: [{ pokemonId: owned.id, steps: 0 }], compatibility: 0, offspring: 0, counter: 0 };
    session.state.map = "MAP_FOUR_ISLAND";
    session.state.frames = [];
    await startScript(session.host, "FourIsland_EventScript_DaycareMan", mapEntry);
    assert.equal(session.state.strVars.STR_VAR_3, expected);
    delete session.state.script;
  }
});

test("memo do resumo de Pokémon de outro treinador (PokeSum_PrintTrainerMemo_Mon_NotHeldByOT): aparentemente em Kanto e Sevii, troca fora delas", async () => {
  const { container, otId, add, mon } = await setup();
  const owner = { name: "Leaf", gender: "female" as const, otId };
  const memo = async (instance: Parameters<typeof add>[0]) => {
    const summary = summaryMon(container, await add(instance), "firered-leafgreen", owner);
    return SUMMARY_TEXT["firered-leafgreen"].memo(memoInput(summary)).map((part) => part.text).join("").split("\n").slice(1).join(" / ");
  };
  const at = (species: number, monOtId: number, metLocation: string, metLevel = 20) => ({ ...mon(species, monOtId), nature: "docile" as const, metLocation, metLevel });
  // HeldByOT: o OT ID é o do dono
  assert.equal(await memo(at(25, otId, "MAPSEC_ROUTE_1")), "Encontrado em ROUTE 1 no nv. 20.");
  // NotHeldByOT em Kanto e Sevii: gText_PokeSum_ApparentlyMet com o lugar; o chocado também (nv. 5)
  assert.equal(await memo(at(25, 31337, "MAPSEC_ROUTE_1")), "Aparentemente encontrado em / ROUTE 1 no nv. 20.");
  assert.equal(await memo(at(175, 31337, "MAPSEC_FIVE_ISLAND", 0)), "Aparentemente encontrado em / FIVE ISLAND no nv. 5.");
  // fora de Kanto e Sevii (MapSecIsInKantoOrSevii falso): gText_PokeSum_MetInATrade
  assert.equal(await memo(at(25, 31337, "MAPSEC_LITTLEROOT_TOWN")), "Obtido em uma troca.");
  assert.equal(await memo(at(122, 1985, IN_GAME_TRADE)), "Obtido em uma troca.");
  // METLOC_FATEFUL_ENCOUNTER: gText_PokeSum_FatefulEncounterMet nos dois
  assert.equal(await memo(at(151, 31337, "Presente", 10)), "Obtido num encontro fatídico / no nv. 10.");
  // sem o OT ID do dono (sem cadastro), fica o memo de antes
  const unknown = summaryMon(container, await add(at(25, 31337, "MAPSEC_ROUTE_1")), "firered-leafgreen", { name: "Leaf", gender: "female" });
  assert.equal(SUMMARY_TEXT["firered-leafgreen"].memo(memoInput(unknown)).map((part) => part.text).join(""), "Natureza DÓCIL.\nEncontrado em ROUTE 1 no nv. 20.");
});
