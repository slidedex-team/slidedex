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
import { buildScreen, openSession, saveSession, type Session } from "../campaign/service.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { heldMail, mailbox, mailWordsFromLines } from "./mail.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  const ids: number[] = [];
  for (const species of [25, 7]) ids.push((await game.addPokemon("u1", createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null)).owned.id);
  session.state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  await saveSession(session);
  const edits: string[] = [];
  const modals: { toJSON(): { custom_id: string; components: { components: { custom_id: string; max_length?: number }[] }[] } }[] = [];
  const base = {
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    isStringSelectMenu: () => false,
    isButton: () => true,
    isModalSubmit: () => false,
    async showModal(modal: (typeof modals)[number]) {
      modals.push(modal);
    },
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  };
  const select = (...values: string[]) => ({ ...base, isStringSelectMenu: () => true, isButton: () => false, values });
  const submit = (lines: string[]) => ({ ...base, isModalSubmit: () => true, fields: { getTextInputValue: (id: string) => lines[Number(id.slice(1))] ?? "" } });
  const load = async () => (await container.campaigns.get("u1"))!.state;
  return { container, session, ids, edits, modals, base, select, submit, load };
}

const misty = { item: "dream-mail", words: mailWordsFromLines(["Boa", "noite"]), author: "Misty", species: 120 };

test("caixa de correio do PC: lista as cartas, MANDAR P/ MOCHILA pergunta antes e DAR prende a carta no Pokémon", async () => {
  const { container, session, ids, edits, base, select, load } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.mail = { box: [misty, { ...misty, item: "fab-mail", author: "Brock" }] };
  await saveSession(session);
  const list = json(await buildScreen(session, { pc: { screen: "mail" } }));
  assert.doesNotMatch(list, /Não há cartas aqui/);
  assert.match(list, /O que fazer com a carta de \*\*Misty\*\*\?/);
  assert.match(list, /"custom_id":"jg:u1:pcmailsel".*"label":"Carta de Misty".*"label":"Carta de Brock"/);
  assert.match(list, /"label":"Ler".*"label":"Mandar para a mochila".*"label":"Dar a um Pokémon".*"label":"Menu do PC"/);
  assert.doesNotMatch(list, /"label":"(Cancelar|Sair)"/);
  await playButton.execute({ ...base } as never, ["u1", "pcmail", "1", "bag"], container);
  assert.match(edits.at(-1)!, /A mensagem vai se perder\. Tudo bem\?/);
  assert.equal(mailbox(await load()).length, 2, "perguntar não apaga nada");
  await playButton.execute({ ...base } as never, ["u1", "pcmailbag", "1"], container);
  assert.match(edits.at(-1)!, /A carta voltou para a mochila com a mensagem apagada/);
  assert.equal((await container.bag.get("u1"))["fab-mail"], 1);
  assert.equal(mailbox(await load()).length, 1);
  await playButton.execute({ ...base } as never, ["u1", "pcmail", "0", "read"], container);
  assert.match(edits.at(-1)!, /escrita por \*\*Misty\*\*/);
  await playButton.execute({ ...base } as never, ["u1", "pcmail", "0", "give"], container);
  assert.match(edits.at(-1)!, /"custom_id":"jg:u1:pcmailgive:0"/);
  await playButton.execute(select(String(ids[0])) as never, ["u1", "pcmailgive", "0"], container);
  assert.match(edits.at(-1)!, /A carta saiu da caixa de correio/);
  const pikachu = (await container.pokemon.findById(ids[0]!))!;
  assert.equal(pikachu.data.heldItem, "dream-mail");
  assert.deepEqual(heldMail(await load(), pikachu), misty);
  assert.match(edits.at(-1)!, /Não há cartas aqui/);
  // MSG_CANT_STORE_MAIL: quem segura carta não vai para a caixa de Pokémon
  await playButton.execute({ ...base } as never, ["u1", "dep", String(ids[0])], container);
  assert.match(edits.at(-1)!, /Tire a carta antes de guardar o Pokémon no PC/);
  assert.equal((await container.pokemon.findById(ids[0]!))!.partySlot !== null, true);
});

