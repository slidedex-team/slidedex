import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { GuildSettingsRepository } from "../../db/repositories/GuildSettingsRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { battleAction, withBattleLock } from "../../modules/battle/BattleService.js";
import { putSighting, resetSightings } from "../../modules/sighting/service.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { movePc } from "../../modules/campaign/pcMoves.js";
import { newGame, type CampaignState } from "../../modules/campaign/state.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRenderer } from "../../modules/sprites/SpriteRenderer.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { bagGiveButton } from "../bag/bag.js";
import { mailButton } from "../bag/mail.js";
import { learnButton, useButton } from "../bag/use.js";
import { playButton } from "../game/play.js";
import { heldItemButton, partyActionButton } from "../pokemon/party.js";
import { openChallenge } from "../battle/challenge.js";
import { multiBattleButton } from "../battle/colosseum.js";
import { startScript } from "../../modules/campaign/script.js";
import { mapEntry } from "../../modules/campaign/engine.js";
import { openSession, saveSession, useRepel } from "../../modules/campaign/service.js";
import { chatWildButton, chatWildIn, resumeChatWilds } from "../../modules/chat/wild.js";
import { openTradeInvite, tradeButton } from "./trade.js";

/**
 * Duas ações ao mesmo tempo (dois aparelhos, duas telas, dois jogadores) não duplicam nem perdem Pokémon e itens.
 * Cada teste conta o que existe antes e depois, nos dois lados.
 */

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);

type Card = { components: { toJSON(): unknown }[] };
const json = (payload: Card) => JSON.stringify(payload.components.map((component) => component.toJSON()));

async function setup(users: string[]) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text, sprites, spriteRenderer: new SpriteRenderer({ scale: 3 }), guildSettings: new GuildSettingsRepository(db), trainers, pokemon, bag, game, campaigns, rooms: new RoomRepository(db), battles: new BattleRepository(db), teamBattles: new TeamBattleRepository(db), pokedex: new PokedexRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, logger: { info() {}, warn() {}, error() {} } } as unknown as Container;
  let seed = 1;
  for (const [index, userId] of users.entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    for (const species of [16, 19, 21]) await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false, heldItem: null }, seededRng(seed++)), null);
    await campaigns.save(userId, newGame());
  }
  return container;
}

let messages = 0;
/** Um clique numa mensagem só dele (duas telas abertas são duas mensagens: o clique duplo da mesma mensagem é barrado antes). */
function click(userId: string, options: { values?: string[]; fields?: Record<string, string>; expired?: boolean } = {}) {
  const screens: string[] = [];
  const interaction = {
    user: { id: userId, username: userId },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m" + ++messages, components: [], attachments: new Map() },
    deferred: false,
    replied: false,
    values: options.values ?? [],
    fields: { getTextInputValue: (id: string) => options.fields?.[id] ?? "" },
    isButton: () => !options.values && !options.fields,
    isStringSelectMenu: () => Boolean(options.values),
    isModalSubmit: () => Boolean(options.fields),
    async update(payload: Card) {
      this.replied = true;
      screens.push(json(payload));
    },
    async deferUpdate() {
      if (options.expired) throw Object.assign(new Error("Unknown interaction"), { code: 10062 });
      this.deferred = true;
    },
    async editReply(payload: Card) {
      screens.push(json(payload));
      return { id: this.message.id };
    },
    async reply(payload: Card) {
      this.replied = true;
      screens.push(json(payload));
    },
    async followUp(payload: Card) {
      screens.push(json(payload));
    },
  };
  return { interaction: interaction as never, screens };
}

/** Uma troca aberta entre os dois, cada um já com o primeiro da equipe escolhido. */
async function openTrade(container: Container, a: string, b: string) {
  const opened = await openTradeInvite(container, ".", { userId: a, name: a }, { userId: b, name: b });
  assert.ok("payload" in opened, JSON.stringify(opened));
  const id = /"custom_id":"troca:([0-9a-f]+):accept"/.exec(json(opened.payload))![1]!;
  const screens: string[] = [];
  const run = async (userId: string, args: string[], values?: string[]) => {
    const fake = click(userId, values ? { values } : {});
    await tradeButton.execute(fake.interaction, [id, ...args], container);
    screens.push(...fake.screens);
    return fake.screens.at(-1) ?? "";
  };
  await run(b, ["accept"]);
  const [mine] = await container.pokemon.party(a);
  const [theirs] = await container.pokemon.party(b);
  await run(a, ["pick", "0"], [String(mine!.id)]);
  await run(b, ["pick", "1"], [String(theirs!.id)]);
  /** O Confirmar como está na última tela (com o que o botão leva). */
  const confirm = () => /"custom_id":"troca:[0-9a-f]+:(ok[^"]*)"/.exec(screens.at(-1)!)![1]!.split(":");
  return { run, confirm, mine: mine!, theirs: theirs! };
}

