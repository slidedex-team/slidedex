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
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { paths } from "../../shared/paths.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { hpOf } from "../trainers/presentParty.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { menuRoutes, reachable, walk, arrive } from "./engine.js";
import { daycareIds } from "./state.js";
import { putSighting, resetSightings } from "../sighting/service.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { buildScreen, journeyStatus, highlightNames, openSession, renderDialogue, routeLabels, saveSession, shortLabel, visibleRoutes, type Session } from "./service.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const hasAssets = existsSync(path.join(paths.assets, "overworld"));

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), rooms: new RoomRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  return { container, session };
}

const noEncounters = { next32: () => 0xfffffffe };

test("tela do jogo: começa no quarto com o menu do que dá para fazer e o save volta igual", async () => {
  const { container, session } = await setup();
  assert.equal(session.state.map, "MAP_PALLET_TOWN_PLAYERS_HOUSE_2F");
  const screen = await buildScreen(session);
  const body = json(screen);
  assert.match(body, /Seu quarto/);
  assert.match(body, /Descer a escada/);
  assert.equal(screen.files.length, hasAssets ? 1 : 0);
  await saveSession(session, { channelId: "c", messageId: "m" });
  const again = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.deepEqual(again.state, session.state);
});

test("tela do jogo: a dica de viajar pelo site aparece na Route 1 até chegar a Viridian City", async () => {
  const { session } = await setup();
  const tip = /Cansou de andar/;
  session.state.flags.push("FLAG_SYS_POKEMON_GET");
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { ...session.state.player, x: 12, y: 8 };
  assert.doesNotMatch(json(await buildScreen(session)), tip);
  session.state.map = "MAP_ROUTE1";
  session.state.player = { ...session.state.player, x: 12, y: 30 };
  const screen = json(await buildScreen(session));
  assert.match(screen, tip);
  assert.match(screen, /Viajar pelo site/);
  session.state.flags.push("FLAG_WORLD_MAP_VIRIDIAN_CITY");
  assert.doesNotMatch(json(await buildScreen(session)), tip);
});

test("tela do jogo: o inicial vem do script, com Sim/Não e o pedido de apelido", async () => {
  const { container, session } = await setup();
  const go = async (pattern: RegExp) => {
    const route = reachable(session.host).find((entry) => pattern.test(entry.destination.label))!;
    assert.ok(route, String(pattern));
    await arrive(session.host, walk(session.host, route, noEncounters).arrival);
    session.state.frames = [];
  };
  for (const label of [/Descer a escada/, /Sair para Pallet Town/, /Route 1/, /Poké Ball na mesa 2/]) await go(label);
  const ask = json(await buildScreen(session));
  assert.match(ask, /"label":"Sim"/);
  const { answerScript } = await import("./script.js");
  const { mapEntry } = await import("./engine.js");
  await answerScript(session.host, 1, mapEntry);
  const party = await container.game.party("u1");
  assert.equal(party.length, 1);
  assert.equal(party[0]!.data.species, 7);
  assert.equal(party[0]!.data.level, 5);
  // "quer dar um apelido?" -> sim: o script espera o apelido
  session.state.frames = [];
  await answerScript(session.host, 1, mapEntry);
  assert.equal(session.state.script?.pause?.kind, "nickname");
  assert.match(json(await buildScreen(session)), /Escolher apelido/);
});

test("tela do jogo: no Mart dá para ver preços, escolher a quantidade e vender", async () => {
  const { container, session } = await setup();
  session.state.script = { stack: [], pause: { kind: "mart", items: ["ITEM_POKE_BALL", "ITEM_POTION"] } };
  const list = json(await buildScreen(session));
  assert.match(list, /Poké Ball/);
  assert.match(list, /Vender/);
  // ao abrir, o primeiro item já vem escolhido, com os botões de quantidade
  assert.match(list, /"custom_id":"jg:u1:buyq:poke-ball:1"/);
  const chosen = json(await buildScreen(session, { mart: { mode: "buy", item: "potion" } }));
  assert.match(chosen, /×10/);
  // o item fica escolhido no select (com o preço e a descrição), sem Voltar nem Cancelar
  assert.match(chosen, /"label":"Potion","value":"potion","description":"₽300 · [^"]+","default":true/);
  assert.doesNotMatch(chosen + list, /"label":"(Voltar|Cancelar)"/);
  assert.match(list, /"label":"Sair da loja"/);
  await container.bag.add("u1", "potion", 3);
  const sellList = json(await buildScreen(session, { mart: { mode: "sell" } }));
  assert.match(sellList, /Potion ×3/);
  assert.match(sellList, /"custom_id":"jg:u1:sellq:potion:3"/);
  // vender como no jogo: a mochila (com a caixa de dinheiro) e os bolsos num select
  const sellScreen = await buildScreen(session, { mart: { mode: "sell" } });
  assert.ok(sellScreen.files?.some((file) => /vender\.png/.test(String((file as { name?: string }).name ?? ""))), "a imagem é a mochila da venda");
  assert.doesNotMatch(sellList, /sellpocket/, "um bolso só: sem o select de bolso");
  await container.bag.add("u1", "poke-ball", 2);
  const pockets = json(await buildScreen(session, { mart: { mode: "sell", pocket: "poke-balls" } }));
  assert.match(pockets, /"custom_id":"jg:u1:sellpocket"/);
  assert.match(pockets, /"custom_id":"jg:u1:sellq:poke-ball:2"/);
  assert.doesNotMatch(pockets, /Potion ×3/);
  const selling = json(await buildScreen(session, { mart: { mode: "sell", item: "potion" } }));
  assert.match(selling, /"custom_id":"jg:u1:sellq:potion:3"/);
  assert.match(selling, /"label":"Comprar"/);
  assert.doesNotMatch(selling, /"label":"(Voltar|Cancelar)"/);
});

test("Mart: Outra quantidade… abre a janela para digitar quanto comprar ou vender, com o limite do dinheiro ou da mochila", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.script = { stack: [], pause: { kind: "mart", items: ["ITEM_POKE_BALL", "ITEM_POTION"] } };
  await saveSession(session);
  const money = async () => (await container.trainers.find("u1"))!.money;
  const wallet = await money();
  const max = Math.min(99, Math.floor(wallet / 300));
  const screen = json(await buildScreen(session, { mart: { mode: "buy", item: "potion" } }));
  assert.match(screen, new RegExp('"custom_id":"jg:u1:buyask:potion:' + max + '"'));
  assert.match(screen, /Outra quantidade…/);
  const modals: { toJSON(): { custom_id: string; title: string } }[] = [];
  const edits: string[] = [];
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
    async showModal(modal: { toJSON(): { custom_id: string; title: string } }) {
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
  await playButton.execute({ ...base, isModalSubmit: () => false } as never, ["u1", "buyask", "potion", String(max)], container);
  assert.equal(modals[0]!.toJSON().custom_id, "jg:u1:buyset:potion");
  assert.equal(modals[0]!.toJSON().title, "Comprar Potion");
  const submit = (value: string) => ({ ...base, deferred: false, isModalSubmit: () => true, fields: { getTextInputValue: () => value } });
  await playButton.modal!(submit(String(max + 1)) as never, ["u1", "buyset", "potion"], container);
  assert.match(edits.at(-1)!, new RegExp("Digite um número de 1 a " + max));
  assert.equal(await money(), wallet, "nada comprado");
  await playButton.modal!(submit("7") as never, ["u1", "buyset", "potion"], container);
  assert.match(edits.at(-1)!, /Você comprou 7× \*\*Potion\*\*/);
  assert.equal(await money(), wallet - 7 * 300);
  assert.equal((await container.bag.get("u1")).potion, 7);
  // vender: até o que tem na mochila
  const sell = json(await buildScreen((await openSession(container, "u1", "Leaf", null)) as Session, { mart: { mode: "sell", item: "potion" } }));
  assert.match(sell, /"custom_id":"jg:u1:sellask:potion:7"/);
  await playButton.modal!(submit("3") as never, ["u1", "sellset", "potion"], container);
  assert.match(edits.at(-1)!, /Você vendeu 3× \*\*Potion\*\*/);
  assert.equal((await container.bag.get("u1")).potion, 4);
  await playButton.modal!(submit("abc") as never, ["u1", "sellset", "potion"], container);
  assert.match(edits.at(-1)!, /Digite um número de 1 a 4 \(é o que você tem\)/);
});

test("Mart (FRLG): 10 Poké Balls não dão Premier Ball, e sem espaço na mochila a compra não sai (pokefirered shop.c:978-1001)", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.script = { stack: [], pause: { kind: "mart", items: ["ITEM_POKE_BALL", "ITEM_POTION"] } };
  await saveSession(session);
  await container.trainers.earn("u1", 20000);
  const money = async () => (await container.trainers.find("u1"))!.money;
  const edits: string[] = [];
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
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  };
  const press = (...args: string[]) => playButton.execute({ ...base } as never, ["u1", ...args], container);
  assert.doesNotMatch(json(await buildScreen(session, { mart: { mode: "buy", item: "poke-ball" } })), /Premier Ball/);
  await press("buyq", "poke-ball", "10");
  assert.match(edits.at(-1)!, /Você comprou 10× \*\*Poké Ball\*\*/);
  assert.doesNotMatch(edits.at(-1)!, /Premier Ball/);
  const bag = await container.bag.get("u1");
  assert.equal(bag["poke-ball"], 10);
  assert.equal(bag["premier-ball"], undefined);
  // AddBagItem falha se passar de 999 e o dinheiro não sai (BuyMenuTryMakePurchase, gText_NoMoreRoomForThis)
  await container.bag.add("u1", "potion", 995);
  const before = await money();
  await press("buyq", "potion", "5");
  assert.match(edits.at(-1)!, /Você não tem mais espaço para este item\./);
  assert.equal(await money(), before);
  assert.equal((await container.bag.get("u1")).potion, 995);
  await press("buyq", "potion", "1");
  assert.equal((await container.bag.get("u1")).potion, 996);
  assert.equal(await money(), before - 300);
});

