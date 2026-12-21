import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { paths } from "../../shared/paths.js";
import { newGame } from "../campaign/state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { giveHeldItem, takeHeldItem } from "../items/heldItems.js";
import { composeMailboxScreen, composeMailScreen, mailboxListTop } from "../mail-render/index.js";
import { createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { giveMail, heldMail, isMail, mailbox, mailboxToBag, mailboxToPokemon, mailDesign, mailLines, mailWordsFromLines, moveMailWithTrade, PC_MAIL_SLOTS, takeMail } from "./mail.js";

const data = await GameData.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, campaigns, battles: new BattleRepository(db), emojis: new EmojiRegistry(), text: await Translations.load() } as unknown as Container;
  const add = async (userId: string, species: number) =>
    (await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species)), null)).owned;
  for (const [userId, trainerId] of [["u1", 1], ["u2", 2]] as const) {
    await game.register(userId, { trainerId, secretId: 9 }, { gender: "male", clockOffset: 0 });
    await campaigns.save(userId, newGame());
  }
  return { container, bag, pokemon, campaigns, add };
}

const pixel = (image: RgbaImage, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

test("carta: as 5 linhas do Easy Chat viram as 9 palavras (2 por linha e 1 na última), sem formatação do Discord", () => {
  const words = mailWordsFromLines(["Oi  Misty!", "seu **Psyduck** está ótimo", "", "até amanhã no ginásio", "tchau tchau tchau"]);
  assert.deepEqual(words, ["Oi", "Misty!", "seu", "Psyduck está ótimo", "", "", "até", "amanhã no ginásio", "tchau tchau"]);
  assert.deepEqual(mailLines(words), ["Oi Misty!", "seu Psyduck está ótimo", "", "até amanhã no ginásio", "tchau tchau"]);
  assert.equal(mailLines(mailWordsFromLines(["a".repeat(30) + " " + "b".repeat(30)]))[0], "a".repeat(12) + " " + "b".repeat(12), "a linha não passa de 2 palavras de 12");
  assert.ok(isMail("orange-mail") && isMail("retro-mail") && !isMail("potion") && !isMail(null));
  assert.equal(mailDesign("dream-mail"), "dream");
  assert.equal(mailDesign("potion"), "orange", "ReadMail: o que não é carta vira Orange Mail");
});

test("carta: dar escreve e prende a carta; em branco não vale; com carta não segura outro item nem troca", async () => {
  const { container, bag, pokemon, campaigns, add } = await setup();
  const owned = await add("u1", 25);
  await bag.add("u1", "orange-mail", 1);
  await bag.add("u1", "potion", 1);
  const state = (await campaigns.get("u1"))!.state;
  const blank = await giveMail(container, state, owned, "orange-mail", Array(9).fill(""), "Ash");
  assert.equal(blank.ok, false);
  assert.equal((await bag.get("u1"))["orange-mail"], 1, "a carta em branco continua na mochila");
  const words = mailWordsFromLines(["Oi Misty!"]);
  assert.deepEqual(await giveMail(container, state, owned, "orange-mail", words, "Ash"), { ok: true, given: "orange-mail" });
  const holder = (await pokemon.findById(owned.id))!;
  assert.equal(holder.data.heldItem, "orange-mail");
  assert.equal((await bag.get("u1"))["orange-mail"], undefined);
  assert.deepEqual(heldMail(state, holder), { item: "orange-mail", words, author: "Ash", species: 25 });
  assert.equal((await giveHeldItem(container, "u1", holder, "potion")).ok, false, "a carta precisa sair antes");
  assert.equal((await takeHeldItem(container, "u1", holder)).ok, false, "a carta sai pela tela da carta");
  assert.equal((await giveHeldItem(container, "u1", (await add("u1", 1)), "orange-mail")).ok, false, "a carta só vai escrita");
});

test("carta: tirar manda para a caixa de correio (até 10) ou volta para a mochila sem a mensagem", async () => {
  const { container, bag, pokemon, campaigns, add } = await setup();
  const state = (await campaigns.get("u1"))!.state;
  const owned = await add("u1", 25);
  await bag.add("u1", "wood-mail", 2);
  await giveMail(container, state, owned, "wood-mail", mailWordsFromLines(["Olá"]), "Ash");
  assert.deepEqual(await takeMail(container, state, (await pokemon.findById(owned.id))!, "pc"), { ok: true, message: "A carta foi mandada para o seu PC." });
  assert.equal((await pokemon.findById(owned.id))!.data.heldItem, null);
  assert.equal(mailbox(state).length, 1);
  assert.equal(mailbox(state)[0]!.words[0], "Olá");
  assert.equal(state.mail?.held, undefined);
  await giveMail(container, state, (await pokemon.findById(owned.id))!, "wood-mail", mailWordsFromLines(["Tchau"]), "Ash");
  state.mail!.box = Array.from({ length: PC_MAIL_SLOTS }, () => ({ ...mailbox(state)[0]! }));
  const full = await takeMail(container, state, (await pokemon.findById(owned.id))!, "pc");
  assert.deepEqual(full, { ok: false, reason: "A caixa de correio do seu PC está cheia." });
  assert.equal((await takeMail(container, state, (await pokemon.findById(owned.id))!, "bag")).ok, true);
  assert.equal((await bag.get("u1"))["wood-mail"], 1, "o papel volta para a mochila");
  assert.equal(heldMail(state, (await pokemon.findById(owned.id))!), undefined);
});

test("caixa de correio: MANDAR P/ MOCHILA apaga a mensagem e DAR só vai para quem não segura nada", async () => {
  const { container, bag, pokemon, campaigns, add } = await setup();
  const state = (await campaigns.get("u1"))!.state;
  const mail = { item: "dream-mail", words: mailWordsFromLines(["Boa", "noite"]), author: "Misty", species: 120 };
  state.mail = { box: [mail, { ...mail, item: "fab-mail" }] };
  const holding = await add("u1", 25);
  await pokemon.update(holding.id, { ...holding.data, heldItem: "potion" });
  assert.equal((await mailboxToPokemon(container, state, (await pokemon.findById(holding.id))!, 0)).ok, false);
  const free = await add("u1", 7);
  assert.equal((await mailboxToPokemon(container, state, free, 0)).ok, true);
  assert.deepEqual(heldMail(state, (await pokemon.findById(free.id))!), mail, "a carta vai inteira, com o autor de antes");
  assert.deepEqual(await mailboxToBag(container, state, "u1", 0), { ok: true, message: "A carta voltou para a mochila com a mensagem apagada." });
  assert.equal((await bag.get("u1"))["fab-mail"], 1);
  assert.equal(mailbox(state).length, 0);
});

test("carta com o bolso de Itens cheio: nem a caixa de correio nem o Pokémon a soltam para a mochila (player_pc.c:635, party_menu.c:3707)", async () => {
  const { container, bag, pokemon, campaigns, add } = await setup();
  const state = (await campaigns.get("u1"))!.state;
  for (const item of data.allItems.filter((entry) => entry.pocket === "items" && !entry.name.endsWith("-mail")).slice(0, 42)) await bag.add("u1", item.name, 1);
  const mail = { item: "dream-mail", words: mailWordsFromLines(["Boa", "noite"]), author: "Misty", species: 120 };
  state.mail = { box: [mail] };
  assert.deepEqual(await mailboxToBag(container, state, "u1", 0), { ok: false, reason: "A mochila está cheia." });
  assert.equal(mailbox(state).length, 1);
  const owned = await add("u1", 25);
  assert.equal((await mailboxToPokemon(container, state, owned, 0)).ok, true);
  assert.deepEqual(await takeMail(container, state, (await pokemon.findById(owned.id))!, "bag"), { ok: false, reason: "A mochila está cheia. O item do Pokémon não pôde ser retirado." });
  assert.equal((await pokemon.findById(owned.id))!.data.heldItem, "dream-mail");
  assert.equal((await bag.get("u1"))["dream-mail"], undefined);
});

test("troca: o Pokémon com carta leva a mensagem para o save de quem recebe", async () => {
  const { container, bag, pokemon, campaigns, add } = await setup();
  const owned = await add("u1", 25);
  await bag.add("u1", "retro-mail", 1);
  const state = (await campaigns.get("u1"))!.state;
  await giveMail(container, state, owned, "retro-mail", mailWordsFromLines(["Cuide", "bem dele"]), "Ash");
  await campaigns.save("u1", state);
  await moveMailWithTrade(container, "u1", "u2", owned.id);
  assert.equal((await campaigns.get("u1"))!.state.mail, undefined);
  const received = (await campaigns.get("u2"))!.state;
  assert.equal(heldMail(received, (await pokemon.findById(owned.id))!)?.author, "Ash");
});

const hasAssets = existsSync(path.join(paths.assets, "mail", "orange-male.png"));

test("tela da carta: o papel de cada tipo, a mensagem nas linhas e o \"De\" com quem escreveu", { skip: !hasAssets }, async () => {
  const blank = await composeMailScreen({ item: "orange-mail", gender: "male" });
  const written = await composeMailScreen({ item: "orange-mail", gender: "male", message: { words: mailWordsFromLines(["MMMMMM MMMMMM"]), author: "Ash" } });
  assert.equal(written.width, 240);
  assert.equal(written.height, 160);
  const differs = (a: RgbaImage, b: RgbaImage, x0: number, y0: number, w: number, h: number) => {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (pixel(a, x, y).join() !== pixel(b, x, y).join()) return true;
    return false;
  };
  assert.ok(differs(blank, written, 32, 35, 100, 14), "a primeira linha da mensagem em 3,4 + (8, 3)");
  assert.ok(differs(blank, written, 128, 120, 60, 14), "o De Ash na janela de baixo");
  const harbor = await composeMailScreen({ item: "harbor-mail", gender: "male" });
  assert.ok(differs(blank, harbor, 0, 0, 240, 160), "cada papel tem o seu desenho");
  const female = await composeMailScreen({ item: "orange-mail", gender: "female" });
  assert.ok(differs(blank, female, 0, 0, 240, 160), "as cores 10 e 11 mudam com o sexo de quem lê");
});

test("caixa de correio: a lista mostra 8 por vez e as janelas ficam por cima do campo", { skip: !existsSync(path.join(paths.assets, "pc", "window.png")) }, async () => {
  assert.equal(mailboxListTop(0, 10), 0);
  assert.equal(mailboxListTop(7, 10), 0);
  assert.equal(mailboxListTop(9, 10), 2);
  const base = createImage(240, 160);
  fillRect(base, 0, 0, 240, 160, [10, 20, 30]);
  const screen = await composeMailboxScreen({ base, authors: ["Ash", "Misty"], cursor: 1 });
  assert.deepEqual(pixel(screen, 230, 150), [255, 255, 255], "miolo da lista (19,1 10x18)");
  assert.deepEqual(pixel(screen, 85, 12), [255, 255, 255], "miolo do título (1,1 10x2)");
  assert.deepEqual(pixel(screen, 120, 80), [10, 20, 30], "o campo aparece entre as janelas");
});