async function everything(container: Container, users: string[], item: string) {
  let bag = 0;
  let held = 0;
  let mons = 0;
  for (const userId of users) {
    bag += (await container.bag.get(userId))[item] ?? 0;
    const all = (await container.pokemon.page(userId, 0, 100)).items;
    mons += all.length;
    held += all.filter((owned) => owned.data.heldItem === item).length;
    const slots = all.flatMap((owned) => owned.partySlot ?? []).sort();
    assert.deepEqual(slots, slots.map((_, index) => index), "as vagas da equipe de " + userId + " ficam em ordem e sem repetir");
  }
  return { items: bag + held, mons };
}

test("item segurado: tirar em duas telas ao mesmo tempo devolve um item só", async () => {
  const container = await setup(["h1"]);
  const [mon] = await container.pokemon.party("h1");
  await container.pokemon.update(mon!.id, { heldItem: "leftovers" });
  await Promise.all([1, 2].map(() => heldItemButton.execute(click("h1").interaction, ["h1", String(mon!.id), "take"], container)));
  assert.deepEqual(await container.bag.get("h1"), { leftovers: 1 });
  assert.equal((await container.pokemon.findById(mon!.id))!.data.heldItem, null);
});

test("item segurado: dar dois itens ao mesmo Pokémon ao mesmo tempo não perde nenhum", async () => {
  const container = await setup(["h2"]);
  const [mon] = await container.pokemon.party("h2");
  await container.bag.add("h2", "leftovers", 1);
  await container.bag.add("h2", "metal-coat", 1);
  await Promise.all([
    bagGiveButton.execute(click("h2").interaction, ["h2", "leftovers", "to", String(mon!.id)], container),
    heldItemButton.execute(click("h2").interaction, ["h2", String(mon!.id), "give", "items", "0", "metal-coat"], container),
  ]);
  assert.equal((await everything(container, ["h2"], "leftovers")).items, 1);
  assert.equal((await everything(container, ["h2"], "metal-coat")).items, 1);
});

test("item segurado e Rare Candy ao mesmo tempo: o item não volta para quem já o devolveu", async () => {
  const container = await setup(["h3"]);
  const [mon] = await container.pokemon.party("h3");
  await container.pokemon.update(mon!.id, { heldItem: "leftovers" });
  await container.bag.add("h3", "rare-candy", 2);
  await Promise.all([
    useButton.execute(click("h3").interaction, ["h3", "rare-candy", "0"], container),
    heldItemButton.execute(click("h3").interaction, ["h3", String(mon!.id), "take"], container),
    useButton.execute(click("h3").interaction, ["h3", "rare-candy", "0"], container),
  ]);
  assert.equal((await everything(container, ["h3"], "leftovers")).items, 1);
  const used = 2 - ((await container.bag.get("h3"))["rare-candy"] ?? 0);
  assert.equal((await container.pokemon.findById(mon!.id))!.data.level, 10 + used, "cada Rare Candy gasta vale um nível");
});

test("carta: mandar para o PC em duas telas ao mesmo tempo guarda uma carta só", async () => {
  const container = await setup(["h4"]);
  const [mon] = await container.pokemon.party("h4");
  await container.pokemon.update(mon!.id, { heldItem: "orange-mail" });
  const state = newGame();
  state.mail = { held: { [String(mon!.id)]: { item: "orange-mail", words: ["Oi", "", "", "", "", "", "", "", ""], author: "h4", species: 16 } } };
  await container.campaigns.save("h4", state);
  await Promise.all([1, 2].map(() => mailButton.execute(click("h4").interaction, ["h4", "topc", String(mon!.id)], container)));
  assert.equal((await container.campaigns.get("h4"))!.state.mail?.box?.length, 1);
});