test("terraço da Celadon Dept. Store: a máquina de bebidas não vende sem espaço na mochila e a menina troca cada bebida por um TM", async () => {
  const { container, session } = await setup();
  const { answerScript, startScript } = await import("./script.js");
  const { mapEntry } = await import("./engine.js");
  const host = session.host;
  host.state.map = "MAP_CELADON_CITY_DEPARTMENT_STORE_ROOF";
  await container.trainers.earn("u1", 5000);
  const money = async () => (await container.trainers.find("u1"))!.money;
  const bag = async () => container.bag.get("u1");
  const frames = () => host.state.frames.splice(0).map((frame) => frame.text).join("\n");
  // a máquina: Soda Pop por ₽300 (MULTICHOICE_CELADON_VENDING_MACHINE)
  const start = await money();
  await startScript(host, "CeladonCity_DepartmentStore_Roof_EventScript_VendingMachine", mapEntry);
  await answerScript(host, 1, mapEntry);
  assert.equal((await bag())["soda-pop"], 1);
  assert.equal(await money(), start - 300);
  // CheckBagHasSpace (item.c:184): com 999 Fresh Water a lata não sai e o dinheiro fica
  await container.bag.add("u1", "fresh-water", 999);
  frames();
  await answerScript(host, 0, mapEntry);
  assert.match(frames(), /(Não tem mais espaço para coisas|There's no more room for stuff)!/);
  assert.equal((await bag())["fresh-water"], 999);
  assert.equal(await money(), start - 300);
  assert.equal(host.state.script, undefined);
  // a menina com sede: Soda Pop -> TM20 e FLAG_GOT_TM20_FROM_THIRSTY_GIRL; a segunda vez ela não quer mais
  await startScript(host, "CeladonCity_DepartmentStore_Roof_EventScript_ThirstyGirl", mapEntry);
  await answerScript(host, 1, mapEntry);
  await answerScript(host, 1, mapEntry);
  assert.equal((await bag())["tm20"], 1);
  assert.equal((await bag())["soda-pop"], undefined);
  assert.ok(host.state.flags.includes("FLAG_GOT_TM20_FROM_THIRSTY_GIRL"));
  assert.equal(host.state.script, undefined);
  await startScript(host, "CeladonCity_DepartmentStore_Roof_EventScript_ThirstyGirl", mapEntry);
  await answerScript(host, 1, mapEntry);
  await answerScript(host, 0, mapEntry);
  assert.equal((await bag())["tm16"], 1);
  assert.equal((await bag())["fresh-water"], 998);
  assert.ok(host.state.flags.includes("FLAG_GOT_TM16_FROM_THIRSTY_GIRL"));
  // additem como AddBagItem (item.c:218): passar de 999 não põe nada
  assert.equal(await host.addItem("ITEM_FRESH_WATER", 2), false);
  assert.equal((await bag())["fresh-water"], 998);
  assert.equal(await host.addItem("ITEM_FRESH_WATER", 1), true);
  assert.equal((await bag())["fresh-water"], 999);
});

test("mochila com o bolso de Itens cheio (42 tipos): Mart, PC, script e venda seguem o FRLG", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const host = session.host;
  const fillers = data.allItems.filter((item) => item.pocket === "items" && !["potion", "antidote", "escape-rope"].includes(item.name)).slice(0, 42);
  for (const item of fillers) await container.bag.add("u1", item.name, 1);
  await container.trainers.earn("u1", 20000);
  const money = async () => (await container.trainers.find("u1"))!.money;
  const edits: string[] = [];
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
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  };
  const press = (...args: string[]) => playButton.execute({ ...base } as never, ["u1", ...args], container);
  // Mart: um tipo novo não cabe (AddBagItem falha) e o dinheiro fica; Poké Ball é outro bolso
  session.state.script = { stack: [], pause: { kind: "mart", items: ["ITEM_POKE_BALL", "ITEM_POTION"] } };
  await saveSession(session);
  const before = await money();
  await press("buyq", "potion", "1");
  assert.match(edits.at(-1)!, /Você não tem mais espaço para este item\./);
  assert.equal(await money(), before);
  assert.equal((await container.bag.get("u1")).potion, undefined);
  await press("buyq", "poke-ball", "1");
  assert.equal((await container.bag.get("u1"))["poke-ball"], 1);
  // venda: até 99 de uma vez (item_menu.c:1815)
  await container.bag.add("u1", fillers[0]!.name, 149);
  const sell = json(await buildScreen((await openSession(container, "u1", "Leaf", null)) as Session, { mart: { mode: "sell", item: fillers[0]!.name } }));
  assert.match(sell, /×99 \(máximo\)/);
  assert.match(sell, new RegExp('"custom_id":"jg:u1:sellask:' + fillers[0]!.name + ':99"'));
  await press("sellq", fillers[0]!.name, "150");
  assert.equal((await container.bag.get("u1"))[fillers[0]!.name], 150, "150 de uma vez não vende");
  // script: checkitemspace e additem (CheckBagHasSpace / AddBagItem)
  assert.equal(await host.itemSpace!("ITEM_POTION", 1), false);
  assert.equal(await host.addItem("ITEM_POTION", 1), false);
  assert.equal(await host.itemSpace!("ITEM_" + fillers[1]!.name.toUpperCase().replace(/-/g, "_"), 1), true);
  // PC: retirar um tipo novo não cabe (gText_NoMoreRoomInBag) e o item fica no PC
  session.state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  session.state.pcItems = { potion: 2 };
  await saveSession(session);
  const reopened = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.deepEqual(reopened.state.pcItems, { potion: 2 });
  await press("pcq", "withdraw", "potion", "1");
  assert.match(edits.at(-1)!, /Não há mais espaço na mochila\./);
  assert.deepEqual(((await openSession(container, "u1", "Leaf", null)) as Session).state.pcItems, { potion: 2 });
  assert.equal((await container.bag.get("u1")).potion, undefined);
  // guardar: só o bolso de Itens vai para o PC (OPEN_BAG_ITEMS sem trocar de bolso)
  await press("pcq", "deposit", "poke-ball", "1");
  assert.match(edits.at(-1)!, /Só os itens do bolso de Itens podem ser guardados no PC\./);
  assert.equal((await container.bag.get("u1"))["poke-ball"], 1);
});

test("tela do jogo: o PC mostra a caixa, escolhe um Pokémon e leva para a equipe", async () => {
  const { container, session } = await setup();
  const give = (species: number) => container.game.addPokemon("u1", createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1 }), null);
  for (const species of [4, 16, 19, 10, 13, 21, 25]) await give(species);
  const party = await container.game.party("u1");
  assert.equal(party.length, 6);
  const boxed = (await container.pokemon.page("u1", 0, 50)).items.filter((owned) => owned.partySlot === null);
  assert.equal(boxed.length, 1);
  session.state.script = { stack: [], pause: { kind: "pc" } };
  const menu = json(await buildScreen(session));
  assert.match(menu, /Acessar qual PC\?/);
  assert.match(menu, /PC de alguém/);
  assert.match(menu, /PC de Leaf/);
  assert.doesNotMatch(menu, /PC do Prof\. Oak/);
  assert.match(json(await buildScreen(session, { pc: { screen: "bill" } })), /Retirar Pokémon.*Guardar Pokémon.*Mover Pokémon.*Até mais!/);
  const box = json(await buildScreen(session, { pc: { box: 0 } }));
  assert.match(box, /CAIXA 1/);
  assert.match(box, /Pikachu Nv\. 5/);
  // a equipe e as caixas num select (sem ◀ ▶ nem Fechar), e o Menu do PC embaixo
  assert.match(box, /"custom_id":"jg:u1:pcwhere".*"label":"Equipe \(6\/6\)"/);
  assert.match(box, /Menu do PC/);
  assert.doesNotMatch(box, /"label":"(◀|▶|Fechar|Voltar)"/);
  assert.match(box, /Levar para a equipe/, "o primeiro da caixa já vem escolhido, com o botão");
  const picked = json(await buildScreen(session, { pc: { pick: boxed[0]!.id } }));
  assert.match(picked, /Levar para a equipe/);
  assert.match(picked, /Sua equipe já tem 6 Pokémon/);
  const team = json(await buildScreen(session, { pc: { party: true } }));
  assert.match(team, /Escolher um Pokémon da equipe/);
  assert.match(json(await buildScreen(session, { pc: { pick: party[1]!.id } })), /Guardar no PC/);
});

test("PC: dá para dar nome à caixa e trocar o papel de parede, como no menu da caixa do FireRed", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  for (const species of [4, 16, 19, 10, 13, 21, 25]) await container.game.addPokemon("u1", createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1 }), null);
  session.state.script = { stack: [], pause: { kind: "pc" } };
  await saveSession(session);
  const box = json(await buildScreen(session, { pc: { box: 0 } }));
  assert.match(box, /"custom_id":"jg:u1:pcname:0"/);
  assert.match(box, /"custom_id":"jg:u1:pcwp:0"/);
  assert.doesNotMatch(json(await buildScreen(session, { pc: { party: true } })), /pcname/, "na equipe não tem caixa para nomear");
  const modals: { toJSON(): { custom_id: string; title: string; components: { components: { value?: string; max_length?: number }[] }[] } }[] = [];
  const edits: string[] = [];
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
  await playButton.execute({ ...base } as never, ["u1", "pcname", "0"], container);
  const modal = modals[0]!.toJSON();
  assert.equal(modal.custom_id, "jg:u1:pcnameset:0");
  assert.equal(modal.components[0]!.components[0]!.value, "CAIXA 1");
  assert.equal(modal.components[0]!.components[0]!.max_length, 8);
  const submit = (value: string) => ({ ...base, isModalSubmit: () => true, fields: { getTextInputValue: () => value } });
  await playButton.modal!(submit("Fogo*_ e Água!!") as never, ["u1", "pcnameset", "0"], container);
  assert.match(edits.at(-1)!, /A caixa agora se chama \*\*Fogo e Á\*\*/);
  let saved = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.deepEqual(saved.state.pcBoxes, { 0: { name: "Fogo e Á" } });
  assert.match(edits.at(-1)!, /"label":"Fogo e Á \(1\)"/, "o nome aparece no select das caixas");
  assert.match(edits.at(-1)!, /está na caixa \*\*Fogo e Á\*\*/);
  // o papel de parede: o select só mostra, o Usar troca
  await playButton.execute({ ...base } as never, ["u1", "pcwp", "0"], container);
  assert.match(edits.at(-1)!, /"custom_id":"jg:u1:pcwpsel:0".*"label":"Floresta \(atual\)","value":"0","default":true/);
  await playButton.execute({ ...base, isStringSelectMenu: () => true, values: ["11"] } as never, ["u1", "pcwpsel", "0"], container);
  assert.match(edits.at(-1)!, /"label":"Céu","value":"11","default":true/);
  assert.match(edits.at(-1)!, /"custom_id":"jg:u1:pcwpset:0:11"/);
  assert.equal(((await openSession(container, "u1", "Leaf", null)) as Session).state.pcBoxes?.[0]?.wallpaper, undefined, "escolher no select não troca");
  await playButton.execute({ ...base } as never, ["u1", "pcwpset", "0", "11"], container);
  saved = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.deepEqual(saved.state.pcBoxes, { 0: { name: "Fogo e Á", wallpaper: 11 } });
  // nome vazio volta para CAIXA 1
  await playButton.modal!(submit("  ") as never, ["u1", "pcnameset", "0"], container);
  saved = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.deepEqual(saved.state.pcBoxes, { 0: { wallpaper: 11 } });
  assert.match(edits.at(-1)!, /A caixa agora se chama \*\*CAIXA 1\*\*/);
});

test("PC: MOVE POKéMON leva para outra caixa e vaga (ou troca os dois de lugar) e da caixa para a equipe", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const added = [];
  for (const species of [4, 16, 19, 10, 13, 21, 25, 27, 29]) added.push((await container.game.addPokemon("u1", createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1 }), null)).owned);
  const [pikachu, sandshrew, nidoran] = added.slice(6);
  session.state.script = { stack: [], pause: { kind: "pc" } };
  await saveSession(session);
  const box = json(await buildScreen(session, { pc: { box: 0 } }));
  assert.match(box, /"custom_id":"jg:u1:pcmv:\d+"/, "o botão Mover do escolhido");
  const moving = json(await buildScreen(session, { pc: { pick: pikachu!.id, move: "auto" } }));
  assert.match(moving, /Mover .*Pikachu/);
  assert.match(moving, /"custom_id":"jg:u1:pcmvto:\d+".*"value":"0","default":true/);
  assert.match(moving, /Vagas 1 a 15.*"label":"Vaga 2 · Sandshrew Nv\. 5 \(trocar\)","value":"0:1".*"label":"Vaga 4 · vazia","value":"0:3"/);
  assert.doesNotMatch(moving, /"value":"0:0"/, "a vaga dele mesmo não aparece");
  const edits: string[] = [];
  const base = {
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    isStringSelectMenu: () => true,
    isButton: () => false,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  };
  const slotsOf = async () => ((await openSession(container, "u1", "Leaf", null)) as Session).state.pcSlots;
  // a vaga 20 da CAIXA 3 (vazia) e depois a troca com o Nidoran da vaga 3
  await playButton.execute({ ...base, values: ["2:19"] } as never, ["u1", "pcmvslot", String(pikachu!.id), "a"], container);
  assert.match(edits.at(-1)!, /Pikachu\*\* foi para CAIXA 3, vaga 20|Pikachu foi para CAIXA 3, vaga 20/);
  let slots = await slotsOf();
  assert.deepEqual([slots![0], slots![1], slots![2], slots![79]], [0, sandshrew!.id, nidoran!.id, pikachu!.id], "o buraco fica na vaga 1");
  await playButton.execute({ ...base, values: ["0:2"] } as never, ["u1", "pcmvslot", String(pikachu!.id), "a"], container);
  assert.match(edits.at(-1)!, /trocaram de lugar/);
  slots = await slotsOf();
  assert.deepEqual([slots![2], slots![79]], [pikachu!.id, nidoran!.id]);
  // da caixa para a equipe cheia: troca com o 2º da equipe, que vai para a vaga do Pikachu
  await playButton.execute({ ...base, values: ["p1"] } as never, ["u1", "pcmvslot", String(pikachu!.id)], container);
  const party = await container.game.party("u1");
  assert.equal(party[1]!.id, pikachu!.id);
  assert.equal((await slotsOf())![2], added[1]!.id);
});

