import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { mapEntry } from "../campaign/engine.js";
import { objectVisible, runSilently, startScript, type PartyMember, type ScriptHost } from "../campaign/script.js";
import type { Session } from "../campaign/service.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { GameData } from "../gamedata/GameData.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { checkGiftText, parseItemReward, parsePokemonReward } from "./admin.js";
import { eventPokemon, mysteryGiftHost } from "./host.js";
import { homeScreen, MG_TEXT, mysteryGiftAction, nextGift } from "./player.js";
import { composeMysteryGiftMenu, composeWonderCard, composeWonderNews, MENU_OPTIONS, newsScrollEnd, wrapWonderText } from "./render.js";
import { MysteryGiftRepository } from "./repository.js";
import { mysteryGiftEnabled, NEWS_REWARD, savedCardId, saveWonderCard, saveWonderNews } from "./script.js";
import type { MysteryGift } from "./types.js";

const data = await GameData.load();
const sprites = await SpriteRepository.load();
const world = loadWorld();
const PLAYER = "200000000000000002";

type Raw = { type: number; custom_id?: string; label?: string; components?: Raw[] };
function labels(payload: { components: unknown[] }): string[] {
  const out: string[] = [];
  const walk = (node: Raw) => {
    if (node.type === 2 || node.type === 3) out.push(node.label ?? node.custom_id ?? "");
    for (const child of node.components ?? []) walk(child);
  };
  for (const component of payload.components) walk((component as { toJSON(): Raw }).toJSON());
  return out;
}
function texts(payload: { components: unknown[] }): string {
  return JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
}

function count(image: { width: number; data: Uint8Array }, color: readonly number[], area: { x: number; y: number; width: number; height: number }): number {
  let total = 0;
  for (let y = area.y; y < area.y + area.height; y++) {
    for (let x = area.x; x < area.x + area.width; x++) {
      const at = (y * image.width + x) * 4;
      if (image.data[at] === color[0] && image.data[at + 1] === color[1] && image.data[at + 2] === color[2]) total++;
    }
  }
  return total;
}
const WHITE = [255, 255, 255];
const DARK_GRAY = [98, 98, 98];