test("troca e tirar o item ao mesmo tempo: o item fica num lugar só", async () => {
  const container = await setup(["i1", "i2"]);
  const [mon] = await container.pokemon.party("i1");
  await container.pokemon.update(mon!.id, { heldItem: "leftovers" });
  const { run, confirm } = await openTrade(container, "i1", "i2");
  const ok = confirm();
  await run("i1", ok);
  await Promise.all([run("i2", ok), heldItemButton.execute(click("i1").interaction, ["i1", String(mon!.id), "take"], container)]);
  assert.deepEqual(await everything(container, ["i1", "i2"], "leftovers"), { items: 1, mons: 6 });
});

test("troca e guardar o Pokémon no PC ao mesmo tempo: ninguém some da equipe nem fica com dois donos", async () => {
  const container = await setup(["p1", "p2"]);
  const { run, confirm, mine } = await openTrade(container, "p1", "p2");
  const ok = confirm();
  await run("p1", ok);
  await Promise.all([
    run("p2", ok),
    withCampaignLock("p1", async () => {
      const state = (await container.campaigns.get("p1"))!.state;
      await movePc(container, "p1", state, { party: 0 }, { box: 0, slot: 0 });
      await container.campaigns.save("p1", state);
    }),
  ]);
  assert.equal((await everything(container, ["p1", "p2"], "leftovers")).mons, 6);
  const traded = (await container.pokemon.findById(mine.id))!.ownerId === "p2";
  const [party, other] = [await container.pokemon.party("p1"), await container.pokemon.party("p2")];
  assert.equal(other.length, 3);
  // guardou antes: a troca não vale e a equipe fica com 2; trocou antes: quem foi para o PC é o que chegou
  assert.equal(party.length, 2);
  assert.equal(other.some((owned) => owned.id === mine.id), traded);
});

test("troca e mudar a ordem da equipe ao mesmo tempo: quem chegou não cai no PC", async () => {
  const container = await setup(["o1", "o2"]);
  const { run, confirm } = await openTrade(container, "o1", "o2");
  const ok = confirm();
  const [, second, third] = await container.pokemon.party("o1");
  await run("o1", ok);
  await Promise.all([run("o2", ok), partyActionButton.execute(click("o1", { values: [String(third!.id)] }).interaction, ["o1", String(second!.id), "swap"], container)]);
  assert.equal((await container.pokemon.party("o1")).length, 3);
  assert.equal((await container.pokemon.party("o2")).length, 3);
  await everything(container, ["o1", "o2"], "leftovers");
});

test("troca: a oferta trocada depois do Confirmar não passa pela tela antiga", async () => {
  const container = await setup(["s1", "s2"]);
  const { run, confirm, mine, theirs } = await openTrade(container, "s1", "s2");
  const old = confirm();
  const other = (await container.pokemon.party("s2"))[2]!;
  await run("s2", ["pick", "1"], [String(other.id)]);
  await run("s2", confirm());
  // o clique de s1 saiu da tela em que a oferta ainda era a primeira
  const shown = await run("s1", old);
  assert.equal((await container.pokemon.findById(mine.id))!.ownerId, "s1");
  assert.equal((await container.pokemon.findById(other.id))!.ownerId, "s2");
  assert.equal((await container.pokemon.findById(theirs.id))!.ownerId, "s2");
  assert.match(shown, /mudou/);
  // com a tela de agora, os dois confirmam e a troca sai
  await run("s1", confirm());
  if ((await container.pokemon.findById(mine.id))!.ownerId === "s1") await run("s2", confirm());
  assert.equal((await container.pokemon.findById(mine.id))!.ownerId, "s2");
  assert.equal((await container.pokemon.findById(other.id))!.ownerId, "s1");
});

test("troca: o item tirado depois que o outro confirmou pede a confirmação de novo", async () => {
  const container = await setup(["t1", "t2"]);
  const [mon] = await container.pokemon.party("t1");
  await container.pokemon.update(mon!.id, { heldItem: "leftovers" });
  const { run, confirm } = await openTrade(container, "t1", "t2");
  const ok = confirm();
  await run("t2", ok);
  await heldItemButton.execute(click("t1").interaction, ["t1", String(mon!.id), "take"], container);
  assert.match(await run("t1", ok), /mudou/);
  assert.equal((await container.pokemon.findById(mon!.id))!.ownerId, "t1");
});

test("troca: escolher outro Pokémon enquanto a troca sai não manda quem ninguém confirmou", async () => {
  const container = await setup(["q1", "q2"]);
  const { run, confirm } = await openTrade(container, "q1", "q2");
  const ok = confirm();
  const other = (await container.pokemon.party("q1"))[2]!;
  await run("q2", ok);
  await Promise.all([run("q1", ["pick", "0"], [String(other.id)]), run("q1", ok)]);
  assert.equal((await container.pokemon.findById(other.id))!.ownerId, "q1");
  assert.equal((await everything(container, ["q1", "q2"], "leftovers")).mons, 6);
});

