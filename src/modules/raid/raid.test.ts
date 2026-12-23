import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { playButton } from "../../commands/game/play.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { GuildSettingsRepository } from "../../db/repositories/GuildSettingsRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { baseExperience } from "../../domain/battle/index.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { battleAction, battleMenu, expireIfIdle } from "../battle/BattleService.js";
import { newGame } from "../campaign/state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { expMultiplier } from "../events/service.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { RaidHerald } from "./herald.js";
import { growRaid, nextRaidAt, RAID_BARS, RAID_BARS_EACH, RAID_NOTICE_MS, RAID_POOL, RAID_ROOM, raidCrowd, raidLevel, raidPercent, raidPool, raidShares, raidSlot, raidSpecies, type Raid } from "./rules.js";
import { enterRaid, persistRaid, putRaid, raidClaims, raidIn, raidsReady, resetRaids } from "./service.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const HERE = "MAP_ROUTE1";
type Card = { components: { toJSON(): unknown }[] };
const json = (payload: Card | undefined) => JSON.stringify(payload?.components.map((component) => component.toJSON()) ?? null);

beforeEach(() => resetRaids());

async function setup(users: string[], party: { species: number; level: number; moves?: string[] }[] = [{ species: 9, level: 50, moves: ["surf"] }]) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text, sprites, trainers, pokemon, bag, game, campaigns, rooms: new RoomRepository(db), battles: new BattleRepository(db), pokedex: new PokedexRepository(db), guildSettings: new GuildSettingsRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, logger: { info() {}, warn() {}, error() {} } } as unknown as Container;
  for (const [index, userId] of users.entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    for (const [slot, { species, level, moves }] of party.entries()) {
      const mon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: game.otId((await trainers.find(userId))!), shiny: false, heldItem: null }, seededRng(7 + slot));
      await game.addPokemon(userId, moves ? { ...mon, moves: moves.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })) } : mon, null);
    }
    await campaigns.save(userId, { ...newGame(), map: HERE, player: { ...newGame().player, x: 12, y: 10 } });
  }
  return container;
}

