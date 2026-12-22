import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createShedinja } from "../../domain/evolution/evolution.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { StorageFullError, TrainerService } from "../trainers/TrainerService.js";
import { PC_CAPACITY } from "../trainers/storage.js";
import { openSession, pcStorage, type Session } from "./service.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

async function setup(userId = "u1") {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register(userId, { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, userId, "Leaf", null)) as Session;
  const otId = game.otId(session.trainer);
  let seed = 1;
  const mon = (species = 16, level = 10) => createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId, shiny: false, heldItem: null }, seededRng(seed++));
  const add = async (species = 16) => (await game.addPokemon(userId, mon(species), null)).owned;
  /** Onde cada Pokémon está: a vaga (número) ou "equipe"; e a conferência de que ninguém some nem repete. */
  const look = async () => {
    const { party, layout } = await pcStorage(container, userId, session.state);
    const all = (await pokemon.page(userId, 0, 5000)).items.map((owned) => owned.id);
    const away = new Set([session.state.daycare?.pokemonId].filter(Boolean));
    const shown = [...party.map((owned) => owned.id), ...layout.slots.flatMap((owned) => (owned ? [owned.id] : [])), ...layout.overflow.map((owned) => owned.id), ...away];
    assert.equal(new Set(shown).size, shown.length, "ninguém aparece duas vezes");
    assert.deepEqual([...shown].sort((a, b) => a! - b!), [...all].sort((a, b) => a - b), "ninguém some");
    const slots = new Map(layout.slots.flatMap((owned, slot) => (owned ? [[owned.id, slot] as const] : [])));
    return { party, layout, slotOf: (id: number) => slots.get(id) ?? (party.some((owned) => owned.id === id) ? "equipe" : undefined) };
  };
  return { db, container, session, game, pokemon, mon, add, look, otId, userId };
}

test("vagas do PC no bot: o save antigo abre igual, e captura, presente, Day-Care, troca, ovo e Shedinja não tiram ninguém do lugar", async () => {
  const { container, session, game, pokemon, mon, add, look, otId, userId } = await setup();
  const team: Awaited<ReturnType<typeof add>>[] = [];
  for (let index = 0; index < 6; index++) team.push(await add(1 + index));
  const boxed: Awaited<ReturnType<typeof add>>[] = [];
  for (let index = 0; index < 35; index++) boxed.push(await add(16));
  // o save de antes (sem pcSlots): a mesma ordem de chegada de sempre, e a lista entra no estado
  assert.equal(session.state.pcSlots, undefined);
  let view = await look();
  assert.deepEqual(boxed.map((owned) => view.slotOf(owned.id)), boxed.map((_, slot) => slot));
  assert.equal(view.layout.changed, true);
  assert.equal((await look()).layout.changed, false, "a segunda vez não muda nada");
  // levar o 3º da CAIXA 1 para a equipe deixa o buraco (antes, todo mundo depois dele andava uma vaga)
  await game.deposit(userId, team[5]!);
  view = await look();
  const deposited = view.slotOf(team[5]!.id);
  assert.equal(deposited, 35, "o depositado vai para a 1ª vaga livre a partir da caixa atual (CAIXA 1, depois a 2)");
  assert.equal(await game.withdraw(userId, boxed[2]!), "added");
  view = await look();
  assert.equal(view.slotOf(boxed[2]!.id), "equipe");
  assert.equal(view.slotOf(boxed[3]!.id), 3, "o de trás não anda");
  // captura com a equipe cheia, com a CAIXA 2 aberta: o buraco da CAIXA 1 fica, ele vai para a CAIXA 2
  session.state.pcBox = 1;
  const caught = await add(19);
  view = await look();
  assert.equal(view.slotOf(caught.id), 36);
  // presente (ovo) com a equipe cheia: a próxima vaga livre
  const egg = (await game.addPokemon(userId, createGiftEgg(data, 175, otId, seededRng(9)), null)).owned;
  assert.equal((await look()).slotOf(egg.id), 37);
  // a Shedinja: com a equipe cheia ela não nasce (CreateShedinja só com vaga na equipe), então o PC não muda
  const idsBefore = (await look()).layout.ids;
  assert.equal(createShedinja(data, mon(291, 20), { preEvolution: 290, partySize: 6 }), null);
  assert.deepEqual((await look()).layout.ids, idsBefore);
  // Day-Care: o da vaga 4 vai para lá (a vaga fica livre) e volta pela equipe
  session.state.daycare = { pokemonId: boxed[4]!.id, steps: 0 };
  view = await look();
  assert.equal(view.slotOf(boxed[4]!.id), undefined);
  assert.equal(view.layout.slots[4], null);
  delete session.state.daycare;
  await pokemon.setPartySlot(boxed[4]!.id, 5);
  await pokemon.setPartySlot(boxed[2]!.id, null);
  view = await look();
  assert.equal(view.slotOf(boxed[4]!.id), "equipe");
  assert.equal(view.slotOf(boxed[2]!.id), 38, "quem voltou para o PC sem passar pelo PC (sem vaga) ganha a próxima livre a partir da caixa atual");
  // troca com outro jogador (só da equipe, como no Cable Club): o que chega fica na vaga do que foi na equipe
  await game.register("u2", { trainerId: 3, secretId: 4 }, { gender: "male", clockOffset: 0 });
  const theirs = (await game.addPokemon("u2", mon(25), null)).owned;
  const mine = (await game.party(userId))[1]!;
  const traded = (await look()).layout.ids;
  assert.equal(await container.pokemon.trade({ id: mine.id, ownerId: userId, newIndex: 900, data: mine.data }, { id: theirs.id, ownerId: "u2", newIndex: 901, data: theirs.data }), true);
  view = await look();
  assert.equal(view.slotOf(theirs.id), "equipe");
  assert.deepEqual(view.layout.ids, traded);
  // ovo chocando na equipe e evolução não mudam ninguém de vaga
  const before = (await look()).layout.ids;
  await pokemon.update(team[0]!.id, { species: 2 });
  assert.deepEqual((await look()).layout.ids, before);
  // a lista estragada (repetido, id que não existe, Pokémon da equipe) se conserta sozinha
  session.state.pcSlots = [boxed[0]!.id, boxed[0]!.id, 999999, team[0]!.id, ...(session.state.pcSlots ?? []).slice(4)];
  view = await look();
  assert.deepEqual([view.slotOf(boxed[0]!.id), view.layout.slots[1], view.layout.slots[2]?.id ?? null], [0, view.layout.slots[1], view.layout.slots[2]?.id ?? null]);
  assert.equal(view.layout.slots.filter((owned) => owned?.id === boxed[0]!.id).length, 1);
});