test("troca com carta: se o bot cai antes do fim, ou a troca toda vale ou nada mudou", async () => {
  const container = await setup(["c1", "c2"]);
  const [mon] = await container.pokemon.party("c1");
  await container.pokemon.update(mon!.id, { heldItem: "orange-mail" });
  const state = newGame();
  const letter = { item: "orange-mail", words: ["Oi", "", "", "", "", "", "", "", ""], author: "c1", species: 16 };
  state.mail = { held: { [String(mon!.id)]: letter } };
  await container.campaigns.save("c1", state);
  const { run, confirm } = await openTrade(container, "c1", "c2");
  const ok = confirm();
  await run("c1", ok);
  const campaigns = container.campaigns;
  const save = campaigns.save.bind(campaigns);
  campaigns.save = async (userId: string, next: CampaignState, message?: { channelId: string; messageId: string }) => {
    if (userId === "c2") throw new Error("o bot caiu");
    return save(userId, next, message);
  };
  await run("c2", ok).catch(() => undefined);
  campaigns.save = save;
  const owner = (await container.pokemon.findById(mon!.id))!.ownerId;
  assert.deepEqual((await campaigns.get(owner))!.state.mail?.held?.[String(mon!.id)], letter, "a carta está com o dono do Pokémon (" + owner + ")");
});

test("apelido: a janela aberta de um Pokémon já trocado não muda o nome do Pokémon do outro", async () => {
  const container = await setup(["n1", "n2"]);
  const [mon] = await container.pokemon.party("n1");
  const state = newGame();
  state.script = { stack: [], pause: { kind: "nickname", pokemonId: mon!.id, ask: true } };
  await container.campaigns.save("n1", state);
  const { run, confirm } = await openTrade(container, "n1", "n2");
  const ok = confirm();
  await run("n1", ok);
  await run("n2", ok);
  assert.equal((await container.pokemon.findById(mon!.id))!.ownerId, "n2");
  await playButton.modal!(click("n1", { fields: { name: "Roubado" } }).interaction, ["n1", "nickset"], container);
  assert.equal((await container.pokemon.findById(mon!.id))!.data.nickname, null);
});

test("TM: jogada fora com a escolha do golpe aberta, ela não ensina de graça no segundo clique", async () => {
  const container = await setup(["m1"]);
  const [mon] = await container.pokemon.party("m1");
  await container.pokemon.update(mon!.id, { species: 25, moves: ["thunder-shock", "growl", "tail-whip", "quick-attack"].map((move) => ({ move, pp: 10, ppUps: 0 })) });
  await container.bag.add("m1", "tm24", 1);
  await useButton.execute(click("m1").interaction, ["m1", "tm24", "0"], container);
  assert.ok(await container.bag.take("m1", "tm24", 1));
  for (let time = 0; time < 2; time++) await learnButton.execute(click("m1").interaction, ["m1", String(mon!.id), "0"], container);
  assert.ok(!(await container.pokemon.findById(mon!.id))!.data.moves.some((slot) => slot.move === "thunderbolt"));
});