test("tela do jogo: o presente espera no PC e sai uma vez só, com o dinheiro e os itens", async () => {
  const { container, session } = await setup();
  const rooms = container.rooms!;
  const { playButton } = await import("../../commands/game/play.js");
  const { sendGift } = await import("../gifts/gifts.js");
  const { giveWaitlistGift } = await import("../waitlist/waitlist.js");
  session.state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  await saveSession(session);
  assert.doesNotMatch(json(await buildScreen(session)), /presente/i, "sem presente, o PC fica como sempre foi");
  await giveWaitlistGift(rooms, "u1");
  await sendGift(rooms, "u1", { title: "Sorteio de Natal", items: [{ name: "potion", quantity: 990 }] });
  assert.match(json(await buildScreen(session)), /Presente da waitlist.*3\.200.*5× Poké Ball.*1× Rare Candy.*Mais 1 presente espera.*Retirar presente/s);
  const edits: string[] = [];
  const click = (id: number) => {
    const interaction = {
      user: { id: "u1", username: "Leaf" }, guildId: null, guild: null, channelId: "c", message: { id: "m1" }, deferred: false, replied: false,
      isStringSelectMenu: () => false, isButton: () => true, isModalSubmit: () => false,
      async deferUpdate() { this.deferred = true; },
      async editReply(payload: { components: unknown[] }) { edits.push(json(payload)); return { id: "m1" }; },
    };
    return playButton.execute(interaction as never, ["u1", "pcgift", String(id)], container);
  };
  const before = (await container.trainers.find("u1"))!.money;
  const bag = await container.bag.get("u1");
  await click(1);
  assert.match(edits.at(-1)!, /Você retirou o presente: .*3\.200/);
  assert.match(edits.at(-1)!, /Sorteio de Natal/, "o próximo presente aparece");
  await click(1);
  assert.match(edits.at(-1)!, /já foi retirado/);
  // sem espaço (até 999 de cada), nada sai do PC; com espaço, sai
  await container.bag.add("u1", "potion", 10);
  await click(2);
  assert.match(edits.at(-1)!, /Não há espaço na mochila.*Sorteio de Natal/s);
  assert.equal((await container.bag.get("u1")).potion, 10);
  await container.bag.take("u1", "potion", 10);
  await click(2);
  assert.doesNotMatch(edits.at(-1)!, /Retirar presente/);
  assert.equal((await container.bag.get("u1")).potion, 990);
  const after = await container.bag.get("u1");
  assert.equal((await container.trainers.find("u1"))!.money, before + 3200);
  assert.equal(after["poke-ball"], (bag["poke-ball"] ?? 0) + 5);
  assert.equal(after["rare-candy"], (bag["rare-candy"] ?? 0) + 1);
});

test("tela do jogo: o PC do quarto abre direto o PC do jogador, com a Potion guardada", async () => {
  const { container, session } = await setup();
  assert.deepEqual(session.state.pcItems, { potion: 1 });
  session.state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  const player = json(await buildScreen(session));
  assert.match(player, /Acessou o PC de Leaf/);
  assert.match(player, /Itens guardados.*Caixa de correio.*Desligar/);
  assert.match(json(await buildScreen(session, { pc: { screen: "mail" } })), /Não há cartas aqui/);
  // Itens guardados já abre a lista para retirar (com Guardar item e o menu do PC embaixo), sem Cancelar nem Voltar
  const items = json(await buildScreen(session, { pc: { screen: "items" } }));
  assert.match(items, /Potion ×1/);
  assert.match(items, /Guardar item.*Menu do PC/);
  assert.match(items, /"label":"Todos \(1\)"/, "o primeiro item já vem escolhido, com Retirar");
  assert.doesNotMatch(items, /"label":"(Cancelar|Voltar)"/);
  assert.match(json(await buildScreen(session, { pc: { screen: "withdraw" } })), /Potion ×1/);
  // escolhido o item, a quantidade e o Dar nos botões, com o item marcado no select
  const picked = json(await buildScreen(session, { pc: { screen: "withdraw", item: "potion" } }));
  assert.match(picked, /"value":"potion","description":"[^"]*","default":true/);
  assert.match(picked, /Todos \(1\).*Dar a um Pokémon/);
  assert.doesNotMatch(picked, /"label":"(Cancelar|Voltar)"/);
  assert.match(json(await buildScreen(session, { pc: { screen: "withdraw", item: "potion", step: "give" } })), /Dar a qual Pokémon\?/);
  assert.match(json(await buildScreen(session, { pc: { screen: "deposit" } })), /Não há nada neste bolso para guardar/);
  await container.bag.add("u1", "antidote", 3);
  await container.bag.add("u1", "poke-ball", 2);
  const deposit = json(await buildScreen(session, { pc: { screen: "deposit" } }));
  assert.match(deposit, /Antidote ×3/);
  // GoToBagMenu(ITEMMENULOCATION_ITEMPC, OPEN_BAG_ITEMS) sem trocar de bolso (item_menu.c:327): só o bolso de Itens
  assert.doesNotMatch(deposit, /pcpocket/);
  assert.doesNotMatch(json(await buildScreen(session, { pc: { screen: "deposit", pocket: "poke-balls" } })), /Poké Ball ×2/);
  assert.match(json(await buildScreen(session, { pc: { screen: "deposit", item: "antidote" } })), /×1.*Todos \(3\)/);
});

test("telas do PC: o campo com o menu, o PC de itens e a mochila de guardar viram imagem", { skip: !hasAssets }, async () => {
  const { container, session } = await setup();
  await container.bag.add("u1", "antidote", 3);
  session.state.script = { stack: [], pause: { kind: "pc" } };
  for (const pc of [{}, { screen: "bill" }, { screen: "player" }, { screen: "mail" }, { screen: "items" }, { screen: "withdraw" }, { screen: "withdraw", item: "potion" }, { screen: "deposit" }, { screen: "deposit", item: "antidote" }] as const) {
    const screen = await buildScreen(session, { pc });
    assert.ok((screen.files ?? []).some((file) => (file as { name?: string }).name === "pc.png"), JSON.stringify(pc));
  }
});

test("etiquetas do mapa: nomes curtos do menu, uma por coisa e as iguais lado a lado juntas", () => {
  assert.equal(shortLabel("Falar com Mamãe"), "Mamãe");
  assert.equal(shortLabel("Entrar: Centro Pokémon de Viridian"), "Centro Pokémon");
  assert.equal(shortLabel("Ir para Route 1 (norte)"), "Route 1");
  assert.equal(shortLabel("Falar com Cientista (da esquerda)"), "Cientista");
  assert.equal(shortLabel("Descer a escada"), "Escada");
  assert.equal(shortLabel("Placa da Route 1"), "Placa");
  // os repetidos levam o mesmo número do menu (como as Lixeiras de Vermilion)
  assert.equal(shortLabel("Falar com Arvorezinha 2", 2), "Arvorezinha 2");
  assert.equal(shortLabel("Ir para Route 2 (1)", 1), "Route 2 (1)");
  assert.equal(shortLabel("Subir a escada 3", 3), "Escada 3");
  const destination = (key: string, label: string, targets: { x: number; y: number }[], index?: number) => ({ destination: { key, label, emoji: "", goals: [], targets, ...(index ? { index } : {}) } }) as never;
  const labels = routeLabels([
    destination("o:BALL1", "Ver: Poké Ball na mesa 1", [{ x: 8, y: 4 }], 1),
    destination("o:BALL2", "Ver: Poké Ball na mesa 2", [{ x: 9, y: 4 }], 2),
    destination("o:BALL3", "Ver: Poké Ball na mesa 3", [{ x: 10, y: 4 }], 3),
    destination("o:TREE1", "Arvorezinha 1", [{ x: 2, y: 8 }], 1),
    destination("o:TREE2", "Arvorezinha 2", [{ x: 2, y: 11 }], 2),
    destination("o:MOM", "Falar com Mamãe", [{ x: 3, y: 5 }]),
    destination("c:MAP_ROUTE_1", "Ir para Route 1 (norte)", [{ x: 10, y: 0 }, { x: 11, y: 0 }, { x: 12, y: 0 }]),
    destination("e:up", "Andar para o norte", []),
  ]);
  assert.deepEqual(labels, [
    { text: "Poké Ball na mesa 1 a 3", x: 9, y: 4 },
    { text: "Arvorezinha 1", x: 2, y: 8, tall: true },
    { text: "Arvorezinha 2", x: 2, y: 11, tall: true },
    { text: "Mamãe", x: 3, y: 5, tall: true },
    { text: "Route 1", x: 11, y: 0 },
  ]);
});

test("diálogo: nomes de Pokémon e itens em negrito com o emoji ao lado", async () => {
  const { container } = await setup();
  const emojis = { pokemon: (dex: number) => (dex === 4 ? "<:p4:1>" : ""), item: (name: string) => (name === "potion" ? "<:potion:2>" : "") };
  const withEmojis = { ...container, emojis } as unknown as Container;
  assert.equal(highlightNames(withEmojis, "Você recebeu Potion e Super Potion!"), "Você recebeu <:potion:2> **Potion** e **Super Potion**!");
  assert.equal(highlightNames(withEmojis, "Então você quer o Charmander? Mewtwo não, Mew sim."), "Então você quer o <:p4:1> **Charmander**? **Mewtwo** não, **Mew** sim.");
  assert.equal(highlightNames(withEmojis, "Ele potionou o charmander."), "Ele potionou o charmander.");
  // os dados escrevem "Oak’s Parcel" com o apóstrofo curvo e o texto do jogo com o reto: os dois ganham o emoji
  const parcel = { ...container, emojis: { pokemon: () => "", item: (name: string) => (name === "oaks-parcel" ? "<:oaks_parcel:3>" : "") } } as unknown as Container;
  assert.equal(highlightNames(parcel, "Ash recebeu o Oak's Parcel do atendente do Poké Mart."), "Ash recebeu o <:oaks_parcel:3> **Oak's Parcel** do atendente do Poké Mart.");
  assert.equal(highlightNames(parcel, "Ash entregou o Oak’s Parcel."), "Ash entregou o <:oaks_parcel:3> **Oak’s Parcel**.");
  // as insígnias também (com o emoji do estojo)
  const badges = { ...container, emojis: { pokemon: () => "", item: () => "", ui: (name: string, fallback = "") => (name === "badge_3" ? "<:badge_3:4>" : fallback) } } as unknown as Container;
  assert.equal(highlightNames(badges, "Pois bem, pegue a Thunder Badge!"), "Pois bem, pegue a <:badge_3:4> **Thunder Badge**!");
});

test("diálogo: cada fala com o nome de quem fala, placas e avisos de item com estilo próprio", () => {
  const container = { emojis: { item: (name: string) => "<:" + name + ":1>", pokemon: (dex: number) => "<:p" + dex + ":1>" } } as unknown as Container;
  const scene = { map: "MAP_PALLET_TOWN", player: { x: 0, y: 0, facing: "down" as const }, objects: [] };
  const text = renderDialogue(
    container,
    [
      { ...scene, text: "Oak: Ei! Espere!\nÉ perigoso!", speaker: undefined },
      { ...scene, text: "Blue: Vovô!" },
      { ...scene, text: "Você recebeu Potion!", speaker: { name: "Atendente", emoji: "🧑‍💼" } },
      { ...scene, text: "Route 1", speaker: { name: "Placa da Route 1", emoji: "🪧", sign: true } },
      { ...scene, text: "Kyaaah!", speaker: { name: "Spearow", emoji: "pokemon:21" } },
    ],
    { player: "Ash", rival: "Blue" },
  );
  assert.equal(
    text,
    [
      "👴 **Prof. Oak**\n> Ei! Espere!\n> É perigoso!",
      "🧑 **Blue**\n> Vovô!",
      "✨ *Você recebeu Potion!*",
      "🪧 **Placa da Route 1**\n> *Route 1*",
      "<:p21:1> **Spearow**\n> Kyaaah!",
    ].join("\n\n"),
  );
});