test("vagas do PC no bot: com as 420 cheias não entra mais ninguém, e o PC de antes do limite mostra quem sobrou", async () => {
  const { session, game, pokemon, mon, add, look, userId } = await setup();
  for (let index = 0; index < 6; index++) await add(10);
  for (let index = 0; index < PC_CAPACITY; index++) await pokemon.insert(userId, 100 + index, mon(16), null);
  assert.equal(await game.storageFull(userId), true);
  await assert.rejects(add(16), StorageFullError);
  let view = await look();
  assert.equal(view.layout.slots.every(Boolean), true);
  // de antes do limite: um a mais (direto no banco) aparece à parte
  const extra = await pokemon.insert(userId, 999, mon(25), null);
  view = await look();
  assert.deepEqual(view.layout.overflow.map((owned) => owned.id), [extra.id]);
  assert.equal(session.state.pcSlots!.length, PC_CAPACITY);
});

test("MOVE POKéMON: as regras do jogo (equipe até 6, sem ficar sem quem lute, carta não vai para a caixa) e ninguém some", async () => {
  const { container, session, pokemon, add, look, userId } = await setup();
  const lead = await add(4);
  const boxed = [await add(16), await add(19)];
  for (const owned of boxed) await pokemon.setPartySlot(owned.id, null);
  await look();
  const { movePc } = await import("./pcMoves.js");
  const move = (from: Parameters<typeof movePc>[3], to: Parameters<typeof movePc>[4]) => movePc(container, userId, session.state, from, to);
  // o único da equipe não vai para a caixa vazia; trocar com um da caixa pode (a equipe continua com quem lute)
  assert.match(((await move({ party: 0 }, { box: 0, slot: 5 })) as { error: string }).error, /sem nenhum Pokémon que lute/);
  assert.equal("ok" in (await move({ party: 0 }, { box: 0, slot: 0 })), true);
  let view = await look();
  assert.deepEqual([view.slotOf(lead.id), view.slotOf(boxed[0]!.id)], [0, "equipe"]);
  // carta não vai para a caixa (nem trocando)
  await pokemon.update(boxed[0]!.id, { heldItem: "orange-mail" });
  assert.match(((await move({ party: 0 }, { box: 0, slot: 1 })) as { error: string }).error, /carta/i);
  await pokemon.update(boxed[0]!.id, { heldItem: null });
  // ovo sozinho na equipe não luta
  const egg = await add(175);
  await pokemon.update(egg.id, { isEgg: true });
  await pokemon.setPartyOrder(userId, [egg.id, boxed[0]!.id]);
  assert.match(((await move({ party: 1 }, { box: 1, slot: 0 })) as { error: string }).error, /sem nenhum Pokémon que lute/);
  // equipe cheia: só trocando (o da caixa entra no lugar do 6º, que vai para a vaga dele)
  for (let index = 0; index < 4; index++) await add(10 + index);
  const sixth = (await container.game.party(userId))[5]!;
  assert.equal("ok" in (await move({ box: 0, slot: 0 }, { party: 5 })), true);
  view = await look();
  assert.deepEqual([view.slotOf(lead.id), view.slotOf(sixth.id)], ["equipe", 0]);
  assert.equal(view.party.length, 6);
  // o desmaiado que entra na caixa sai com o HP cheio (MonToBoxMon)
  const fainted = view.party[5]!;
  await pokemon.update(fainted.id, { hp: 0, status: "burn" });
  assert.equal("ok" in (await move({ party: 5 }, { box: 2, slot: 7 })), true);
  const stored = await pokemon.findById(fainted.id);
  assert.deepEqual([stored!.data.hp, stored!.data.status, (await look()).slotOf(fainted.id)], [null, null, 67]);
  assert.equal(session.state.pcBox, 2, "a caixa onde guardou vira a atual");
});