async function setup() {
  const db = await openDatabase("file::memory:");
  const repo = new MysteryGiftRepository(db);
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  await game.register(PLAYER, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const container = { gameData: data, sprites, trainers, pokemon, bag, game, mysteryGifts: repo, campaigns: { save: async () => {} } } as unknown as Container;
  return { repo, container };
}

async function publish(repo: MysteryGiftRepository, gift: Partial<MysteryGift> & Pick<MysteryGift, "kind" | "title">, now = Date.now()): Promise<MysteryGift> {
  const created = await repo.create({ kind: gift.kind, title: gift.title, body: gift.body ?? "Texto", createdBy: "dono", validDays: gift.validDays ?? null }, now);
  return (await repo.update(created.id, { reward: gift.reward ?? null, status: "active", publishedAt: new Date(now) }))!;
}

function fieldHost(container: Container, party: PartyMember[] = []) {
  const given: [string, number][] = [];
  const state = newGame();
  const host: ScriptHost = {
    world,
    state,
    playerName: "Red",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => data.item(constant.replace(/^ITEM_/, "").toLowerCase().replace(/_/g, "-"))?.displayName ?? constant,
    speciesDex: () => undefined,
    speciesName: (dex) => data.species(dex)?.displayName ?? "?",
    addItem: async (constant, quantity) => (given.push([constant, quantity]), true),
    removeItem: async () => true,
    hasItem: async () => false,
    giveMon: async () => undefined,
    heal: async () => {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 0,
    spendMoney: async () => true,
    party: async () => party,
    tradeMon: async () => {},
  };
  const mg = mysteryGiftHost(container, PLAYER, null);
  if (mg) host.mysteryGift = mg;
  return { host, given };
}

test("Wonder Card: o fundo de graphics/wonder_card, o título branco no cabeçalho, o texto cinza e o ícone do Pokémon", async () => {
  const icon = sprites.iconPath(sprites.find("151")!);
  const view = { background: 2, title: "MEW DO EVENTO", subtitle: "SlideDex", idNumber: 7, body: ["Um Mew espera por você."], footer: ["Prêmio: Mew Nv. 10", "Retire no 2º andar do Centro Pokémon."] as [string, string] };
  const card = await composeWonderCard({ ...view, icon: icon! });
  assert.deepEqual([card.width, card.height], [240, 160]);
  assert.ok(count(card, WHITE, { x: 8, y: 9, width: 150, height: 14 }) > 40, "título branco (sTextColorTable[1])");
  assert.ok(count(card, DARK_GRAY, { x: 8, y: 48, width: 224, height: 16 }) > 40, "texto do cartão cinza-escuro");
  assert.ok(count(card, DARK_GRAY, { x: 8, y: 119, width: 224, height: 30 }) > 80, "as 2 linhas do rodapé");
  const blank = await composeWonderCard(view);
  const iconChanged = [...Array(32 * 32).keys()].some((i) => {
    const at = ((4 + Math.floor(i / 32)) * 240 + 204 + (i % 32)) * 4;
    return card.data[at] !== blank.data[at] || card.data[at + 1] !== blank.data[at + 1];
  });
  assert.ok(iconChanged, "ícone em 220,20");
  const other = await composeWonderCard({ ...view, background: 3 });
  assert.notDeepEqual(other.data.subarray(0, 240 * 4 * 8), blank.data.subarray(0, 240 * 4 * 8), "cada bgType tem a sua paleta");
});

test("Menu do Mystery Gift: o xadrez, o cabeçalho e só WONDER CARDS e WONDER NEWS (sem o EXIT)", async () => {
  assert.deepEqual([...MENU_OPTIONS], ["WONDER CARDS", "WONDER NEWS"]);
  const first = await composeMysteryGiftMenu(0);
  const second = await composeMysteryGiftMenu(1);
  assert.ok(count(first, WHITE, { x: 0, y: 0, width: 100, height: 16 }) > 30, "MYSTERY GIFT em branco");
  assert.notDeepEqual(first.data, second.data, "o cursor anda");
  assert.equal(count(first, DARK_GRAY, { x: 0, y: 72, width: 240, height: 88 }), 0, "nada depois da 2ª opção");
});

test("Wonder News: o título centrado, 8 linhas à mostra e as setas para rolar até a 10ª", async () => {
  const lines = Array.from({ length: 10 }, (_, i) => "Linha " + (i + 1));
  assert.equal(newsScrollEnd(lines.length), 2);
  assert.equal(newsScrollEnd(8), 0);
  const top = await composeWonderNews({ background: 0, title: "NOTÍCIAS", body: lines });
  const bottom = await composeWonderNews({ background: 0, title: "NOTÍCIAS", body: lines, scroll: 2 });
  const short = await composeWonderNews({ background: 0, title: "NOTÍCIAS", body: lines.slice(0, 8) });
  assert.ok(count(top, WHITE, { x: 8, y: 6, width: 224, height: 14 }) > 20);
  assert.notDeepEqual(top.data, bottom.data, "rolou 32 pixels");
  assert.ok(count(top, DARK_GRAY, { x: 8, y: 150, width: 224, height: 10 }) === 0, "a 9ª linha fica escondida pelo WIN0");
  assert.notDeepEqual(top.data.subarray(152 * 240 * 4 - 240 * 4 * 8), short.data.subarray(152 * 240 * 4 - 240 * 4 * 8), "seta de descer só quando há mais");
});

test("Texto do dono: quebra nas linhas do cartão e recusa o que não cabe", async () => {
  const wrapped = await wrapWonderText("Para comemorar o aniversário do servidor, um Mew está esperando por você no Centro Pokémon!", 4);
  assert.equal(wrapped.overflow, false);
  assert.ok(wrapped.lines.length >= 2 && wrapped.lines.every((line) => line.length <= 40));
  const error = (result: Awaited<ReturnType<typeof checkGiftText>>) => ("error" in result ? result.error : "");
  assert.match(error(await checkGiftText("card", { title: "UM TÍTULO MUITO MUITO MUITO COMPRIDO DEMAIS", body: "oi" })), /título/);
  assert.match(error(await checkGiftText("card", { title: "OK", body: "palavra ".repeat(40) })), /4 linhas/);
  assert.match(error(await checkGiftText("news", { title: "OK", body: "x", days: "0" })), /validade/i);
  assert.deepEqual(await checkGiftText("news", { title: " NOTÍCIA ", body: "Linha", days: "7" }), { title: "NOTÍCIA", subtitle: "", body: "Linha", validDays: 7 });
  assert.deepEqual(parseItemReward({ gameData: data }, "rare candy", "5"), { kind: "item", item: "rare-candy", quantity: 5 });
  assert.ok("error" in parseItemReward({ gameData: data }, "nada disso", "1"));
  const mon = parsePokemonReward({ gameData: data }, { species: "mew", level: "10", moves: "Psychic, ancient power", otName: "EVENTO", otId: "" }, 42);
  assert.deepEqual(mon, { kind: "pokemon", species: 151, level: 10, moves: ["psychic", "ancient-power"], otName: "EVENTO", otId: 42 });
  assert.ok("error" in parsePokemonReward({ gameData: data }, { species: "mew", level: "10", moves: "", otName: "NOMEGRANDE", otId: "" }, 1));
  assert.ok("error" in parsePokemonReward({ gameData: data }, { species: "turtwig", level: "5", moves: "", otName: "A", otId: "" }, 1));
});

test("Pokémon de evento: OT ID, golpes fixos e o encontro fatídico", () => {
  const mon = eventPokemon(data, { kind: "pokemon", species: 151, level: 10, moves: ["psychic", "ancient-power"], otName: "EVENTO", otId: 12345 });
  assert.equal(mon.otId, 12345);
  assert.deepEqual(mon.moves.map((slot) => slot.move), ["psychic", "ancient-power"]);
  assert.equal(mon.metLocation, "Presente");
  assert.equal(mon.level, 10);
});

test("Distribuições: só as publicadas e no prazo; cada jogador recebe a mais antiga que ainda não tem", async () => {
  const { repo } = await setup();
  const day = 24 * 60 * 60 * 1000;
  assert.deepEqual(await nextGift(repo, PLAYER, "card"), { kind: "nothing" });
  await repo.create({ kind: "card", title: "RASCUNHO", createdBy: "dono" });
  const old = await publish(repo, { kind: "card", title: "VELHO", validDays: 1, reward: { kind: "item", item: "potion", quantity: 1 } }, Date.now() - 2 * day);
  const first = await publish(repo, { kind: "card", title: "PRIMEIRO", reward: { kind: "item", item: "rare-candy", quantity: 1 } }, Date.now() - day);
  const second = await publish(repo, { kind: "card", title: "SEGUNDO", reward: { kind: "item", item: "nugget", quantity: 1 } });
  assert.ok(old);
  assert.equal(((await nextGift(repo, PLAYER, "card")) as { gift: MysteryGift }).gift.id, first.id);
  await repo.receive(PLAYER, first.id);
  assert.equal(((await nextGift(repo, PLAYER, "card")) as { gift: MysteryGift }).gift.id, second.id);
  await repo.receive(PLAYER, second.id);
  assert.equal((await nextGift(repo, PLAYER, "card")).kind, "already");
  assert.equal(await repo.markDelivered(PLAYER, first.id), true);
  assert.equal(await repo.markDelivered(PLAYER, first.id), false, "o prêmio sai uma vez só");
  assert.deepEqual(await repo.stats(first.id), { received: 1, delivered: 1 });
});

test("Entregador do Centro Pokémon: aparece com o cartão guardado, dá o item uma vez e depois só agradece", async () => {
  const { repo, container } = await setup();
  const gift = await publish(repo, { kind: "card", title: "DOCES", reward: { kind: "item", item: "rare-candy", quantity: 3 } });
  const { host, given } = fieldHost(container);
  host.state.map = "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F";
  const man = world.maps[host.state.map]!.objects.find((object) => object.gfx === "OBJ_EVENT_GFX_MG_DELIVERYMAN")!;
  await runSilently(host, "CableClub_OnTransition", mapEntry);
  assert.equal(objectVisible(host.state, man), false, "sem cartão o entregador não está lá");
  saveWonderCard(host.state, gift.id);
  await runSilently(host, "CableClub_OnTransition", mapEntry);
  assert.equal(objectVisible(host.state, man), true, "ValidateSavedWonderCard");
  host.state.vars.VAR_LAST_TALKED = man.id;
  await startScript(host, "CableClub_EventScript_MysteryGiftMan", mapEntry);
  assert.deepEqual(given, [["ITEM_RARE_CANDY", 3]]);
  const said = host.state.frames.map((frame) => frame.text).join("\n");
  assert.match(said, /sistema Mystery Gift/);
  assert.match(said, /Você deve ser Red/);
  assert.match(said, /3 Rare Candy/);
  assert.equal(host.state.script, undefined);
  host.state.frames = [];
  await startScript(host, "CableClub_EventScript_MysteryGiftMan", mapEntry);
  assert.deepEqual(given, [["ITEM_RARE_CANDY", 3]], "uma vez por cartão");
  assert.match(host.state.frames.map((frame) => frame.text).join("\n"), /Obrigado por usar o sistema Mystery Gift/);
});

test("Entregador: o Pokémon de evento espera vaga na equipe e vem com o OT do evento", async () => {
  const { repo, container } = await setup();
  const gift = await publish(repo, { kind: "card", title: "MEW", reward: { kind: "pokemon", species: 151, level: 10, moves: ["psychic"], otName: "EVENTO", otId: 2025 } });
  const full = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, dex: 16, level: 5 }));
  const { host } = fieldHost(container, full);
  host.state.map = "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F";
  saveWonderCard(host.state, gift.id);
  await startScript(host, "CableClub_EventScript_MysteryGiftMan", mapEntry);
  assert.match(host.state.frames.map((frame) => frame.text).join("\n"), /equipe está cheia/);
  assert.equal(await repo.delivered(PLAYER, gift.id), false);
  full.length = 1;
  host.state.frames = [];
  await startScript(host, "CableClub_EventScript_MysteryGiftMan", mapEntry);
  assert.match(host.state.frames.map((frame) => frame.text).join("\n"), /presente para você: Mew!/);
  const party = await container.game.party(PLAYER);
  const mew = party.find((owned) => owned.data.species === 151)!;
  assert.equal(mew.data.otId, 2025);
  assert.deepEqual(mew.data.moves.map((slot) => slot.move), ["psychic"]);
  assert.equal(host.state.lastGiven, mew.id);
  assert.equal(await repo.delivered(PLAYER, gift.id), true);
});