test("tela do jogo: tutor de golpes mostra a equipe do jogo (APTO!/NÃO APTO!), lista quem pode aprender e pede o golpe a esquecer", async () => {
  const { container, session } = await setup();
  const { createPokemon } = await import("../../domain/pokemon/create.js");
  const { teachTutorMove, tutorCheck } = await import("./tutor.js");
  const mon = (species: number, level: number) => createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, ball: "poke-ball", metLocation: "Teste", heldItem: null });
  const { owned: charmander } = await container.game.addPokemon("u1", mon(4, 20), null);
  const { owned: pidgey } = await container.game.addPokemon("u1", mon(16, 5), null);
  session.state.script = { stack: [], pause: { kind: "tutor", move: "mega-punch" } };
  const list = json(await buildScreen(session));
  assert.match(list, /Ensinar \*\*Mega Punch\*\* a qual Pokémon/);
  assert.match(list, /Pode aprender \(vai esquecer um golpe\)/);
  assert.match(list, /Não pode aprender/);
  // a tela de equipe: o Pokémon no select (só marca), Ensinar (só para quem pode) e Não ensinar; sem ▲▼ nem Cancelar
  if (hasAssets) assert.match(list, /"description":"Equipe"/);
  assert.match(list, /"custom_id":"jg:u1:pcur"/);
  assert.match(list, new RegExp('"custom_id":"[^"]*:tutsel:' + charmander.id + '"'));
  assert.match(list, /"label":"Não ensinar"[^}]*"custom_id":"[^"]*:tutno"|"custom_id":"[^"]*:tutno"[^}]*"label":"Não ensinar"/);
  assert.doesNotMatch(list, /"label":"(▲|▼|Cancelar)"/);
  assert.equal(tutorCheck(container, pidgey, "mega-punch"), "cannot");
  assert.equal(charmander.data.moves.length, 4);
  session.state.script = { stack: [], pause: { kind: "tutor", move: "mega-punch", pokemonId: charmander.id } };
  const forget = json(await buildScreen(session));
  assert.match(forget, /já conhece quatro golpes/);
  assert.match(forget, /:tutf:-1"/);
  if (hasAssets) assert.match(forget, /"description":"Golpes"/);
  const taught = await teachTutorMove(container, charmander, "mega-punch", 0);
  assert.deepEqual(taught, { ok: true, forgotten: charmander.data.moves[0]!.move });
  const after = await container.pokemon.findById(charmander.id);
  assert.equal(after!.data.moves[0]!.move, "mega-punch");
});

test("rodapé do mapa: sem o dinheiro e as instruções; o Pokémon envenenado mostra o HP e quando o veneno tira o próximo", async () => {
  const { container, session } = await setup();
  assert.doesNotMatch(json(await buildScreen(session)), /Use as setas|₽/);
  const { owned } = await container.game.addPokemon("u1", createPokemon(data, { species: 4, level: 20, versionGroup: "firered-leafgreen", otId: 1 }), null);
  await container.pokemon.update(owned.id, { status: "poison" });
  session.state.stepCounters = { poison: 3, happiness: 0 };
  session.state.poisonLog = [{ id: owned.id, lost: 2 }];
  const footer = json(await buildScreen(session));
  assert.match(footer, /está envenenado · \d+\/\d+ HP · perdeu 2 HP no caminho · perde 1 HP a cada 5 passos \(o próximo em 2 passos\)/);
});

test("outros jogadores: o repositório acha quem está no mesmo mapa e a tela desenha sem erro", async () => {
  const { container, session } = await setup();
  await container.game.register("u2", { trainerId: 3, secretId: 4 }, { gender: "male", clockOffset: 0 });
  const other = (await openSession(container, "u2", "Red", null)) as Session;
  other.state.map = "MAP_PALLET_TOWN";
  other.state.player = { x: 10, y: 10, facing: "down", elevation: 3 };
  await saveSession(other);
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { x: 12, y: 10, facing: "left", elevation: 3 };
  await saveSession(session);
  assert.deepEqual((await container.campaigns.onMap("MAP_PALLET_TOWN")).map((row) => row.userId).sort(), ["u1", "u2"]);
  assert.deepEqual(await container.campaigns.onMap("MAP_ROUTE1"), []);
  const screen = await buildScreen(session);
  assert.equal(screen.files.length, hasAssets ? 1 : 0);
});

test("Day-Care: o Pokémon sai da equipe, não volta pelo PC e retorna com a experiência dos passos", async () => {
  const { container, session } = await setup();
  container.game.daycare = async () => daycareIds(session.state);
  const make = (species: number, level: number) => createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null });
  await container.game.addPokemon("u1", make(4, 20), null);
  const { owned: pidgey } = await container.game.addPokemon("u1", make(16, 10), null);
  await container.pokemon.update(pidgey.id, { hp: 2, status: "poison", moves: [{ move: "tackle", pp: 3, ppUps: 0 }] });
  await session.host.daycare!.deposit(pidgey.id);
  session.state.daycare = { pokemonId: pidgey.id, steps: 0 };
  assert.deepEqual((await container.game.party("u1")).map((owned) => owned.data.species), [4]);
  const boxed = (await container.pokemon.findById(pidgey.id))!;
  // StorePokemonInDaycare (daycare.c:442): BoxMonRestorePP ao deixar
  assert.deepEqual(boxed.data.moves, [{ move: "tackle", pp: 35, ppUps: 0 }]);
  assert.equal(await container.game.withdraw("u1", boxed), "daycare");
  assert.equal(await container.game.makeLead("u1", boxed), "daycare");
  const growth = await session.host.daycare!.growth(pidgey.id, 2000);
  assert.ok(growth && growth.levels > 0 && growth.name === "Pidgey");
  assert.equal(await session.host.daycare!.withdraw(pidgey.id, 2000), 16);
  const party = await container.game.party("u1");
  assert.deepEqual(party.map((owned) => owned.data.species), [4, 16]);
  assert.equal(party[1]!.data.level, 10 + growth!.levels);
  assert.ok(party[1]!.data.moves.length <= 4);
  // TakeSelectedPokemonFromDaycare: BoxMonToMon dá HP cheio e tira o status; os PP voltaram ao deixar (BoxMonRestorePP)
  assert.equal(party[1]!.data.hp, null);
  assert.equal(party[1]!.data.status, null);
  assert.deepEqual(party[1]!.data.moves[0], { move: "tackle", pp: 35, ppUps: 0 });
});


test("tela do jogo: a slot machine mostra a máquina, a aposta e os botões; girando só sobra o Parar", async () => {
  const { session } = await setup();
  const { newSlotMachine, placeBet, startSpin } = await import("./slots.js");
  const machine = newSlotMachine(0);
  session.state.vars.SLIDEDEX_COINS = 10;
  session.state.script = { stack: [{ label: "CeladonCity_GameCorner_EventScript_SlotMachine", pc: 99 }], pause: { kind: "slots", machine } } as never;
  let body = json(await buildScreen(session));
  assert.match(body, /10\*\* fichas · Aposta: \*\*0/);
  assert.match(body, /Apostar 1/);
  assert.match(body, /"Girar".*?"disabled":true|"disabled":true.*?"Girar"/);
  placeBet(machine, 10, "max");
  startSpin(machine, noEncounters);
  const spinning = await buildScreen(session);
  body = json(spinning);
  assert.match(body, /Parar/);
  assert.doesNotMatch(body, /Apostar 1/);
  if (hasAssets && existsSync(path.join(paths.assets, "slot-machine"))) assert.equal(spinning.files[0]?.name, "slots.gif");
});