test("batalha: a jogada feita antes de a mensagem da batalha ser guardada não volta atrás", async () => {
  resetSightings();
  const container = await setup(["r1"]);
  await container.bag.add("r1", "master-ball", 2);
  const state = newGame();
  state.map = "MAP_ROUTE1";
  await container.campaigns.save("r1", state);
  const pokemon = createPokemon(data, { species: 143, level: 5, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(3));
  putSighting({ id: "s9", guildId: "g9", pokemon: { ...pokemon, hp: 10 }, maxHp: 30, map: "MAP_ROUTE1", place: "Route 1", start: Date.now(), end: Date.now() + 3_600_000, state: "active", damage: {} });
  const fake = click("r1");
  const interaction = fake.interaction as unknown as { guildId: string; editReply(payload: Card): Promise<{ id: string }> };
  interaction.guildId = "g9";
  const editReply = interaction.editReply.bind(interaction);
  interaction.editReply = async (payload) => {
    // a tela já apareceu (no outro aparelho) e a bola é jogada antes de o Discord responder com o id da mensagem
    if (await container.battles.get("r1")) await withBattleLock("r1", () => battleAction(container, "r1", { kind: "item", item: "master-ball" }));
    return editReply(payload);
  };
  await playButton.execute(fake.interaction, ["r1", "sight"], container);
  assert.equal((await container.pokemon.page("r1", 0, 50)).items.filter((owned) => owned.data.species === 143).length, 1, "capturado");
  assert.equal(await container.battles.get("r1"), undefined, "a batalha que acabou não volta");
  resetSightings();
});

/** O próximo save desse jogador não chega ao banco (o bot caiu ali); depois ele volta ao normal. */
function crashOnSave(container: Container): void {
  const { campaigns } = container;
  const save = campaigns.save;
  campaigns.save = async () => {
    campaigns.save = save;
    throw new Error("o bot caiu");
  };
}

for (const [screen, bag, stored] of [["withdraw", 0, 1], ["deposit", 1, 0]] as const) {
  test("PC de itens (" + screen + "): o bot cai antes do save e o item não se perde nem duplica", async () => {
    const container = await setup(["w1"]);
    const state = newGame();
    state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
    state.pcItems = stored ? { potion: 1 } : {};
    if (bag) await container.bag.add("w1", "potion", 1);
    await container.campaigns.save("w1", state);
    crashOnSave(container);
    await playButton.execute(click("w1").interaction, ["w1", "pcq", screen, "potion", "1"], container).catch(() => undefined);
    const inPc = (await container.campaigns.get("w1"))!.state.pcItems?.potion ?? 0;
    assert.equal(((await container.bag.get("w1")).potion ?? 0) + inPc, 1);
  });
}

for (const [action, where, method] of [["buyq", "bag", "add"], ["sellq", "trainers", "earn"]] as const) {
  test("Poké Mart (" + action + "): o bot cai no meio e o dinheiro e o item não se perdem", async () => {
    const container = await setup(["k1"]);
    const state = newGame();
    state.script = { stack: [], pause: { kind: "mart", items: ["ITEM_POTION"] } };
    await container.campaigns.save("k1", state);
    await container.trainers.setMoney("k1", 3000);
    if (action === "sellq") await container.bag.add("k1", "potion", 1);
    const before = (await container.bag.get("k1")).potion ?? 0;
    const holder = container[where] as unknown as Record<string, unknown>;
    const original = holder[method];
    holder[method] = async () => {
      throw new Error("o bot caiu");
    };
    await playButton.execute(click("k1").interaction, ["k1", action, "potion", "1"], container).catch(() => undefined);
    holder[method] = original;
    assert.equal((await container.trainers.find("k1"))!.money, 3000);
    assert.equal((await container.bag.get("k1")).potion ?? 0, before);
  });
}

test("Repel: o bot cai ao usar e ele não é gasto sem fazer efeito", async () => {
  const container = await setup(["k2"]);
  await container.bag.add("k2", "repel", 1);
  crashOnSave(container);
  await useRepel(container, "k2", "repel").catch(() => undefined);
  assert.equal((await container.bag.get("k2")).repel, 1);
});

test("caixa de correio: o bot cai ao mandar a carta para a mochila e o papel não duplica", async () => {
  const container = await setup(["w2"]);
  const state = newGame();
  state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  state.mail = { box: [{ item: "orange-mail", words: ["Oi", "", "", "", "", "", "", "", ""], author: "w2", species: 16 }] };
  await container.campaigns.save("w2", state);
  crashOnSave(container);
  await playButton.execute(click("w2").interaction, ["w2", "pcmailbag", "0"], container).catch(() => undefined);
  const box = (await container.campaigns.get("w2"))!.state.mail?.box?.length ?? 0;
  assert.equal(((await container.bag.get("w2"))["orange-mail"] ?? 0) + box, 1);
});

test("Day-Care: o bot cai ao entregar o ovo e o senhor não entrega dois", async () => {
  const container = await setup(["w3"]);
  const make = (gender: "male" | "female") => createPokemon(data, { species: 4, level: 20, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null, gender }, seededRng(5));
  const parents = [await container.game.addPokemon("w3", make("male"), null), await container.game.addPokemon("w3", make("female"), null)];
  const ids = parents.map(({ owned }) => owned.id);
  await container.pokemon.setPartyOrder("w3", (await container.pokemon.party("w3")).map((owned) => owned.id).filter((id) => !ids.includes(id)));
  const session = await openSession(container, "w3", "w3", null);
  assert.ok(!("error" in session));
  session.state.map = "MAP_FOUR_ISLAND";
  session.state.eggDaycare = { mons: ids.map((pokemonId) => ({ pokemonId, steps: 0 })), compatibility: 50, offspring: 1234, counter: 0 };
  session.state.flags.push("FLAG_PENDING_DAYCARE_EGG");
  await startScript(session.host, "FourIsland_EventScript_DaycareMan", mapEntry);
  assert.equal(session.state.script?.pause?.kind, "yesno");
  await saveSession(session);
  crashOnSave(container);
  await playButton.execute(click("w3").interaction, ["w3", "ans", "1"], container).catch(() => undefined);
  // ao ligar de novo, a pergunta ainda está lá e ele responde outra vez
  if ((await container.campaigns.get("w3"))!.state.script?.pause?.kind === "yesno") await playButton.execute(click("w3").interaction, ["w3", "ans", "1"], container);
  assert.equal((await container.pokemon.page("w3", 0, 50)).items.filter((owned) => owned.data.isEgg).length, 1);
});

test("Colosseum: quem fica pronto ou sai antes de a mensagem da sala ser guardada não volta atrás", async () => {
  const container = await setup(["l1", "l2"]);
  const open = async (verb: string) => {
    const source = click("l1").interaction as unknown as { channelId: string; guildId: string; reply(payload: Card): Promise<unknown>; client: unknown };
    source.guildId = "g";
    source.client = { channels: { cache: new Map(), fetch: async () => null }, users: { cache: new Map(), fetch: async () => undefined } };
    source.reply = async (payload) => {
      // a sala já apareceu para o outro jogador, que clica antes de o Discord responder com o id da mensagem
      const id = /"custom_id":"mb:([0-9a-f]+):/.exec(json(payload))![1]!;
      const other = click("l2").interaction as unknown as { client: unknown; message: { flags: unknown } };
      other.client = source.client;
      other.message.flags = { has: () => false };
      await multiBattleButton.execute(other as never, [id, verb], container);
      return { resource: { message: { id: "sala" } } };
    };
    return openChallenge(container, source as never, "l1", "l2");
  };
  const opened = await open("pick");
  assert.ok("row" in opened, JSON.stringify(opened));
  const room = await container.teamBattles.get(opened.row.id);
  assert.equal(room?.players.find((player) => player.userId === "l2")?.picks.length, 3, "o pronto dele continua valendo");
  assert.equal(room?.messageId, "sala");
  await container.teamBattles.delete(opened.row.id);
  await open("leave");
  assert.equal(await container.teamBattles.findByUser("l2"), undefined, "a sala cancelada não volta e não prende ninguém");
});

test("selvagem do chat: o bot cai ao levar o Pokémon para o jogo de quem clicou e ele não some", async () => {
  const container = await setup(["x1"]);
  const state = newGame();
  state.map = "MAP_ROUTE1";
  await container.campaigns.save("x1", state);
  const now = Date.now();
  await container.rooms!.save("chat-wild", "cx", { id: "a", guildId: "g", channelId: "cx", dex: 16, min: 2, expiresAt: now + 600_000, messageId: "m" }, now + 600_000);
  await resumeChatWilds({ channels: { fetch: async () => null } } as never, container);
  const fake = click("x1").interaction as unknown as { client: unknown };
  fake.client = { channels: { cache: new Map(), fetch: async () => null }, users: { cache: new Map(), fetch: async () => undefined } };
  crashOnSave(container);
  await chatWildButton.execute(fake as never, ["cx", "a"], container).catch(() => undefined);
  const arrival = (await container.campaigns.get("x1"))!.state.travel?.arrival;
  const waiting = await container.rooms!.get("chat-wild", "cx");
  assert.ok((waiting && chatWildIn("cx")) || arrival?.kind === "encounter", "ele está no chat ou no jogo de quem clicou");
});

test("PC de itens: o clique que venceu no Discord não deixa o item na mochila e no PC", async () => {
  const container = await setup(["v1"]);
  const state = newGame();
  state.script = { stack: [], pause: { kind: "pc", where: "bedroom" } };
  state.pcItems = { potion: 1 };
  await container.campaigns.save("v1", state);
  await playButton.execute(click("v1", { expired: true }).interaction, ["v1", "pcq", "withdraw", "potion", "1"], container).catch(() => undefined);
  const stored = (await container.campaigns.get("v1"))!.state.pcItems?.potion ?? 0;
  assert.equal(((await container.bag.get("v1")).potion ?? 0) + stored, 1);
});