test("Wonder News: o homem das notícias de Cerulean dá 4 Berries uma vez por notícia recebida", async () => {
  const { container } = await setup();
  const { host, given } = fieldHost(container);
  host.state.map = "MAP_CERULEAN_CITY_HOUSE4";
  host.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await startScript(host, "CeruleanCity_House4_EventScript_WonderNewsBerryMan", mapEntry);
  assert.deepEqual(given, [], "sem notícia");
  saveWonderNews(host.state, 9, () => 0);
  await startScript(host, "CeruleanCity_House4_EventScript_WonderNewsBerryMan", mapEntry);
  assert.deepEqual(given, [["ITEM_RAZZ_BERRY", 4]], "NEWS_REWARD_RECV_BIG: Random() % 15 a partir da Razz");
  await startScript(host, "CeruleanCity_House4_EventScript_WonderNewsBerryMan", mapEntry);
  assert.equal(given.length, 1, "depois só NEWS_REWARD_WAITING");
  assert.equal(NEWS_REWARD.WAITING, 3);
});

test("Mystery Gift no .jogar: abre com a Pokédex, recebe o cartão, não recebe de novo e joga fora com 2 perguntas", async () => {
  const { repo, container } = await setup();
  const state = newGame();
  assert.equal(mysteryGiftEnabled(state), false);
  state.flags.push("FLAG_SYS_POKEDEX_GET");
  assert.equal(mysteryGiftEnabled(state), true);
  const { host } = fieldHost(container);
  host.state = state;
  const session = { container, userId: PLAYER, playerName: "Red", state, host } as unknown as Session;
  const home = await homeScreen(PLAYER);
  assert.deepEqual(labels(home), ["Wonder Cards", "Wonder News", "Voltar"]);
  assert.equal(home.files.length, 1, "o menu do Mystery Gift desenhado");
  assert.ok(!labels(home).some((label) => /Cancelar/i.test(label)));

  assert.match(texts(await mysteryGiftAction(session, "card", undefined)), /Nada foi enviado/);
  const gift = await publish(repo, { kind: "card", title: "DOCES", reward: { kind: "item", item: "rare-candy", quantity: 1 } });
  const received = await mysteryGiftAction(session, "card", undefined);
  assert.match(texts(received), new RegExp(MG_TEXT.cardReceived));
  assert.equal(received.files.length, 1, "o cartão desenhado");
  assert.equal(savedCardId(state), gift.id);
  assert.ok(!state.flags.includes("FLAG_HIDE_MG_DELIVERYMEN"));
  assert.deepEqual(labels(received), ["Receber", "Jogar fora", "Voltar"]);
  assert.match(texts(await mysteryGiftAction(session, "crecv", undefined)), new RegExp(MG_TEXT.alreadyCard));

  const newer = await publish(repo, { kind: "card", title: "OUTRO", reward: { kind: "item", item: "nugget", quantity: 1 } });
  assert.match(texts(await mysteryGiftAction(session, "crecv", undefined)), new RegExp(MG_TEXT.throwAwayForNew));
  assert.match(texts(await mysteryGiftAction(session, "crecv2", undefined)), /ainda não recebeu o presente do cartão/);
  await mysteryGiftAction(session, "crecvok", undefined);
  assert.equal(savedCardId(state), newer.id);

  assert.match(texts(await mysteryGiftAction(session, "ctoss", undefined)), /evento dele não vai acontecer/);
  assert.match(texts(await mysteryGiftAction(session, "ctoss2", undefined)), /Pode jogar fora/);
  assert.match(texts(await mysteryGiftAction(session, "ctossok", undefined)), new RegExp(MG_TEXT.cardTossed));
  assert.equal(savedCardId(state), undefined);
  assert.ok(state.flags.includes("FLAG_HIDE_MG_DELIVERYMEN"));

  await publish(repo, { kind: "news", title: "NOTÍCIA", body: "Bem-vindos!" });
  const news = await mysteryGiftAction(session, "news", undefined);
  assert.match(texts(news), new RegExp(MG_TEXT.newsReceived));
  assert.equal(news.files.length, 1);
  assert.match(texts(await mysteryGiftAction(session, "nrecv", undefined)), new RegExp(MG_TEXT.alreadyNews));
});