function raidOf(extra: Partial<Raid> = {}, level = 40, moves = ["splash"]): Raid {
  const pokemon = createPokemon(data, { species: 143, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(5));
  const maxHp = maxHpOf(data, pokemon);
  const now = Date.now();
  return { id: "r1", guildId: "g1", slot: "dono", pokemon: { ...pokemon, hp: maxHp, moves: moves.map((move) => ({ move, pp: 40, ppUps: 0 })) }, maxHp, bars: RAID_BARS - 1, maxBars: RAID_BARS, map: HERE, place: "Route 1", start: now - 1000, end: now + 3_600_000, state: "active", fighters: {}, version: 1, ...extra };
}

let messages = 0;
function click(userId: string) {
  const screens: string[] = [];
  const interaction = {
    user: { id: userId, username: userId },
    guildId: "g1",
    guild: { id: "g1", members: { cache: new Map(), fetch: async () => new Map() }, emojis: { cache: new Map() } },
    channelId: "c",
    message: { id: "m" + ++messages, components: [], attachments: new Map() },
    deferred: false,
    replied: false,
    isButton: () => true,
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    async deferUpdate() {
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
  };
  return { interaction: interaction as never, screens };
}

/** Um clique na tela do jogo; devolve a última tela. */
async function press(container: Container, userId: string, ...args: string[]): Promise<string> {
  const fake = click(userId);
  await playButton.execute(fake.interaction, [userId, ...args], container);
  return fake.screens.at(-1) ?? "";
}

const attack = (container: Container, userId: string) => battleAction(container, userId, { kind: "move", index: 0 });
const exp = async (container: Container, userId: string, slot = 0) => (await container.pokemon.party(userId))[slot]!.data.experience;
/** Com o evento de EXP em Dobro (dias úteis das 19 às 23 h), a raid paga o dobro. */
const reward = (raid: Raid, times: number) => Math.trunc(baseExperience(data.species(143)!.expYield, raid.pokemon.level) * times) * expMultiplier();

/** O bot de mentira: os servidores, os canais e as mensagens que ele mandou e editou. */
function fakeClient(members: string[] = []) {
  const edits: { id: string; body: string }[] = [];
  const sent: string[] = [];
  const guild = { id: "g1", members: { cache: new Map(), fetch: async () => new Map(members.map((id) => [id, { user: { username: id } }])) } };
  const channel = {
    isSendable: () => true,
    isTextBased: () => true,
    send: async (payload: Card) => {
      sent.push(json(payload));
      return { id: "cartao" };
    },
    messages: { edit: async (id: string, payload: Card) => void edits.push({ id, body: json(payload) }) },
  };
  return { client: { guilds: { cache: new Map([["g1", guild]]) }, channels: { fetch: async () => channel } } as never, guild: guild as never, edits, sent };
}

/** Espera o fim da raid ser entregue (o herald encerra as batalhas sem segurar quem deu o último golpe). */
async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail("esperou demais");
}

test("raid: todo chefe da lista existe, cabe no nível e tem um golpe que tira HP", () => {
  for (const { stages, min } of RAID_POOL)
    for (const [index, [name, from]] of stages.entries()) {
      const species = data.species(name);
      assert.ok(species, name + " existe");
      const until = (stages[index + 1]?.[1] ?? 76) - 1;
      for (const level of [Math.max(12, min, from), until]) {
        const mon = createPokemon(data, { species: species.dex, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false });
        assert.ok(mon.moves.some((slot) => (data.move(slot.move)?.power ?? 0) > 0), name + " Nv. " + level);
      }
    }
  assert.equal(raidSpecies(12, 0), "bulbasaur");
  assert.equal(raidSpecies(75, 0.999), "gengar");
  assert.deepEqual([raidLevel([]), raidLevel([10, 30, 50]), raidLevel([100])], [12, 35, 75]);
});

test("raid: a agenda é às 13h e às 20h de Brasília, com o aviso 15 minutos antes", () => {
  const at = (hour: number, minute = 0) => Date.UTC(2026, 11, 22, hour + 3, minute);
  assert.equal(raidSlot(at(12, 44)), undefined);
  assert.equal(raidSlot(at(12, 45))?.start, at(13));
  assert.equal(raidSlot(at(13, 19))?.start, at(13), "o bot ligou atrasado");
  assert.equal(raidSlot(at(13, 20)), undefined);
  assert.equal(raidSlot(at(20))?.start, at(20));
  assert.notEqual(raidSlot(at(13))!.id, raidSlot(at(20))!.id);
  assert.deepEqual([nextRaidAt(at(9)), nextRaidAt(at(13)), nextRaidAt(at(21))], [at(13), at(20), at(37)]);
  assert.equal(RAID_NOTICE_MS, 15 * 60_000);
});

test("raid: cada treinador novo põe mais barras sem mudar a parte que falta", () => {
  const raid = raidOf();
  raid.bars = 1;
  raid.pokemon.hp = 10;
  const before = raidPool(raid) / (raid.maxBars * raid.maxHp);
  growRaid(raid);
  assert.equal(raid.maxBars, RAID_BARS + RAID_BARS_EACH);
  assert.ok(Math.abs(raidPool(raid) / (raid.maxBars * raid.maxHp) - before) < 0.01);
  assert.ok(raid.pokemon.hp! > 0 && raid.pokemon.hp! <= raid.maxHp);
});

test("raid: só entra quem está no lugar, na hora e com vaga; quem fica parado solta a vaga", () => {
  const now = Date.now();
  putRaid(raidOf({ start: now + 60_000 }));
  assert.match((enterRaid("g1", "a", HERE, now) as { error: string }).error, /começa <t:/);
  assert.match((enterRaid("g2", "a", HERE, now) as { error: string }).error, /não está mais aqui/, "outro servidor");
  assert.match((enterRaid("g1", "a", "MAP_ROUTE2", now) as { error: string }).error, /não está mais aqui/, "outro lugar");
  const open = now + 60_000;
  for (let i = 0; i < RAID_ROOM; i++) assert.ok("raid" in enterRaid("g1", "u" + i, HERE, open));
  const raid = raidIn("g1", open)!;
  assert.equal(raid.maxBars, RAID_BARS + (RAID_ROOM - 1) * RAID_BARS_EACH);
  assert.match((enterRaid("g1", "extra", HERE, open) as { error: string }).error, /cheia/);
  raid.fighters.u0!.at = open - 6 * 60_000;
  const late = enterRaid("g1", "extra", HERE, open);
  assert.ok("undo" in late);
  late.undo();
  assert.equal(raid.maxBars, RAID_BARS + (RAID_ROOM - 1) * RAID_BARS_EACH, "a batalha não começou: as barras dele saem");
  assert.equal(raid.fighters.extra, undefined);
  assert.equal(raidCrowd(raid, open), RAID_ROOM - 1);
  assert.match((enterRaid("g1", "a", HERE, raid.end) as { error: string }).error, /não está mais aqui/, "acabou o tempo");
});

test("raid: dois treinadores jogando ao mesmo tempo tiram o HP do mesmo chefe, sem perder nenhum golpe", async () => {
  const container = await setup(["a", "b"]);
  putRaid(raidOf());
  const [first] = await Promise.all([press(container, "a", "raid"), press(container, "b", "raid")]);
  assert.match(first, /Batalha de <@a>/);
  const raid = raidIn("g1")!;
  assert.equal(raid.maxBars, RAID_BARS + RAID_BARS_EACH);
  const full = raidPool(raid);
  for (let round = 0; round < 3; round++) await Promise.all([attack(container, "a"), attack(container, "b")]);
  assert.equal(full - raidPool(raid), raid.fighters.a!.damage + raid.fighters.b!.damage);
  assert.ok(raid.fighters.a!.damage > 0 && raid.fighters.b!.damage > 0);
  // o cartão da batalha mostra a raid e o que o outro fez desde o último golpe
  await attack(container, "b");
  const card = json(await attack(container, "a"));
  assert.match(card, /🔥 Raid: \d+% do HP/);
  assert.match(card, /2 treinadores na batalha/);
  assert.match(card, /Os outros treinadores tiraram \d+% do HP/);
  assert.equal(raidShares(raid).length, 2);
});

test("raid: o último golpe paga uma vez cada um: quem golpeou, quem ainda batalhava e quem já tinha saído", async () => {
  const container = await setup(["a", "b", "c", "d"]);
  const { client, edits } = fakeClient();
  const events: { estado?: string }[] = [];
  const herald = new RaidHerald(client, container, { event: (event) => events.push(event as never), raids: () => undefined });
  putRaid(raidOf());
  for (const userId of ["a", "b", "c", "d"]) await press(container, userId, "raid");
  const raid = raidIn("g1")!;
  for (const userId of ["a", "b", "c", "d"]) await attack(container, userId);
  while (await container.battles.get("c")) await battleAction(container, "c", { kind: "run" });
  assert.equal(raid.fighters.c!.inside, false);
  const before = { a: await exp(container, "a"), b: await exp(container, "b"), c: await exp(container, "c"), d: await exp(container, "d") };
  const money = (await container.trainers.find("a"))!.money;
  raid.bars = 0;
  raid.pokemon.hp = 1;
  // os dois golpeiam juntos: um só derrota
  await Promise.all([attack(container, "a"), attack(container, "b")]);
  assert.equal(raid.state, "defeated");
  await until(async () => !(await container.battles.get("b")) && !(await container.battles.get("a")) && !(await container.battles.get("d")));
  const times = (userId: string) => 1 + Math.min(2, Math.floor((raid.fighters[userId]!.damage / raid.maxHp) * 10) / 10);
  assert.equal((await exp(container, "a")) - before.a, reward(raid, times("a")));
  assert.equal((await exp(container, "b")) - before.b, reward(raid, times("b")));
  assert.equal((await exp(container, "d")) - before.d, reward(raid, times("d")), "quem estava parado na batalha também");
  assert.equal(await exp(container, "c"), before.c, "quem saiu recebe quando quiser");
  await until(() => edits.length > 0);
  assert.ok(edits.some((edit) => /O chefe da raid foi derrotado/.test(edit.body)), "a mensagem de quem batalhava vira o fim");
  assert.equal(raidIn("g1"), undefined);
  await herald.tick();
  assert.deepEqual(events.map((event) => event.estado), ["derrotou"], "o fim é contado uma vez");

  assert.equal(raidClaims("c").length, 1);
  const screens = await Promise.all([press(container, "c", "raidxp", "r1"), press(container, "c", "raidxp", "r1")]);
  assert.ok(screens.some((screen) => /EXP/.test(screen)));
  assert.equal((await exp(container, "c")) - before.c, reward(raid, times("c")), "dois cliques, uma EXP");
  assert.equal(raidClaims("c").length, 0);
  assert.equal((await container.rooms!.list("raid-exp")).length, 0);
  await press(container, "c", "after");
  assert.equal((await container.campaigns.get("c"))!.state.battle, undefined, "o jogo volta ao mapa");

  assert.equal((await container.trainers.find("a"))!.money, money, "sem dinheiro");
  for (const userId of ["a", "b", "c", "d"]) assert.equal((await container.pokemon.page(userId, 0, 50)).items.length, 1, "ninguém capturou");
});

test("raid: Master Ball é recusada e continua na mochila", async () => {
  const container = await setup(["a"]);
  await container.bag.add("a", "master-ball", 1);
  putRaid(raidOf());
  await press(container, "a", "raid");
  assert.match(json(await battleAction(container, "a", { kind: "item", item: "master-ball" })), /Não dá para capturar o chefe da raid/);
  assert.equal((await container.bag.get("a"))["master-ball"], 1);
  assert.ok(await container.battles.get("a"));
});

test("raid: o bot reinicia no meio: o HP, as barras e a batalha voltam como estavam", async () => {
  const container = await setup(["a"]);
  putRaid(raidOf());
  await press(container, "a", "raid");
  for (let turn = 0; turn < 3; turn++) await attack(container, "a");
  const pool = raidPool(raidIn("g1")!);
  await persistRaid(container, raidIn("g1")!);
  resetRaids();
  // o primeiro clique depois de ligar já espera a raid vir do banco
  const card = json(await battleMenu(container, "a", { kind: "main" }));
  assert.match(card, /O que \*\*Blastoise\*\* vai fazer/);
  assert.equal(raidPool(raidIn("g1")!), pool);
  await attack(container, "a");
  assert.ok(raidPool(raidIn("g1")!) < pool);
});

test("raid: o bot cai no golpe final e, depois, a EXP é paga uma vez só", async () => {
  const container = await setup(["a"]);
  putRaid(raidOf());
  await press(container, "a", "raid");
  await attack(container, "a");
  const raid = raidIn("g1")!;
  await persistRaid(container, raid);
  const before = await exp(container, "a");
  raid.bars = 0;
  raid.pokemon.hp = 1;
  await persistRaid(container, raid);
  const { battles } = container;
  const remove = battles.delete.bind(battles);
  battles.delete = async () => {
    throw new Error("o bot caiu");
  };
  await assert.rejects(attack(container, "a"));
  battles.delete = remove;
  assert.equal(await exp(container, "a"), before, "nada pela metade");
  resetRaids();
  await attack(container, "a");
  if (await container.battles.get("a")) await attack(container, "a");
  assert.equal(await container.battles.get("a"), undefined);
  const gained = (await exp(container, "a")) - before;
  assert.ok(gained >= reward(raid, 1) && gained <= reward(raid, 3), String(gained));
  resetRaids();
  await raidsReady(container);
  assert.equal(raidIn("g1"), undefined, "a derrota ficou no banco");
  assert.equal(raidClaims("a").length, 0);
});

test("raid: a gravação do último golpe falha com o bot ligado e a batalha se encerra no clique seguinte, sem pagar em dobro", async () => {
  const container = await setup(["a"]);
  putRaid(raidOf({ bars: 0 }));
  await press(container, "a", "raid");
  raidIn("g1")!.pokemon.hp = 1;
  const before = await exp(container, "a");
  const { battles } = container;
  const remove = battles.delete.bind(battles);
  battles.delete = async () => {
    battles.delete = remove;
    throw new Error("o banco falhou");
  };
  await assert.rejects(attack(container, "a"));
  assert.match(json(await attack(container, "a")), /derrotado/);
  assert.equal(await container.battles.get("a"), undefined);
  assert.equal(raidClaims("a").length, 0);
  assert.equal((await exp(container, "a")) - before, reward(raidOf(), 1));
});

test("raid: reiniciou depois da derrota com alguém ainda na batalha: a batalha dele se encerra com a EXP", async () => {
  const container = await setup(["a", "b"]);
  putRaid(raidOf());
  await press(container, "a", "raid");
  await press(container, "b", "raid");
  await attack(container, "b");
  const raid = raidIn("g1")!;
  raid.bars = 0;
  raid.pokemon.hp = 1;
  await attack(container, "a");
  assert.equal(raid.state, "defeated");
  const before = await exp(container, "b");
  resetRaids();
  const { client } = fakeClient();
  const herald = new RaidHerald(client, container);
  await herald.start();
  herald.stop();
  await until(async () => !(await container.battles.get("b")));
  assert.ok((await exp(container, "b")) > before);
  const paid = await exp(container, "b");
  await herald.tick();
  assert.equal(await exp(container, "b"), paid);
  assert.equal(raidClaims("b").length, 0);
});

test("raid: o tempo acaba e a batalha aberta se encerra sem EXP", async () => {
  const container = await setup(["a"]);
  const { client } = fakeClient();
  const herald = new RaidHerald(client, container);
  putRaid(raidOf());
  await press(container, "a", "raid");
  await attack(container, "a");
  const before = await exp(container, "a");
  const raid = raidIn("g1")!;
  raid.end = Date.now() - 1;
  await herald.tick();
  assert.equal(raid.state, "gone");
  assert.equal(await container.battles.get("a"), undefined);
  assert.equal(await exp(container, "a"), before);
  assert.equal((await container.campaigns.get("a"))!.state.battleResult?.outcome, 6, "o chefe foi embora");
});

test("raid: a equipe cai: volta curada ao Centro sem perder dinheiro, e a EXP fica guardada se ele ajudou", async () => {
  const container = await setup(["a"], [{ species: 19, level: 5, moves: ["tackle"] }]);
  await container.trainers.earn("a", 5000);
  const money = (await container.trainers.find("a"))!.money;
  putRaid(raidOf({}, 40, ["body-slam"]));
  await press(container, "a", "raid");
  for (let turn = 0; turn < 20 && (await container.battles.get("a")); turn++) await attack(container, "a");
  assert.equal(await container.battles.get("a"), undefined);
  assert.equal((await container.trainers.find("a"))!.money, money);
  const raid = raidIn("g1")!;
  assert.equal(raid.fighters.a!.inside, false);
  assert.equal(raid.fighters.a!.party.length, 1);
  assert.equal((await container.campaigns.get("a"))!.state.battleResult?.blackout, true);
});

test("raid: parado meia hora: a batalha acaba como fuga e quem ajudou não perde a EXP", async () => {
  const container = await setup(["a", "b"]);
  putRaid(raidOf({ end: Date.now() + 5 * 3_600_000 }));
  await press(container, "a", "raid");
  await press(container, "b", "raid");
  await attack(container, "a");
  assert.equal(await expireIfIdle(container, "a", Date.now() + 31 * 60_000), true);
  const raid = raidIn("g1")!;
  assert.equal(raid.fighters.a!.inside, false);
  raid.bars = 0;
  raid.pokemon.hp = 1;
  await attack(container, "b");
  assert.equal(raidClaims("a").length, 1);
});

test("raid: um golpe novo com os quatro cheios espera a escolha, e a EXP guardada também", async () => {
  const container = await setup(["a", "b"], [{ species: 1, level: 14, moves: ["tackle", "growl", "leech-seed", "vine-whip"] }]);
  putRaid(raidOf());
  await press(container, "a", "raid");
  await press(container, "b", "raid");
  await attack(container, "a");
  while (await container.battles.get("a")) await battleAction(container, "a", { kind: "run" });
  await press(container, "a", "after");
  const raid = raidIn("g1")!;
  raid.bars = 0;
  raid.pokemon.hp = 1;
  while (raid.state === "active") await attack(container, "b");
  const screen = await press(container, "a", "raidxp", "r1");
  assert.match(screen, /Esquecer/);
  assert.equal((await container.rooms!.list("raid-exp")).length, 0, "a batalha guardada já tem a EXP");
  for (let i = 0; i < 6 && (await container.battles.get("a")); i++) await battleAction(container, "a", { kind: "learn", slot: null });
  assert.equal(await container.battles.get("a"), undefined);
  assert.ok((await container.pokemon.party("a"))[0]!.data.level > 14);
});

test("raid: sem ninguém de pé na equipe, a entrada é desfeita", async () => {
  const container = await setup(["a"]);
  const [mon] = await container.pokemon.party("a");
  await container.pokemon.update(mon!.id, { hp: 0 });
  putRaid(raidOf());
  assert.match(await press(container, "a", "raid"), /Ninguém da sua equipe está em condição de lutar/);
  assert.deepEqual(raidIn("g1")!.fighters, {});
});

test("raid: a tela do jogo mostra a raid no lugar dela, e só a linha nos outros", async () => {
  const container = await setup(["a"]);
  putRaid(raidOf());
  const here = await press(container, "a", "stay");
  assert.match(here, /Raid de .*Snorlax.* Nv\. 40/);
  assert.match(here, /Entrar na raid/);
  putRaid(raidOf({ map: "MAP_ROUTE2", place: "Route 2" }));
  const away = await press(container, "a", "stay");
  assert.match(away, /Raid de .*Snorlax.* em \*\*Route 2\*\*/);
  assert.doesNotMatch(away, /Entrar na raid/);
});

test("raid: o relógio cria uma só por horário, avisa no canal e não repete depois que ela acaba", async () => {
  const container = await setup(["a"]);
  const { client, sent } = fakeClient(["a"]);
  await container.guildSettings.update("g1", { announceChannelId: "avisos" });
  const lists: number[] = [];
  const events: unknown[] = [];
  const herald = new RaidHerald(client, container, { event: (event) => events.push(event), raids: (list) => lists.push(list.length) });
  const notice = nextRaidAt(Date.now()) - RAID_NOTICE_MS;
  assert.equal(await herald.tick(notice - 60_000 * 60 * 3), 0);
  assert.equal((await Promise.all([herald.tick(notice), herald.tick(notice)])).reduce((sum, count) => sum + count, 0), 1);
  const raid = raidIn("g1", notice)!;
  assert.equal(raid.start, notice + RAID_NOTICE_MS);
  assert.equal(raid.pokemon.level, 55, "o mais forte de quem passou, mais 5");
  assert.equal(raid.card?.messageId, "cartao");
  assert.match(sent[0]!, /Raid de/);
  assert.deepEqual([lists.at(-1), events.length], [1, 1]);
  assert.equal(raidPercent(raid), 100);
  resetRaids();
  const next = new RaidHerald(client, container);
  await raidsReady(container);
  assert.equal(await next.tick(notice + 60_000), 0, "depois de reiniciar, é a mesma");
  assert.equal(raidIn("g1", notice)!.id, raid.id);
});