test("carta na equipe: dar abre o Easy Chat (5 linhas), ler mostra a carta e tirar manda para o PC", async () => {
  const { container, ids, edits, modals, base, submit, load } = await setup();
  const { mailButton } = await import("../../commands/bag/mail.js");
  await container.bag.add("u1", "orange-mail", 1);
  await mailButton.execute({ ...base } as never, ["u1", "write", String(ids[1]), "orange-mail", "party"], container);
  const modal = modals.at(-1)!.toJSON();
  assert.equal(modal.custom_id, "mail:u1:write:" + ids[1] + ":orange-mail:party");
  assert.equal(modal.components.length, 5);
  assert.deepEqual(modal.components.map((row) => row.components[0]!.max_length), [25, 25, 25, 25, 12]);
  assert.equal((await container.bag.get("u1"))["orange-mail"], 1, "abrir a janela não gasta a carta");
  await mailButton.modal!(submit(["Oi Misty!", "", "", "", ""]) as never, ["u1", "write", String(ids[1]), "orange-mail", "party"], container);
  assert.match(edits.at(-1)!, /agora segura \*\*Orange Mail\*\*/);
  assert.match(edits.at(-1)!, /"custom_id":"mail:u1:read:\d+"/, "a tela de equipe ganha o botão Carta");
  const squirtle = (await container.pokemon.findById(ids[1]!))!;
  assert.equal(squirtle.data.heldItem, "orange-mail");
  assert.deepEqual(heldMail(await load(), squirtle)?.words.slice(0, 2), ["Oi", "Misty!"]);
  assert.equal(heldMail(await load(), squirtle)?.author, "Leaf");
  await mailButton.execute({ ...base } as never, ["u1", "read", String(ids[1])], container);
  assert.match(edits.at(-1)!, /escrita por \*\*Leaf\*\*.*"label":"Tirar a carta"/);
  await mailButton.execute({ ...base } as never, ["u1", "take", String(ids[1])], container);
  assert.match(edits.at(-1)!, /Mandar a carta tirada para o seu PC\?/);
  await mailButton.execute({ ...base } as never, ["u1", "take", String(ids[1]), "lose"], container);
  assert.match(edits.at(-1)!, /a mensagem vai se perder/);
  await mailButton.execute({ ...base } as never, ["u1", "topc", String(ids[1])], container);
  assert.match(edits.at(-1)!, /A carta foi mandada para o seu PC/);
  assert.equal((await container.pokemon.findById(ids[1]!))!.data.heldItem, null);
  assert.equal(mailbox(await load())[0]?.words[1], "Misty!");
});

test("PC de itens: DAR uma carta guardada abre o Easy Chat e ela sai do PC escrita", async () => {
  const { container, session, ids, edits, modals, select, submit, load } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.pcItems = { "wave-mail": 2 };
  await saveSession(session);
  await playButton.execute(select(String(ids[0])) as never, ["u1", "pcgive", "wave-mail"], container);
  assert.equal(modals.at(-1)!.toJSON().custom_id, "jg:u1:mailset:" + ids[0] + ":wave-mail");
  await playButton.modal!(submit(["", "", "", "", ""]) as never, ["u1", "mailset", String(ids[0]), "wave-mail"], container);
  assert.match(edits.at(-1)!, /A carta ficou em branco/);
  assert.equal((await load()).pcItems?.["wave-mail"], 2);
  await playButton.modal!(submit(["Até", "", "", "", "logo"]) as never, ["u1", "mailset", String(ids[0]), "wave-mail"], container);
  assert.equal((await load()).pcItems?.["wave-mail"], 1);
  assert.equal((await container.pokemon.findById(ids[0]!))!.data.heldItem, "wave-mail");
  assert.deepEqual(heldMail(await load(), (await container.pokemon.findById(ids[0]!))!)?.words, ["Até", "", "", "", "", "", "", "", "logo"]);
});