test("Day-Care de Four Island: dois Pokémon, o ovo pendente, o senhor entrega o ovo e ele choca andando", async () => {
  const { container, session } = await setup();
  const { answerScript, startScript } = await import("./script.js");
  const { eggStep, mapEntry, resumeScript } = await import("./engine.js");
  const { fieldParty } = await import("./service.js");
  container.game.daycare = async () => daycareIds(session.state);
  const make = (species: number, level: number, gender: "male" | "female") =>
    createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: container.game.otId(session.trainer), shiny: false, heldItem: null, gender });
  await container.game.addPokemon("u1", make(4, 20, "male"), null);
  await container.game.addPokemon("u1", make(4, 20, "female"), null);
  await container.game.addPokemon("u1", make(16, 10, "male"), null);
  const host = session.host;
  const pauseOf = () => host.state.script?.pause;
  host.state.map = "MAP_FOUR_ISLAND_POKEMON_DAY_CARE";
  await startScript(host, "FourIsland_PokemonDayCare_EventScript_DaycareWoman", mapEntry);
  assert.equal(pauseOf()?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(), { kind: "party", purpose: "daycare" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.equal(pauseOf()?.kind, "yesno", "pode criar mais um?");
  await answerScript(host, 1, mapEntry);
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.equal(host.state.eggDaycare?.mons.length, 2);
  assert.equal(host.state.eggDaycare?.compatibility, 50);
  assert.deepEqual((await container.game.party("u1")).map((owned) => owned.data.species), [16]);
  assert.deepEqual(await container.game.daycare("u1"), host.state.eggDaycare!.mons.map((mon) => mon.pokemonId));
  host.state.frames = [];
  delete host.state.script;

  // 256 passos do segundo: com o sorteio em 0 a compatibilidade 50 sempre passa
  const always = { next32: () => 0 };
  for (let i = 0; i < 255; i++) eggStep(host.state, undefined, always);
  assert.ok(host.state.eggDaycare!.offspring > 0);
  assert.ok(host.state.flags.includes("FLAG_PENDING_DAYCARE_EGG"));

  host.state.map = "MAP_FOUR_ISLAND";
  await startScript(host, "FourIsland_EventScript_DaycareMan", mapEntry);
  assert.equal(pauseOf()?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  const party = await container.game.party("u1");
  assert.equal(party.length, 2);
  const egg = party[1]!;
  assert.equal(egg.data.isEgg, true);
  assert.equal(egg.data.species, 4);
  assert.equal(host.state.eggDaycare!.offspring, 0);
  assert.ok(!host.state.flags.includes("FLAG_PENDING_DAYCARE_EGG"));
  host.state.frames = [];
  delete host.state.script;

  // o ovo com 0 ciclos choca no próximo fechamento do contador de 256 passos
  await container.pokemon.update(egg.id, { friendship: 1 });
  const field = await fieldParty(session);
  assert.deepEqual(field.eggs, [{ id: egg.id, index: 1, cycles: 1 }]);
  let hatch: number | undefined;
  for (let i = 0; i < 512 && hatch === undefined; i++) hatch = eggStep(host.state, field, always);
  assert.equal(hatch, 1);
  host.state.vars.VAR_0x8004 = hatch!;
  await startScript(host, "EventScript_EggHatch", mapEntry);
  const pause = pauseOf();
  assert.deepEqual(pause, { kind: "nickname", pokemonId: egg.id, ask: true, hatched: true });
  const hatched = (await container.pokemon.findById(egg.id))!;
  assert.ok(!hatched.data.isEgg);
  assert.equal(hatched.data.friendship, 120);
  // o ovo guarda a MAPSEC de onde chocou (daycare.c:1668: GetCurrentRegionMapSectionId)
  assert.equal(hatched.data.metLocation, "MAPSEC_FOUR_ISLAND");
  host.state.frames = [];
  const screen = await buildScreen(session);
  assert.match(json(screen), /saiu do Ovo/);
  if (hasAssets) assert.equal(screen.files[0]?.name, "chocando.gif");
});

test("ovo: o resumo, o PC e a equipe mostram o ovo, e ele não luta nem segura item", async () => {
  const { container, session } = await setup();
  const { createGiftEgg } = await import("../../domain/pokemon/egg.js");
  const { giveHeldItem } = await import("../items/heldItems.js");
  const { pokemonSummaryCard } = await import("../pokemon/summary.js");
  await container.game.addPokemon("u1", createPokemon(data, { species: 25, level: 10, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null);
  const { owned: egg } = await container.game.addPokemon("u1", createGiftEgg(data, 175, 1, { next32: () => 12345 }), null);
  const summary = await pokemonSummaryCard(container, egg, { viewerId: "u1", ownerName: "Leaf", ownerGender: "female", guildId: null });
  assert.match(json(summary), /Resumo de um Ovo/);
  assert.doesNotMatch(json(summary), /Atributos/);
  assert.deepEqual(await giveHeldItem(container, "u1", egg, "potion"), { ok: false, reason: "Um Ovo não pode segurar itens." });
  assert.equal(await container.game.deposit("u1", (await container.game.party("u1"))[0]!), "last", "o ovo sozinho não fica na equipe");
  const fainted = (await session.host.party()).map((member) => member.egg ?? false);
  assert.deepEqual(fainted, [false, true]);
});


test("Two Island: o Move Maniac relembra um golpe de nível em troca do Big Mushroom", async () => {
  const { container, session } = await setup();
  const { answerScript, startScript } = await import("./script.js");
  const { mapEntry, resumeScript } = await import("./engine.js");
  const { relearnableMoves, teachTutorMove } = await import("./tutor.js");
  const host = session.host;
  const pauseOf = () => host.state.script?.pause;
  const pidgey = createPokemon(data, { species: 16, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null });
  const { owned } = await container.game.addPokemon("u1", { ...pidgey, moves: [{ move: "tackle", pp: 35, ppUps: 0 }] }, null);
  await container.bag.add("u1", "big-mushroom", 1);
  assert.deepEqual(relearnableMoves(container, owned), ["sand-attack", "gust", "quick-attack", "whirlwind"]);
  host.state.map = "MAP_TWO_ISLAND_HOUSE";
  await startScript(host, "TwoIsland_House_EventScript_MoveManiac", mapEntry);
  assert.equal(pauseOf()?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(), { kind: "party", purpose: "relearn" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.equal(host.state.vars.VAR_0x8005, 4);
  assert.deepEqual(pauseOf(), { kind: "relearn", pokemonId: owned.id });
  host.state.frames = [];
  assert.match(json(await buildScreen(session)), /Ensinar qual golpe/);
  await teachTutorMove(container, owned, "gust", null);
  host.state.vars.VAR_0x8004 = 1;
  await resumeScript(host);
  assert.equal((await container.bag.get("u1"))["big-mushroom"] ?? 0, 0);
  assert.deepEqual((await container.pokemon.findById(owned.id))!.data.moves.map((slot) => slot.move), ["tackle", "gust"]);
});

test("Cape Brink: o golpe definitivo só para o inicial final com amizade máxima, uma vez", async () => {
  const { container, session } = await setup();
  const { answerScript, startScript } = await import("./script.js");
  const { mapEntry, resumeScript } = await import("./engine.js");
  const host = session.host;
  const pauseOf = () => host.state.script?.pause;
  const charizard = createPokemon(data, { species: 6, level: 50, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null });
  await container.game.addPokemon("u1", { ...charizard, friendship: 200 }, null);
  host.state.map = "MAP_TWO_ISLAND_CAPE_BRINK_HOUSE";
  await startScript(host, "TwoIsland_CapeBrink_House_EventScript_StarterTutor", mapEntry);
  assert.equal(pauseOf(), undefined, "sem amizade máxima ele acha que se enganou");
  const party = await container.game.party("u1");
  await container.pokemon.update(party[0]!.id, { friendship: 255 });
  host.state.frames = [];
  await startScript(host, "TwoIsland_CapeBrink_House_EventScript_StarterTutor", mapEntry);
  assert.equal(pauseOf()?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.equal(pauseOf()?.kind, "yesno", "só pode aprender uma vez");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(), { kind: "tutor", move: "blast-burn" });
  host.state.vars.VAR_RESULT = 1;
  await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_TUTOR_BLAST_BURN"));
  assert.ok(host.state.flags.includes("FLAG_TEMP_2"));
});

test("tela do jogo: as setas ficam fixas (desativadas sem caminho) e, andando, os controles continuam na tela desativados", async () => {
  const { session } = await setup();
  const buttons = (payload: { components: unknown[] }) => {
    const found: { custom_id?: string; disabled?: boolean; type: number }[] = [];
    const visit = (node: { type: number; components?: unknown[]; custom_id?: string; disabled?: boolean }) => {
      if (node.type === 2 || node.type === 3) found.push(node);
      for (const child of node.components ?? []) visit(child as typeof node);
    };
    for (const component of payload.components) visit((component as { toJSON(): never }).toJSON());
    return found;
  };
  const idle = buttons(await buildScreen(session));
  const arrows = idle.filter((entry) => entry.custom_id?.includes(":walk:"));
  assert.deepEqual(arrows.map((entry) => entry.custom_id?.split(":").pop()), ["left", "up", "down", "right"]);
  // as setas valem até em cômodo pequeno (seguindo em frente até a porta, o jogador sai)
  const enabled = new Set(menuRoutes(session.host, () => true).filter((entry) => entry.destination.key.startsWith("e:")).map((entry) => entry.destination.key.slice(2)));
  assert.ok(enabled.size > 0, "no quarto as setas também andam");
  for (const arrow of arrows) assert.equal(Boolean(arrow.disabled), !enabled.has(arrow.custom_id!.split(":").pop()!), arrow.custom_id);
  assert.ok(!JSON.stringify(idle).includes('"value":"e:'), "as direções saíram do menu");

  const route = reachable(session.host).find((entry) => /Descer a escada/.test(entry.destination.label))!;
  const from = { ...session.state.player };
  walk(session.host, route, noEncounters);
  session.state.travel = { until: Date.now() + 60_000, label: "Indo até **Descer a escada**", arrival: { kind: "none" }, scene: { map: session.state.map, player: from, objects: [] } };
  const walking = buttons(await buildScreen(session));
  assert.equal(walking.filter((entry) => entry.custom_id?.includes(":walk:")).length, 4, "as setas continuam");
  assert.ok(walking.length > 4 && walking.every((entry) => entry.disabled), "tudo desativado enquanto anda");
});

test("tela do jogo: a seta que para na frente da escada pergunta se é para passar, com Sim e Não", async () => {
  const { session } = await setup();
  const ids = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
  // o jogador logo antes da escada, virado para ela
  const stairs = reachable(session.host).find((entry) => /Descer a escada/.test(entry.destination.label))!;
  const [before, last] = stairs.path.slice(-2);
  const facing = last!.x > before!.x ? "right" : last!.x < before!.x ? "left" : last!.y > before!.y ? "down" : "up";
  session.state.player = { ...session.state.player, x: before!.x, y: before!.y, facing };
  const toStairs = menuRoutes(session.host, () => true).find((entry) => entry.destination.key === "e:" + facing)!;
  assert.equal(toStairs.goal.arrival.kind, "ask", "a seta para a escada pergunta");
  await arrive(session.host, walk(session.host, toStairs, noEncounters).arrival);
  const asking = ids(await buildScreen(session));
  assert.match(asking, /Descer a escada\?/);
  assert.match(asking, /:pass"/);
  assert.match(asking, /:nopass"/);
  delete session.state.session.passage;
  assert.doesNotMatch(ids(await buildScreen(session)), /:pass"/, "com o Não a pergunta some");
});

test("S.S. Anne: andando pelo corredor das cabines a seta segue em frente, e só para baixo entra (as portas com seta, MB_SOUTH_ARROW_WARP)", async () => {
  const { session } = await setup();
  session.state.map = "MAP_SSANNE_1F_CORRIDOR";
  session.state.session = { objects: {}, hidden: [], shown: [] };
  const arrows = (x: number, y: number) => {
    session.state.player = { x, y, facing: "right", elevation: 3 };
    return Object.fromEntries(menuRoutes(session.host, () => true).filter((entry) => entry.destination.key.startsWith("e:")).map((entry) => [entry.destination.key.slice(2), entry]));
  };
  for (let x = 4; x <= 28; x++) {
    const here = arrows(x, 9);
    for (const side of ["left", "right"]) if (here[side]) assert.doesNotMatch(here[side]!.destination.label, /Cabine/, "corredor em " + x + ": " + side + " não para nas cabines de lado");
  }
  // na frente da Cabine 6, para baixo é a porta dela
  assert.match(arrows(20, 9).down!.destination.label, /Cabine 6/);
});

test("tela do jogo: o botão Procurar só aparece em mapa com encontro e só fica ativo com mato do lado", async () => {
  const { session } = await setup();
  const map = session.host.world.maps.MAP_ROUTE1!;
  const at = (want: (x: number, y: number) => boolean) => {
    for (let y = 1; y < map.height - 1; y++) for (let x = 1; x < map.width - 1; x++) if (want(x, y)) return { x, y };
    return undefined;
  };
  const cell = (x: number, y: number) => map.cells[y * map.width + x]!;
  const encounter = (x: number, y: number) => ((cell(x, y) >> 9) & 7) === 1 && ((cell(x, y) >> 12) & 3) === 0;
  const grass = at((x, y) => encounter(x, y) && encounter(x, y + 1))!;
  const search = (body: string) => /"custom_id":"[^"]*:grass"[^}]*"disabled":(true|false)/.exec(body)?.[1];
  session.state.map = "MAP_ROUTE1";
  session.state.player = { x: grass.x, y: grass.y, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  const inGrass = json(await buildScreen(session));
  assert.match(inGrass, /:grass"/);
  assert.equal(search(inGrass), "false");
  const far = at((x, y) => ((cell(x, y) >> 12) & 3) === 0 && [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => !encounter(x + dx!, y + dy!)))!;
  session.state.player = { x: far.x, y: far.y, facing: "down", elevation: 3 };
  assert.equal(search(json(await buildScreen(session))), "true");
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  assert.doesNotMatch(json(await buildScreen(session)), /:grass"/);
});

test("tela do jogo: as viagens começam só pelo site (o botão Viajar pelo site) e a viagem anda até parar", async () => {
  const { container, session } = await setup();
  const { cancelJourney, catchUpJourney, startJourney } = await import("./journeyService.js");
  const mew = createPokemon(data, { species: 151, level: 100, versionGroup: "firered-leafgreen", otId: 1 });
  await container.game.addPokemon("u1", mew, null);
  const heal = session.host.world.healLocations.find((entry) => entry.id === "HEAL_LOCATION_VIRIDIAN_CITY")!;
  session.state.map = "MAP_VIRIDIAN_CITY";
  session.state.player = { x: heal.x, y: heal.y, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  session.state.flags.push("FLAG_SYS_B_DASH", "FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  session.state.visited = ["MAP_ROUTE1", "MAP_VIRIDIAN_CITY"];
  // o menu do .jogar não tem mais Viajar: o botão-link leva ao mapa do site (equipe e mochila têm comando próprio)
  const screen = json(await buildScreen(session));
  assert.doesNotMatch(screen, /"value":"f:travel"/);
  assert.doesNotMatch(screen, /"value":"f:party"|"value":"f:bag"/);
  assert.match(screen, /"label":"Viajar pelo site"/);
  assert.match(screen, /mapa\?eu=1/);
  // o .viagem sem viagem: só o mapa do site, sem menu de destinos no bot
  const idle = json(await journeyStatus(session));
  assert.match(idle, /Você não está viajando agora/);
  assert.doesNotMatch(idle, /:jmenu:/);
  assert.match(idle, /mapa\?eu=1/);
  // Repel de nível 100 na frente: nenhum selvagem para a viagem
  session.state.vars.VAR_REPEL_STEP_COUNT = 250;
  assert.equal(await startJourney(session, "h:PALLET_TOWN", { channelId: "c", guildId: null }), undefined);
  const journey = session.state.journey!;
  assert.ok(journey.until !== undefined && journey.eta !== undefined && journey.until >= journey.eta - 1000, "a previsão é a chegada");
  const moving = json(await buildScreen(session));
  assert.match(moving, /Viajando até Pallet Town/);
  assert.match(moving, /:jcancel"/);
  assert.doesNotMatch(moving, /:walk:/, "sem setas viajando");
  assert.ok(journey.total && journey.total > 0, "o total de passos para a barra");
  assert.match(moving, /▱+ \*\*0%\*\* do caminho/);
  const stopped = await catchUpJourney(session, journey.until!);
  assert.match(stopped?.line ?? "", /Chegou em \*\*Pallet Town\*\*! \d+ passos em .+ desde a saída\./);
  assert.equal(session.state.journey, undefined);
  assert.equal(session.state.map, "MAP_PALLET_TOWN");
  assert.ok(((await container.trainers.find("u1"))?.playMs ?? 0) > 0, "o tempo andando conta no tempo de jogo");
  // cancelar no meio: o jogador fica onde estava
  assert.equal(await startJourney(session, "m:ROUTE1", { channelId: "c", guildId: null }), undefined);
  await catchUpJourney(session, session.state.journey!.clock + 5 * 2000);
  const where = { ...session.state.player };
  cancelJourney(session);
  assert.equal(session.state.journey, undefined);
  assert.deepEqual(session.state.player, where);
});

test("viagem: o selvagem da parada tem Fugir, a fuga segue a viagem na hora e o diário conta a parada", { skip: !hasAssets }, async () => {
  const { container, session } = await setup();
  const { SpriteRenderer } = await import("../sprites/SpriteRenderer.js");
  const { playButton } = await import("../../commands/game/play.js");
  const { journeyDiary } = await import("./service.js");
  Object.assign(container, { spriteRenderer: new SpriteRenderer({ scale: 3 }) });
  const mew = createPokemon(data, { species: 151, level: 100, versionGroup: "firered-leafgreen", otId: 1 });
  await container.game.addPokemon("u1", mew, null);
  session.state.map = "MAP_ROUTE1";
  session.state.player = { x: 10, y: 20, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.flags.push("FLAG_SYS_B_DASH", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  session.state.visited = ["MAP_ROUTE1", "MAP_VIRIDIAN_CITY"];
  const now = Date.now();
  // a viagem parou num Pidgey do mato (como a parada da viagem deixa)
  session.state.journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "c", guildId: null, clock: now, steps: 12, startedAt: now - 60_000, stoppedAt: now, log: { wild: 1, trainers: 0, scenes: 0 }, chat: 120_000 };
  const { snapshot } = await import("./script.js");
  const { text: _text, ...scene } = snapshot(session.host, "");
  session.state.travel = { until: now, label: "🌿 Um Pidgey selvagem (Nv. 2) apareceu!", arrival: { kind: "encounter", species: 16, level: 2 }, scene, hold: true };
  await saveSession(session);
  const hold = json(await buildScreen(session));
  assert.match(hold, /:hflee"/, "o Fugir aparece na parada do selvagem");
  assert.match(journeyDiary(session.state.journey), /🌿 1 selvagem · 💬 a conversa adiantou 2 min/);

  const edits: { components: unknown[] }[] = [];
  const interaction = {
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
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(payload);
      return { id: "m1" };
    },
    async reply(payload: { components: unknown[] }) {
      edits.push(payload);
    },
    async followUp(payload: { components: unknown[] }) {
      edits.push(payload);
    },
  };
  // Mew Nv. 100 é mais rápido: a fuga sempre dá certo (IsRunningFromBattleImpossible / a velocidade)
  await playButton.execute(interaction as never, ["u1", "hflee"], container);
  assert.equal(await container.battles.get("u1"), undefined, "a batalha já acabou");
  const saved = (await container.campaigns.get("u1"))!.state;
  assert.equal(saved.travel, undefined);
  assert.equal(saved.battle, undefined);
  assert.ok(saved.journey?.until !== undefined, "a viagem voltou a andar sozinha");
  assert.equal(saved.journey?.resume, undefined);
  const shown = json(edits.at(-1)!);
  assert.match(shown, /Fugiu do .*Pidgey.* selvagem sem problemas!/);
  assert.match(shown, /continuou sozinha/);
  assert.match(shown, /Viajando até Viridian City/);
});

test("viagem: a equipe fraca passa no Centro Pokémon do caminho, a fila segue sozinha e os passos contam para o ranking", async () => {
  const { container, session } = await setup();
  const { catchUpJourney, queueJourney, startJourney } = await import("./journeyService.js");
  const mew = createPokemon(data, { species: 151, level: 100, versionGroup: "firered-leafgreen", otId: 1 });
  mew.hp = 10;
  await container.game.addPokemon("u1", mew, null);
  session.state.map = "MAP_ROUTE1";
  session.state.player = { x: 10, y: 20, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.vars.VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN = 2;
  session.state.vars.VAR_REPEL_STEP_COUNT = 2000;
  session.state.flags.push("FLAG_SYS_B_DASH", "FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  session.state.visited = ["MAP_ROUTE1", "MAP_VIRIDIAN_CITY", "MAP_ROUTE2"];
  const where = { channelId: "c", guildId: null };
  assert.equal(await startJourney(session, "m:ROUTE2", where), undefined);
  const journey = session.state.journey!;
  assert.equal(journey.healing?.label, "Viridian City", "o Centro de Viridian fica no caminho até a Route 2");
  assert.equal(journey.healing?.map, "MAP_ROUTE2");
  assert.equal(journey.map, "MAP_VIRIDIAN_CITY");
  assert.equal(journey.label, "Route 2", "a tela continua mostrando o destino de verdade");
  assert.ok((journey.total ?? 0) > journey.steps + 10, "a barra conta o caminho até a Route 2");
  const moving = json(await buildScreen(session));
  assert.match(moving, /🏥 Equipe fraca: antes, uma parada em \*\*Viridian City\*\*/);
  assert.match(moving, /:jnext"/, "o select da fila");
  assert.equal(queueJourney(session, "h:PALLET_TOWN"), undefined);
  assert.match(queueJourney(session, "h:PALLET_TOWN") ?? "", /já é o destino logo antes/);
  assert.match(json(await buildScreen(session)), /➡️ Depois: \*\*Pallet Town\*\*/);

  const healed = await catchUpJourney(session, journey.until!);
  assert.match(healed?.line ?? "", /🏥 A equipe estava fraca: a viagem parou em \*\*Viridian City\*\* e todos foram curados\. Agora ela segue para \*\*Route 2\*\*/);
  const party = await container.pokemon.party("u1");
  const status = hpOf(container, party[0]!.data);
  assert.equal(status.hp, status.maxHp, "curado no Centro");
  assert.equal(session.state.respawn, "HEAL_LOCATION_VIRIDIAN_CITY");
  assert.equal(session.state.journey?.healing, undefined);
  assert.equal(session.state.journey?.map, "MAP_ROUTE2");

  const arrived = await catchUpJourney(session, session.state.journey!.until!);
  assert.match(arrived?.line ?? "", /🏁 Chegou em \*\*Route 2\*\*!/);
  assert.match(arrived?.line ?? "", /Próximo destino da fila: \*\*Pallet Town\*\*/);
  assert.equal(session.state.map, "MAP_ROUTE2");
  assert.equal(session.state.journey?.label, "Pallet Town");
  assert.equal(session.state.journey?.next, undefined);
  assert.equal(session.state.journey?.steps, 0, "o próximo trecho conta do zero");

  const home = await catchUpJourney(session, session.state.journey!.until!);
  assert.match(home?.line ?? "", /🏁 Chegou em \*\*Pallet Town\*\*!/);
  assert.equal(session.state.journey, undefined);
  assert.ok(Number(session.state.vars.SLIDEDEX_STAT_STEPS) > 60, "os passos da viagem toda contam para o ranking");
});

test("viagem: os botões antigos de Viajar no Discord só avisam que as viagens começam pelo site", async () => {
  const { container, session } = await setup();
  const { playButton, SITE_TRAVEL } = await import("../../commands/game/play.js");
  await container.game.addPokemon("u1", createPokemon(data, { species: 151, level: 100, versionGroup: "firered-leafgreen", otId: 1 }), null);
  session.state.map = "MAP_ROUTE1";
  session.state.player = { x: 10, y: 20, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.flags.push("FLAG_SYS_B_DASH", "FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY");
  session.state.visited = ["MAP_ROUTE1", "MAP_VIRIDIAN_CITY"];
  await saveSession(session);
  const edits: string[] = [];
  const interaction = (values?: string[]) => ({
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    values,
    isStringSelectMenu: () => Boolean(values),
    isButton: () => !values,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  });
  // como o interactionCreate: tudo depois do prefixo, separado por ":" (a chave do lugar tem ":")
  for (const id of ["jg:u1:jgo:h:VIRIDIAN_CITY", "jg:u1:jmenu:0", "jg:u1:jquick:h:PALLET_TOWN", "jg:u1:jdodge:h:VIRIDIAN_CITY", "jg:u1:jfly:VIRIDIAN_CITY"]) {
    await playButton.execute(interaction() as never, id.split(":").slice(1), container);
    assert.match(edits.at(-1) ?? "", /As viagens agora são só pelo site/, id);
  }
  await playButton.execute(interaction(["f:travel"]) as never, ["u1", "field"], container);
  assert.ok(edits.at(-1)?.includes(SITE_TRAVEL.slice(0, 30)), "o Viajar antigo do menu");
  await playButton.execute(interaction(["poke-ball"]) as never, ["u1", "jrepel", "h:VIRIDIAN_CITY"], container);
  const saved = (await container.campaigns.get("u1"))!.state;
  assert.equal(saved.journey, undefined, "nenhuma viagem começou pelo bot");
  assert.equal(saved.options?.dodgeTrainers, undefined);
  assert.equal(saved.map, "MAP_ROUTE1");
});

test("Fly: o mapa da região toma a tela, o select leva o cursor até a cidade e só o botão voa", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const pidgeot = createPokemon(data, { species: 18, level: 40, versionGroup: "firered-leafgreen", otId: 1 });
  pidgeot.moves[0] = { ...pidgeot.moves[0]!, move: "fly" };
  await container.game.addPokemon("u1", pidgeot, null);
  session.state.map = "MAP_VIRIDIAN_CITY";
  session.state.player = { x: 20, y: 20, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.flags.push("FLAG_BADGE03_GET", "FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY", "FLAG_WORLD_MAP_PEWTER_CITY");
  await saveSession(session);
  const edits: { components: unknown[]; files?: unknown[] }[] = [];
  const click = (args: string[], values?: string[]) =>
    playButton.execute(
      {
        user: { id: "u1", username: "Leaf" },
        guildId: null,
        guild: null,
        channelId: "c",
        message: { id: "m1" },
        deferred: false,
        replied: false,
        values,
        isStringSelectMenu: () => Boolean(values),
        isButton: () => !values,
        isModalSubmit: () => false,
        deferUpdate: async () => undefined,
        async editReply(payload: { components: unknown[]; files?: unknown[] }) {
          edits.push(payload);
          return { id: "m1" };
        },
      } as never,
      ["u1", ...args],
      container,
    );
  const last = () => json(edits.at(-1)!);
  await click(["field"], ["f:fly"]);
  assert.match(last(), /Voar para onde\?/);
  assert.match(last(), /attachment:\/\/fly-map\.png/);
  assert.equal(edits.at(-1)!.files!.length, 1, "só o mapa da região, sem a cena do lugar");
  assert.doesNotMatch(last(), /flygo/, "sem cidade escolhida não tem o botão de voar");
  await click(["fly"], ["HEAL_LOCATION_PEWTER_CITY"]);
  assert.match(last(), /Voar para \*\*Pewter City\*\*\?/);
  assert.match(last(), /jg:u1:flygo:HEAL_LOCATION_PEWTER_CITY/);
  assert.equal((await container.campaigns.get("u1"))!.state.map, "MAP_VIRIDIAN_CITY", "escolher no select ainda não voa");
  await click(["flygo", "HEAL_LOCATION_CERULEAN_CITY"]);
  assert.match(last(), /Não dá para voar para lá/, "cidade ainda não visitada");
  await click(["flygo", "HEAL_LOCATION_PEWTER_CITY"]);
  assert.equal((await container.campaigns.get("u1"))!.state.map, "MAP_PEWTER_CITY");
});

test("Opções: o menu de campo tem Opções e o estilo de batalha troca entre TROCAR (Shift) e FIXO (Set) como no jogo", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  await saveSession(session);
  const screen = json(await buildScreen(session));
  assert.match(screen, /"value":"f:options"/);
  assert.match(screen, /Estilo de batalha: TROCAR \(Shift\)/);
  // o menu do jogo: Opções e Ajuda (equipe e mochila ficam no .equipe e no .mochila; viajar é pelo site)
  assert.match(screen, /"placeholder":"📋 Menu: Opções, Ajuda…"/);
  assert.doesNotMatch(screen, /"value":"f:party"|"value":"f:bag"/);
  const replies: { flags?: number }[] = [];
  const edits: string[] = [];
  const interaction = (values?: string[]) => ({
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    values,
    isStringSelectMenu: () => Boolean(values),
    isButton: () => !values,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
    async reply(payload: { flags?: number }) {
      replies.push(payload);
    },
  });
  // a Mochila abre numa mensagem só de quem clicou; a tela do jogo não muda
  Object.assign(container, { guildSettings: { get: async () => ({ region: "kanto" }) } });
  await playButton.execute(interaction(["f:bag"]) as never, ["u1", "field"], container);
  assert.equal(replies.length, 1);
  assert.ok((replies[0]!.flags ?? 0) & 64, "efêmera");
  assert.match(json(replies[0] as never), /bagcat:u1/);
  assert.equal(edits.length, 0);
  await playButton.execute(interaction(["f:options"]) as never, ["u1", "field"], container);
  assert.match(edits.at(-1)!, /OPÇÕES/);
  assert.match(edits.at(-1)!, /jg:u1:opt:set/);
  await playButton.execute(interaction() as never, ["u1", "opt", "set"], container);
  assert.match(edits.at(-1)!, /Estilo de batalha:\*\* FIXO \(Set\)/);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleStyle, "set");
  await playButton.execute(interaction() as never, ["u1", "opt", "shift"], container);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleStyle, "shift");
  // Repel automático e evitar treinadores: liga e desliga, e ficam salvos
  await playButton.execute(interaction() as never, ["u1", "opt", "repel"], container);
  assert.match(edits.at(-1)!, /Repel automático:\*\* LIGADO/);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.autoRepel, true);
  await playButton.execute(interaction() as never, ["u1", "opt", "dodge"], container);
  assert.match(edits.at(-1)!, /Evitar treinadores na viagem:\*\* LIGADO/);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.dodgeTrainers, true);
  await playButton.execute(interaction() as never, ["u1", "opt", "repel"], container);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.autoRepel, false);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleStyle, "shift", "uma opção não mexe nas outras");
  // onde chegam os avisos do jogo: o select das Opções (no tópico, por DM ou desligados)
  assert.match(edits.at(-1)!, /"custom_id":"jg:u1:opt:notify"/);
  assert.match(edits.at(-1)!, /Avisos do jogo:\*\* No meu tópico/);
  await playButton.execute(interaction(["dm"]) as never, ["u1", "opt", "notify"], container);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.notify, "dm");
  assert.match(edits.at(-1)!, /Avisos do jogo:\*\* Por mensagem direta/);
  await playButton.execute(interaction(["off"]) as never, ["u1", "opt", "notify"], container);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.notify, "off");
  assert.equal((await container.campaigns.get("u1"))!.state.options?.autoRepel, false, "os avisos não mexem nas outras opções");
});

test("viagem: save antigo ganha as cidades conhecidas e as rotas curtas entre elas na lista de visitados", async () => {
  const { seedVisited } = await import("./journey.js");
  const { session } = await setup();
  const state = session.state;
  state.map = "MAP_ROUTE25";
  state.visited = ["MAP_ROUTE24", "MAP_CERULEAN_CITY", "MAP_ROUTE25"];
  state.flags.push("FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY", "FLAG_WORLD_MAP_PEWTER_CITY", "FLAG_WORLD_MAP_CERULEAN_CITY");
  seedVisited(session.host.world, state);
  for (const id of ["MAP_PALLET_TOWN", "MAP_ROUTE1", "MAP_VIRIDIAN_CITY", "MAP_ROUTE2", "MAP_PEWTER_CITY", "MAP_ROUTE3", "MAP_ROUTE4"]) assert.ok(state.visited.includes(id), id);
  assert.ok(!state.visited.includes("MAP_ROUTE22"), "a Route 22 vai para a Indigo Plateau, que ele não conhece");
  assert.ok(!state.visited.includes("MAP_ROUTE5"), "Saffron ainda não");
  const again = [...state.visited];
  seedVisited(session.host.world, state);
  assert.deepEqual(state.visited, again);
});

test("viagem: o ponto marcado no mapa do site leva até o bloco exato, até em lugar ainda não visitado", async () => {
  const { container, session } = await setup();
  const { catchUpJourney, startJourney } = await import("./journeyService.js");
  const { placeByKey, planJourney, pointKey } = await import("./journey.js");
  await container.game.addPokemon("u1", createPokemon(data, { species: 151, level: 100, versionGroup: "firered-leafgreen", otId: 1 }), null);
  session.state.map = "MAP_ROUTE1";
  session.state.player = { x: 10, y: 20, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  session.state.vars.VAR_REPEL_STEP_COUNT = 2000;
  session.state.flags.push("FLAG_SYS_B_DASH");
  session.state.visited = ["MAP_ROUTE1", "MAP_VIRIDIAN_CITY"];
  assert.equal(placeByKey(session.host, pointKey("MAP_ROUTE22", 5, 5))?.label, "Route 22 (ponto marcado)", "a Route 22 ainda não foi visitada, mas o caminho decide se dá");
  assert.equal(placeByKey(session.host, pointKey("MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F", 5, 5)), undefined, "prédio não");
  assert.equal(placeByKey(session.host, "p:ROUTE1:999:5"), undefined, "fora do mapa");
  const leg = planJourney(session.host, { map: "MAP_VIRIDIAN_CITY" })!.legs[0]!;
  const spot = leg.path[Math.min(6, leg.path.length - 1)]!;
  const key = pointKey(leg.map, spot.x, spot.y);
  assert.equal(placeByKey(session.host, key)?.label, "Route 1 (ponto marcado)");
  assert.equal(await startJourney(session, key, { channelId: "c", guildId: null }), undefined, "dá para marcar um ponto no mesmo mapa");
  const arrived = await catchUpJourney(session, session.state.journey!.until!);
  assert.match(arrived?.line ?? "", /🏁 Chegou em \*\*Route 1 \(ponto marcado\)\*\*!/);
  assert.deepEqual([session.state.map, session.state.player.x, session.state.player.y], [leg.map, spot.x, spot.y]);
});


test("site: o visual vai para o save, conferido; o código velho não muda o jogo e o Red só aceita as cores dele", async () => {
  const { container, session } = await setup();
  await saveSession(session);
  const { siteJourney } = await import("./journeyService.js");
  const { DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, encodeRedLook, withPiece, withRedPiece } = await import("../look/catalog.js");
  const request = { id: "v1", userId: "u1", acao: "visual" as const, at: 1 };
  const saved = async () => (await container.campaigns.get("u1"))!.state.look;
  assert.deepEqual(await siteJourney(container, { ...request, item: "600000" }), { erro: "Visual inválido." });
  assert.deepEqual(await siteJourney(container, { ...request, item: "zzzzzzzzzz" }), { erro: "Visual inválido." });
  assert.equal(await saved(), undefined);
  const look = withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "chapeu", "red");
  assert.match((await siteJourney(container, { ...request, item: encodeLook(look) })).aviso ?? "", /Visual salvo/);
  assert.deepEqual(await saved(), look, "o save guarda o visual no formato novo (v: 2)");
  assert.match((await siteJourney(container, { ...request, item: encodeLook(DEFAULT_LOOK) })).aviso ?? "", /padrão/);
  assert.equal(await saved(), undefined, "o padrão não fica guardado");
  await container.game.register("u2", { trainerId: 3, secretId: 4 }, { gender: "male", clockOffset: 0 });
  assert.match((await siteJourney(container, { ...request, userId: "u2", item: encodeLook(look) })).erro ?? "", /visual dele/);
  const red = { ...withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket"), cores: { ...DEFAULT_RED_LOOK.cores, camisa: "preto" } };
  assert.match((await siteJourney(container, { ...request, userId: "u2", item: encodeRedLook(red) })).erro ?? "", /ainda não começou/);
  await container.campaigns.save("u2", structuredClone(session.state));
  assert.match((await siteJourney(container, { ...request, userId: "u2", item: encodeRedLook(red) })).aviso ?? "", /Visual salvo/);
  assert.deepEqual((await container.campaigns.get("u2"))!.state.look, red, "o save do Red guarda o visual (v: 4)");
  assert.equal((await siteJourney(container, { ...request, item: encodeRedLook(red) })).erro, "Visual inválido.", "o código do Red não veste a Leaf");
  assert.match((await siteJourney(container, { ...request, userId: "u2", item: encodeRedLook(DEFAULT_RED_LOOK) })).aviso ?? "", /de volta ao do jogo/);
  assert.equal((await container.campaigns.get("u2"))!.state.look, undefined);
});

test("tela do jogo: a aparição do servidor aparece no topo e, no lugar dela, com o botão Enfrentar", async () => {
  const { session } = await setup();
  resetSightings();
  const mon = createPokemon(data, { species: 143, level: 30, versionGroup: "firered-leafgreen", otId: 0, shiny: false });
  const maxHp = maxHpOf(data, mon);
  const here = session.state.map;
  putSighting({ id: "s1", guildId: "g1", pokemon: { ...mon, hp: Math.floor(maxHp / 2) }, maxHp, map: "MAP_ROUTE12", place: "Route 12", start: Date.now(), end: Date.now() + 3_600_000, state: "active", damage: {} });
  assert.doesNotMatch(json(await buildScreen(session)), /Snorlax/, "fora de um servidor não aparece");
  session.guild = { id: "g1" } as Session["guild"];
  const elsewhere = json(await buildScreen(session));
  assert.match(elsewhere, /Snorlax\*\* Nv\. 30 apareceu em \*\*Route 12\*\* \(HP 50%\)/);
  assert.doesNotMatch(elsewhere, /Enfrentar/);
  putSighting({ id: "s1", guildId: "g1", pokemon: { ...mon, hp: Math.floor(maxHp / 2) }, maxHp, map: here, place: "Aqui", start: Date.now(), end: Date.now() + 3_600_000, state: "active", damage: {}, battler: { userId: "u2", until: Date.now() + 60_000 } });
  const busy = json(await buildScreen(session));
  assert.match(busy, /do servidor está aqui!\*\* HP 50%/);
  assert.match(busy, /Outro treinador está batalhando com ele agora/);
  assert.match(busy, /"label":"Enfrentar Snorlax"[^}]*"disabled":true|"disabled":true[^}]*"label":"Enfrentar Snorlax"/);
  resetSightings();
});

test("Viagem: o texto fala do destino como gente (\"Indo até Mamãe\", \"Indo descer a escada\")", async () => {
  const { goingTo } = await import("../../commands/game/play.js");
  assert.equal(goingTo("Falar com Mamãe"), "Indo até **Mamãe**");
  assert.equal(goingTo("Sair para Pallet Town"), "Indo até **Pallet Town**");
  assert.equal(goingTo("Computador"), "Indo até **Computador**");
  assert.equal(goingTo("Descer a escada"), "Indo **descer a escada**");
  assert.equal(goingTo("Usar o PC"), "Indo **usar o PC**");
  assert.equal(goingTo("Pescar com a Old Rod"), "Indo **pescar com a Old Rod**");
});

test("diálogo: o \"Conseguiu (item)!\" do jogo é aviso de item, não fala de quem deu", () => {
  const container = { emojis: { item: (name: string) => "<:" + name + ":1>", pokemon: (dex: number) => "<:p" + dex + ":1>" } } as unknown as Container;
  const scene = { map: "MAP_VIRIDIAN_CITY", player: { x: 0, y: 0, facing: "down" as const }, objects: [] };
  const text = renderDialogue(container, [{ ...scene, text: "E tome, leve isto também.\nConseguiu Teachy TV!", speaker: { name: "Velhinho", emoji: "👴" } }], { player: "Ash", rival: "Blue" });
  assert.match(text, /✨ \*Conseguiu .*Teachy TV.*!\*/);
  assert.match(text, /^👴 \*\*Velhinho\*\*\n> E tome, leve isto também\./);
});

test("diálogo: o nome de quem já está falando sai do começo da fala, e o que o jogador faz vira narração", () => {
  const container = { emojis: { item: (name: string) => "<:" + name + ":1>", pokemon: (dex: number) => "<:p" + dex + ":1>" } } as unknown as Container;
  const scene = { map: "MAP_SSANNE_CAPTAINS_OFFICE", player: { x: 0, y: 0, facing: "down" as const }, objects: [] };
  const captain = { name: "Capitão", emoji: "🧑‍✈️" };
  const text = renderDialogue(container, [{ ...scene, text: "Capitão: Uuurgh… Estou péssimo…\nAsh esfregou as costas do Capitão!\nAsh e Blue, levem isto.", speaker: captain }], { player: "Ash", rival: "Blue" });
  assert.equal(text, ["🧑‍✈️ **Capitão**\n> Uuurgh… Estou péssimo…", "*Ash esfregou as costas do Capitão!*", "🧑‍✈️ **Capitão**\n> Ash e Blue, levem isto."].join("\n\n"));
});

test("tutor e relembrador: Não esquecer nenhum pergunta antes (StopLearningMovePrompt e MENU_STATE_PRINT_STOP_TEACHING), o Não volta e o Sim desiste", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const { owned: charmander } = await container.game.addPokemon("u1", createPokemon(data, { species: 4, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false, ball: "poke-ball", metLocation: "Teste", heldItem: null }), null);
  const moves = charmander.data.moves.map((slot) => slot.move);
  assert.equal(moves.length, 4);
  const edits: string[] = [];
  const click = async (...args: string[]) => {
    const interaction = { user: { id: "u1", username: "Leaf" }, guildId: null, guild: null, channelId: "c", message: { id: "m1" }, deferred: false, replied: false, isStringSelectMenu: () => false, isButton: () => true, isModalSubmit: () => false, async deferUpdate() { this.deferred = true; }, async editReply(payload: { components: unknown[] }) { edits.push(json(payload)); return { id: "m1" }; }, async update(payload: { components: unknown[] }) { edits.push(json(payload)); } };
    await playButton.execute(interaction as never, ["u1", ...args], container);
    return (await openSession(container, "u1", "Leaf", null)) as Session;
  };

  session.state.script = { stack: [], pause: { kind: "tutor", move: "mega-punch", pokemonId: charmander.id } };
  await saveSession(session);
  let now = await click("tutf", "-1");
  assert.deepEqual(now.state.script?.pause, { kind: "tutor", move: "mega-punch", pokemonId: charmander.id, stopping: true });
  let screen = json(await buildScreen(now));
  assert.match(screen, /Parar de tentar ensinar \*\*Mega Punch\*\*\?/);
  assert.match(screen, /:tutf:yes"/);
  assert.match(screen, /:tutf:no"/);
  now = await click("tutf", "no");
  assert.match(json(await buildScreen(now)), /já conhece quatro golpes/);
  await click("tutf", "-1");
  now = await click("tutf", "yes");
  assert.notEqual(now.state.script?.pause?.kind, "tutor");
  assert.equal(now.state.vars.VAR_RESULT, 0);
  assert.deepEqual((await container.pokemon.findById(charmander.id))!.data.moves.map((slot) => slot.move), moves);

  assert.match(now.state.frames.map((frame) => JSON.stringify(frame)).join(), /não aprendeu o golpe Mega Punch/);
  now.state.frames = [];
  now.state.script = { stack: [], pause: { kind: "relearn", pokemonId: charmander.id, move: "scratch" } };
  await saveSession(now);
  now = await click("rlf", "-1");
  screen = json(await buildScreen(now));
  assert.match(screen, /Parar de aprender \*\*Scratch\*\*\?/);
  now = await click("rlf", "no");
  assert.match(json(await buildScreen(now)), /já conhece quatro golpes/);
  await click("rlf", "-1");
  now = await click("rlf", "yes");
  assert.deepEqual(now.state.script?.pause, { kind: "relearn", pokemonId: charmander.id });
  assert.match(json(await buildScreen(now)), /Ensinar qual golpe/);
});

test("relembrador: Não ensinar pergunta \"Desistir de ensinar um golpe novo a X?\" (gText_GiveUpTryingToTeachNewMove); o Não volta para a lista", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const { owned: charmander } = await container.game.addPokemon("u1", createPokemon(data, { species: 4, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false, ball: "poke-ball", metLocation: "Teste", heldItem: null }), null);
  const click = async (...args: string[]) => {
    const interaction = { user: { id: "u1", username: "Leaf" }, guildId: null, guild: null, channelId: "c", message: { id: "m1" }, deferred: false, replied: false, isStringSelectMenu: () => false, isButton: () => true, isModalSubmit: () => false, async deferUpdate() { this.deferred = true; }, async editReply() { return { id: "m1" }; }, async update() {} };
    await playButton.execute(interaction as never, ["u1", ...args], container);
    return (await openSession(container, "u1", "Leaf", null)) as Session;
  };
  session.state.script = { stack: [], pause: { kind: "relearn", pokemonId: charmander.id } };
  session.state.vars.VAR_0x8004 = 7;
  await saveSession(session);
  let now = await click("rlno");
  assert.equal(now.state.script?.pause?.kind, "relearn", "ainda não saiu");
  const ask = json(await buildScreen(now));
  assert.match(ask, /Desistir de ensinar um golpe novo a \*\*Charmander\*\*\?/);
  assert.match(ask, /:rlno:yes"/);
  assert.match(ask, /:rlno:no"/);
  now = await click("rlno", "no");
  const teach = json(await buildScreen(now));
  assert.match(teach, /Ensinar qual golpe/);
  assert.doesNotMatch(teach, /The user|the foe/, "a descrição do golpe em português");
  await click("rlno");
  now = await click("rlno", "yes");
  assert.notEqual(now.state.script?.pause?.kind, "relearn");
  assert.equal(now.state.vars.VAR_0x8004, 0);
});

test("PC de Pokémon: as 14 caixas no select; com tudo cheio o givemon dá 2 e a Safari Zone barra a entrada (pokemon.c:3708)", async () => {
  const { container, session } = await setup();
  const { startScript } = await import("./script.js");
  const { mapEntry } = await import("./engine.js");
  for (const species of [1, 4, 7, 10, 13, 16]) await container.game.addPokemon("u1", createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1 }), null);
  session.state.script = { stack: [], pause: { kind: "pc" } };
  const box = json(await buildScreen(session, { pc: { box: 0 } }));
  for (let index = 1; index <= 14; index++) assert.ok(box.includes('"label":"CAIXA ' + index + ' (0)","value":"' + (index - 1) + '"'), "CAIXA " + index);
  assert.doesNotMatch(box, /"value":"14"/);
  const host = session.host;
  const frames = () => host.state.frames.splice(0).map((frame) => frame.text).join("\n");
  // equipe cheia e PC com vaga: o prêmio vai para o PC
  host.state.map = "MAP_CELADON_CITY_GAME_CORNER_PRIZE_ROOM";
  host.state.vars.VAR_TEMP_1 = 63;
  host.state.script = undefined;
  await startScript(host, "CeladonCity_GameCorner_PrizeRoom_EventScript_GiveAbra", mapEntry);
  const abras = async () => (await container.pokemon.page("u1", 0, 50)).items.filter((owned) => owned.data.species === 63);
  assert.equal((await abras())[0]?.partySlot, null, "o Abra foi para o PC");
  host.state.script = undefined;
  frames();
  // as 14 caixas cheias
  const real = container.pokemon.boxCount.bind(container.pokemon);
  container.pokemon.boxCount = async (owner: string) => (await real(owner)) + 419;
  await startScript(host, "CeladonCity_GameCorner_PrizeRoom_EventScript_GiveAbra", mapEntry);
  assert.equal(host.state.vars.VAR_RESULT, 2);
  assert.match(frames(), /Não há mais espaço para Pokémon!|There's no more room for POKéMON!/);
  assert.equal((await abras()).length, 1, "o segundo Abra não veio");
  // FuchsiaCity_SafariZone_Entrance_EventScript_CheckSpaceForMons: IsThereRoomInAnyBoxForMorePokemon
  host.state.script = undefined;
  await startScript(host, "FuchsiaCity_SafariZone_Entrance_EventScript_CheckSpaceForMons", mapEntry);
  assert.match(frames(), /A sua caixa do PC está cheia|Your PC BOX is full/);
});

test("mochila: o primeiro TM traz a TM Case e a primeira Berry a Berry Pouch; contas antigas ganham na próxima carga (item.c:233-249)", async () => {
  const { container, session } = await setup();
  const host = session.host;
  assert.equal(await host.addItem("ITEM_TM39", 1), true);
  assert.equal((await container.bag.get("u1"))["tm-case"], 1);
  assert.equal(await host.addItem("ITEM_ORAN_BERRY", 2), true);
  assert.equal((await container.bag.get("u1"))["berry-pouch"], 1);
  assert.ok(host.state.flags.includes("FLAG_SYS_GOT_BERRY_POUCH"), "a Berry Pouch liga FLAG_SYS_GOT_BERRY_POUCH");
  await host.addItem("ITEM_TM40", 1);
  assert.equal((await container.bag.get("u1"))["tm-case"], 1, "só uma caixa");
  // conta de antes da regra: TM e Berry sem as caixas
  await container.bag.take("u1", "tm-case", 1);
  await container.bag.take("u1", "berry-pouch", 1);
  await saveSession({ ...session, state: { ...session.state, flags: session.state.flags.filter((flag) => flag !== "FLAG_SYS_GOT_BERRY_POUCH") } });
  const reopened = (await openSession(container, "u1", "Leaf", null)) as Session;
  const bag = await container.bag.get("u1");
  assert.equal(bag["tm-case"], 1);
  assert.equal(bag["berry-pouch"], 1);
  assert.equal(bag.tm39, 1, "nada some");
  assert.ok(reopened.state.flags.includes("FLAG_SYS_GOT_BERRY_POUCH"));
  // sem espaço nos itens-chave para a caixa, o primeiro TM não entra (BagPocketGetFirstEmptySlot, item.c:235)
  await container.bag.take("u1", "tm-case", 1);
  for (const tm of ["tm39", "tm40"]) await container.bag.take("u1", tm, 1);
  for (const key of data.allItems.filter((item) => item.pocket === "key-items" && !["tm-case", "berry-pouch"].includes(item.name)).slice(0, 29)) await container.bag.add("u1", key.name, 1);
  assert.equal(await reopened.host.addItem("ITEM_TM39", 1), false);
  assert.equal((await container.bag.get("u1")).tm39, undefined);
});

test("prêmios do bot: com o bolso de Itens cheio, o Rare Candy da missão espera e entra no PC de itens na próxima gravação", async () => {
  const { container, session } = await setup();
  const { giveBotItem, botItemNote } = await import("../items/bagSpace.js");
  for (const item of data.allItems.filter((entry) => entry.pocket === "items" && entry.name !== "rare-candy").slice(0, 42)) await container.bag.add("u1", item.name, 1);
  assert.equal(await giveBotItem(container, "u1", "rare-candy", 2), "pc");
  assert.equal(botItemNote("pc"), " (a mochila estava cheia: foi para o PC)");
  assert.equal((await container.bag.get("u1"))["rare-candy"], undefined, "não aparece na mochila");
  assert.deepEqual(await container.bag.pcInbox("u1"), { "rare-candy": 2 });
  await saveSession(session);
  assert.deepEqual(await container.bag.pcInbox("u1"), {});
  const reopened = (await openSession(container, "u1", "Leaf", null)) as Session;
  assert.equal(reopened.state.pcItems?.["rare-candy"], 2);
  // Poké Balls não vão para o PC (só o bolso de Itens): passaria de 999, fica de fora com o aviso
  await container.bag.add("u1", "ultra-ball", 999);
  assert.equal(await giveBotItem(container, "u1", "ultra-ball", 3), "full");
  assert.equal((await container.bag.get("u1"))["ultra-ball"], 999);
});

test("PC: o HALL OF FAME aparece depois do Hall da Fama e mostra os times guardados do mais novo para o mais velho (hall_of_fame.c:758-935)", async () => {
  const { session } = await setup();
  session.state.script = { stack: [], pause: { kind: "pc" } };
  assert.doesNotMatch(json(await buildScreen(session)), /:pchof:0"/, "sem FLAG_SYS_GAME_CLEAR não tem HALL OF FAME (CreatePCMenuWindow)");
  session.state.flags.push("FLAG_SYS_GAME_CLEAR");
  const mon = (species: number, nickname: string, level: number) => ({ species, nickname, level, personality: 1, otId: 0x10000 + 54321, gender: "male" as const });
  session.state.hallOfFame = [
    { at: "2026-01-01T00:00:00.000Z", playMs: 1, mons: [mon(6, "CHAMA", 60)] },
    { at: "2026-02-01T00:00:00.000Z", playMs: 2, mons: [mon(9, "BOLHA", 62), mon(25, "PIKA", 55)] },
  ];
  session.state.vars.SLIDEDEX_STAT_ENTERED_HOF = 2;
  const main = json(await buildScreen(session));
  assert.match(main, /"label":"Hall da Fama"/);
  assert.match(main, /:pchof:0"/);
  const newest = json(await buildScreen(session, { pc: { hof: 0 } }));
  assert.match(newest, /Hall da Fama Nº 2\*\* · time 2 de 2/);
  assert.match(newest, /BOLHA Nv\. 62/);
  assert.match(newest, /PIKA Nv\. 55/);
  assert.match(newest, /"label":"Time anterior"[^}]*:pchof:1"|:pchof:1"[^}]*"label":"Time anterior"/);
  if (hasAssets) assert.match(newest, /"description":"PC"/);
  const oldest = json(await buildScreen(session, { pc: { hof: 1 } }));
  assert.match(oldest, /Hall da Fama Nº 1\*\* · time 1 de 2/);
  assert.match(oldest, /CHAMA Nv\. 60/);
  assert.doesNotMatch(oldest, /Time anterior/, "no time mais velho o próximo passo é sair");
  assert.match(oldest, /"label":"Sair"/);
});

test("Para onde ir: no Game Corner de Celadon são mais de 25 opções, e o Ver mais mostra as que faltam", async () => {
  const { session } = await setup();
  session.state.map = "MAP_CELADON_CITY_GAME_CORNER";
  session.state.player = { x: 10, y: 5, facing: "down", elevation: 3 };
  const values = async (go: number) => {
    const found: string[] = [];
    const visit = (node: { custom_id?: string; options?: { value: string }[]; components?: unknown[] }) => {
      if (node.custom_id === "jg:u1:go") found.push(...node.options!.map((option) => option.value));
      for (const child of node.components ?? []) visit(child as typeof node);
    };
    for (const component of (await buildScreen(session, { more: { go } })).components) visit((component as unknown as { toJSON(): never }).toJSON());
    return found;
  };
  const [first, second] = [await values(0), await values(1)];
  assert.equal(first.length, 25);
  assert.equal(first.at(-1), "mais:1");
  assert.equal(second.at(-1), "mais:0");
  const all = (await visibleRoutes(session)).map((route) => route.destination.key).filter((key) => !key.startsWith("e:"));
  assert.ok(all.length > 25, "o salão passa do limite do select");
  assert.deepEqual([...first.slice(0, -1), ...second.slice(0, -1)], all);
});
