import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { GuildSettingsRepository } from "../../db/repositories/GuildSettingsRepository.js";
import { MissionRepository } from "../../db/repositories/MissionRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { SeasonRepository } from "../../db/repositories/SeasonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { incrementGameStat } from "../campaign/gameStats.js";
import { openSession, saveSession, type Session } from "../campaign/service.js";
import { newGame } from "../campaign/state.js";
import { chatMessage, payChatWeeks } from "../chat/engine.js";
import { CHAT_DAY_GOAL, dayKey, weekKey } from "../chat/rules.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { dailyMissions } from "../missions/rules.js";
import { applyResults, choose, createRoom, press, restoreRooms, startIfReady, tickRoom } from "../minigames/MinigameService.js";
import { currentMissions, recordProgress } from "../missions/service.js";
import { MysteryGiftRepository } from "../mysteryGift/repository.js";
import { mysteryGiftAction, nextGift } from "../mysteryGift/player.js";
import { awardSeasons } from "../season/service.js";
import { SEASON_PRIZES } from "../season/rules.js";
import { putSighting, resetSightings, settleSightingBattle } from "../sighting/service.js";
import type { ActiveSpawn } from "../spawns/SpawnService.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { PRIZES, startTournament } from "../tournament/rules.js";
import { joinTournament, openTournament, resetTournaments, tournamentBattleEnded, TournamentHerald, tournamentIn } from "../tournament/service.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { battleAction, continueIntro, currentBattleView, startBattle } from "./BattleService.js";
import { findTrainers, startNpcBattle } from "./npcBattle.js";

/** O bot reiniciado no meio de uma ação e duas gravações ao mesmo tempo: nada é pago duas vezes, perdido ou duplicado. */

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);

async function setup(users: string[], party = 1) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const campaigns = new CampaignRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text, sprites, trainers, pokemon, bag, game, campaigns, rooms: new RoomRepository(db), battles: new BattleRepository(db), missions: new MissionRepository(db), seasons: new SeasonRepository(db), chat: new ChatRepository(db), pokedex: new PokedexRepository(db), guildSettings: new GuildSettingsRepository(db), mysteryGifts: new MysteryGiftRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, logger: { info() {}, warn() {}, error() {} } } as unknown as Container;
  for (const [index, userId] of users.entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    for (let slot = 0; slot < party; slot++) await game.addPokemon(userId, createPokemon(data, { species: 4, level: 40, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(7 + slot)), null);
    await campaigns.save(userId, newGame());
  }
  return container;
}

function spawnOf(species: number, level: number): ActiveSpawn {
  const pokemon = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(11));
  return { guildId: "g", channelId: "c", region: "kanto", versionGroup: "firered-leafgreen", species: data.species(species)!, pokemon, spawnedAt: Date.now() };
}

/** O próximo uso desse método falha (o bot caiu ali); depois ele volta ao normal. */
function failOnce(target: object, method: string): void {
  const holder = target as Record<string, unknown>;
  const original = holder[method] as (...args: unknown[]) => unknown;
  holder[method] = async () => {
    holder[method] = original;
    throw new Error("o bot caiu em " + method);
  };
}

for (const [where, method] of [["battles", "delete"], ["campaigns", "noteBattle"]] as const) {
  test("captura: o bot cai no fim da batalha (" + where + "." + method + ") e o Pokémon não é capturado duas vezes", async () => {
    const container = await setup(["u1"]);
    await container.bag.add("u1", "master-ball", 2);
    assert.ok("payload" in (await startBattle(container, "u1", spawnOf(16, 3), "c")));
    failOnce(container[where], method);
    await battleAction(container, "u1", { kind: "item", item: "master-ball" }).catch(() => undefined);
    // depois de ligar de novo, o jogador joga a bola outra vez se a batalha ainda está lá
    if (await container.battles.get("u1")) await battleAction(container, "u1", { kind: "item", item: "master-ball" });
    const caught = (await container.pokemon.page("u1", 0, 50)).items.filter((owned) => owned.data.species === 16);
    assert.equal(caught.length, 1);
    assert.equal((await container.bag.get("u1"))["master-ball"], 1, "uma bola gasta");
    assert.equal((await container.campaigns.get("u1"))!.state.battleResult?.caught, caught[0]!.id, "o jogo sabe da captura");
  });
}

test("batalha contra treinador: o bot cai no fim (battles.delete) e o prêmio não é pago duas vezes", async () => {
  const container = await setup(["n1"]);
  const [mon] = await container.pokemon.party("n1");
  await container.pokemon.update(mon!.id, createPokemon(data, { species: 9, level: 50, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(7)));
  const [brock] = await findTrainers("firered-leafgreen", "brock");
  const before = (await container.trainers.find("n1"))!.money;
  assert.ok("row" in (await startNpcBattle(container, { userId: "n1", playerName: "N1", guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", trainer: brock!, seed: 0x5eed })));
  failOnce(container.battles, "delete");
  let crashes = 0;
  for (let step = 0; step < 100; step++) {
    const row = await container.battles.get("n1");
    if (!row) break;
    const { view, npc } = currentBattleView(container, row);
    if (npc?.meta.intro) await continueIntro(container, "n1");
    else if (view.awaiting === "move-learn") await battleAction(container, "n1", { kind: "learn", slot: null }).catch(() => crashes++);
    else await battleAction(container, "n1", { kind: "move", index: Math.max(0, view.player.moves.findIndex((slot) => slot.pp > 0 && !slot.disabled)) }).catch(() => crashes++);
  }
  assert.equal(crashes, 1, "o bot caiu uma vez");
  assert.equal(await container.battles.get("n1"), undefined);
  assert.equal((await container.trainers.find("n1"))!.money, before + 1400);
});

test("dois Pokémon chegando ao mesmo tempo com cinco na equipe: um entra e o outro vai para o PC", async () => {
  const container = await setup(["u2"], 5);
  const mon = (seed: number) => createPokemon(data, { species: 25, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(seed));
  const given = await Promise.all([container.game.addPokemon("u2", mon(1), null), container.game.addPokemon("u2", mon(2), null)]);
  assert.deepEqual((await container.pokemon.party("u2")).map((owned) => owned.partySlot), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(given.map((entry) => entry.location).sort(), ["party", "pc"]);
});

test("fim da batalha e outro número do save ao mesmo tempo: nenhum dos dois se perde", async () => {
  const container = await setup(["u3"]);
  const { campaigns } = container;
  // o fim da batalha chega entre a leitura e a gravação do outro número (a pior ordem)
  const save = campaigns.save.bind(campaigns);
  let read!: () => void;
  const between = new Promise<void>((resolve) => (read = resolve));
  campaigns.save = async (...args) => {
    read();
    await new Promise((resolve) => setTimeout(resolve, 100));
    return save(...args);
  };
  await Promise.all([incrementGameStat(container, ["u3"], "SLIDEDEX_STAT_BERRY_CRUSH"), between.then(() => campaigns.noteBattle("u3", { victory: true, blackout: false, outcome: 7 }))]);
  const { state } = (await campaigns.get("u3"))!;
  assert.equal(state.battleResult?.outcome, 7);
  assert.equal(state.vars.SLIDEDEX_STAT_BERRY_CRUSH, 1);
});

test("Berry Crush: os dois últimos entrando juntos gastam uma Berry de cada um", async () => {
  const container = await setup(["b1", "b2"]);
  for (const userId of ["b1", "b2"]) await container.bag.add(userId, "oran-berry", 5);
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "b1", name: "B1" }, { userId: "b2", name: "B2" }] });
  assert.ok("room" in created);
  await Promise.all(["b1", "b2"].map(async (userId) => {
    assert.equal(await choose(container, created.room, userId, "oran-berry"), undefined);
    await startIfReady(container, created.room);
  }));
  assert.equal(created.room.status, "countdown");
  for (const userId of ["b1", "b2"]) assert.equal((await container.bag.get(userId))["oran-berry"], 4, userId);
});

test("PC de itens: o prêmio que esperava espaço entra uma vez só, mesmo com o bot caindo na hora", async () => {
  const container = await setup(["u4"]);
  await container.bag.addPcInbox("u4", "rare-candy", 3);
  const save = async () => saveSession((await openSession(container, "u4", "U4", null)) as Session);
  failOnce(container.bag, "takePcInbox");
  await save().catch(() => undefined);
  await save();
  const stored = (await container.campaigns.get("u4"))!.state.pcItems?.["rare-candy"] ?? 0;
  assert.equal(stored + ((await container.bag.pcInbox("u4"))["rare-candy"] ?? 0), 3);
});

test("missões: o bot cai na hora de pagar e o prêmio não se perde", async () => {
  const now = Date.UTC(2026, 11, 22, 15);
  const userId = Array.from({ length: 50 }, (_, index) => "m" + index).find((id) => dailyMissions(id, dayKey(now)).some((mission) => mission.kind === "wild"))!;
  const container = await setup([userId]);
  const before = (await container.trainers.find(userId))!.money;
  const target = dailyMissions(userId, dayKey(now)).find((mission) => mission.kind === "wild")!;
  for (let count = 1; count < target.target; count++) await recordProgress(container, { kind: "wild-defeated", userId }, now);
  failOnce(container.trainers, "earn");
  await recordProgress(container, { kind: "wild-defeated", userId }, now).catch(() => undefined);
  await recordProgress(container, { kind: "wild-defeated", userId }, now);
  const { daily } = await currentMissions(container, userId, now);
  assert.ok((daily.saved.done as string[]).includes(target.id));
  assert.equal((await container.trainers.find(userId))!.money - before, target.reward.money);
});

test("semana da conversa: o bot cai no meio do pagamento e cada vencedor recebe uma vez", async () => {
  const container = await setup(["w1", "w2"]);
  const now = Date.UTC(2026, 11, 22, 15);
  const past = weekKey(now - 7 * 86_400_000);
  await container.chat!.addPoints("g", past, "w1", 500, "c");
  await container.chat!.addPoints("g", past, "w2", 400, "c");
  const money = async () => [(await container.trainers.find("w1"))!.money, (await container.trainers.find("w2"))!.money];
  const control = await setup(["w1", "w2"]);
  await control.chat!.addPoints("g", past, "w1", 500, "c");
  await control.chat!.addPoints("g", past, "w2", 400, "c");
  const client = { channels: { fetch: async () => null } } as never;
  await payChatWeeks(client, control, now);
  let calls = 0;
  const earn = container.trainers.earn.bind(container.trainers);
  container.trainers.earn = async (userId: string, amount: number) => {
    if (++calls === 2) throw new Error("o bot caiu");
    return earn(userId, amount);
  };
  await payChatWeeks(client, container, now).catch(() => undefined);
  await payChatWeeks(client, container, now);
  assert.deepEqual(await money(), [(await control.trainers.find("w1"))!.money, (await control.trainers.find("w2"))!.money]);
});

test("meta do dia da conversa: o bot cai na hora de pagar e o prêmio não se perde", async () => {
  const container = await setup(["m1"]);
  const now = Date.UTC(2026, 11, 22, 15);
  const before = (await container.trainers.find("m1"))!.money;
  const say = (index: number) =>
    chatMessage(container, { author: { id: "m1", bot: false }, content: "mensagem número " + index + " sobre o ginásio", createdTimestamp: now + index * 30_000, guildId: "g", channelId: "c", channel: { isSendable: () => false }, mentions: { repliedUser: null, users: { some: () => false } }, react: async () => undefined } as never);
  for (let index = 1; index < CHAT_DAY_GOAL; index++) await say(index);
  assert.equal((await container.trainers.find("m1"))!.money, before);
  failOnce(container.trainers, "earn");
  await say(CHAT_DAY_GOAL).catch(() => undefined);
  await say(CHAT_DAY_GOAL + 1);
  assert.equal((await container.trainers.find("m1"))!.money - before, 200);
});

test("temporada: o bot cai no meio do pódio e cada um recebe o prêmio uma vez", async () => {
  const container = await setup(["s1", "s2"]);
  const now = Date.UTC(2027, 0, 2, 12);
  await container.seasons!.add("s1", "2026-12", 500);
  await container.seasons!.add("s2", "2026-12", 400);
  const before = [(await container.trainers.find("s1"))!.money, (await container.trainers.find("s2"))!.money];
  const member = (id: string) => ({ id, displayName: id, user: { id, username: id, displayName: id, bot: false } });
  const guild = { id: "g", members: { cache: new Map(["s1", "s2"].map((id) => [id, member(id)])), fetch: async () => new Map(["s1", "s2"].map((id) => [id, member(id)])) } };
  const client = { guilds: { cache: new Map([["g", guild]]) }, channels: { fetch: async () => null } } as never;
  const earn = container.trainers.earn.bind(container.trainers);
  let calls = 0;
  container.trainers.earn = async (userId: string, amount: number) => {
    if (++calls === 2) throw new Error("o bot caiu");
    return earn(userId, amount);
  };
  await awardSeasons(client, container, now).catch(() => undefined);
  await awardSeasons(client, container, now);
  assert.deepEqual([(await container.trainers.find("s1"))!.money - before[0]!, (await container.trainers.find("s2"))!.money - before[1]!], [SEASON_PRIZES[0]!.money, SEASON_PRIZES[1]!.money]);
});

test("torneio: o bot cai na hora de pagar a final e, ao ligar, ela ainda pode ser decidida e paga uma vez", async () => {
  resetTournaments();
  const container = await setup(["t1", "t2"]);
  const now = Date.UTC(2026, 11, 22, 15);
  const before = [(await container.trainers.find("t1"))!.money, (await container.trainers.find("t2"))!.money];
  await openTournament(container, "g", "c", "adm", 1, now);
  for (const userId of ["t1", "t2"]) await joinTournament(container, "g", userId);
  const started = startTournament(tournamentIn("g")!, now, () => 0.999);
  await container.rooms!.save("tournament", "g", started, now + 40 * 86_400_000);
  // liga de novo: o torneio vem do banco
  const restart = async () => {
    resetTournaments();
    const herald = new TournamentHerald({ channels: { fetch: async () => null } } as never, container);
    await (herald as unknown as { reload(): Promise<void> }).reload();
  };
  await restart();
  const end = () => tournamentBattleEnded(container, { guildId: "g", players: [{ torneio: started.id }] } as never, { winners: ["t1"], losers: ["t2"], draw: false, format: "single" }, now);
  failOnce(container.trainers, "earn");
  await end().catch(() => undefined);
  await restart();
  await end();
  assert.deepEqual([(await container.trainers.find("t1"))!.money - before[0]!, (await container.trainers.find("t2"))!.money - before[1]!], [PRIZES.champion.money, PRIZES.runnerUp.money]);
  await end();
  assert.equal((await container.trainers.find("t1"))!.money - before[0]!, PRIZES.champion.money, "a mesma final não paga de novo");
  resetTournaments();
});

test("aparição: o bot cai ao pagar quem ajudou e ninguém recebe duas vezes nem fica sem a parte", async () => {
  resetSightings();
  const container = await setup(["a1", "a2"]);
  const now = Date.now();
  const { pokemon } = spawnOf(143, 20);
  const sighting = { id: "s1", guildId: "g", pokemon: { ...pokemon, hp: 1 }, maxHp: 100, map: "MAP_ROUTE12", place: "Route 12", start: now, end: now + 3_600_000, state: "active" as const, damage: { a1: 50, a2: 50 } };
  const money = async () => [(await container.trainers.find("a1"))!.money, (await container.trainers.find("a2"))!.money];
  const start = await money();
  putSighting(sighting);
  await settleSightingBattle(container, "s1", "a1", 7, { hp: 1, status: null }, now);
  const share = (await money()).map((value, index) => value - start[index]!);
  assert.ok(share.every((value) => value > 0), String(share));
  putSighting(sighting);
  const earn = container.trainers.earn.bind(container.trainers);
  let calls = 0;
  container.trainers.earn = async (userId: string, amount: number) => {
    if (++calls === 2) throw new Error("o bot caiu");
    return earn(userId, amount);
  };
  await settleSightingBattle(container, "s1", "a1", 7, { hp: 1, status: null }, now).catch(() => undefined);
  await settleSightingBattle(container, "s1", "a1", 7, { hp: 1, status: null }, now);
  assert.deepEqual((await money()).map((value, index) => value - start[index]!), share.map((value) => value * 2));
  resetSightings();
});

test("Wonder Card: o bot cai antes de guardar o cartão no save e ele ainda pode ser recebido", async () => {
  const container = await setup(["g1"]);
  const gift = await container.mysteryGifts!.create({ kind: "news", title: "NOVIDADE", createdBy: "adm" } as never);
  await container.mysteryGifts!.update(gift.id, { status: "active", publishedAt: new Date() });
  const next = await nextGift(container.mysteryGifts!, "g1", "news");
  assert.equal(next.kind, "new", "a distribuição está aberta");
  const open = async () => {
    const session = (await openSession(container, "g1", "G1", null)) as Session;
    session.state.flags.push("FLAG_SYS_POKEDEX_GET");
    return session;
  };
  failOnce(container.campaigns, "save");
  await mysteryGiftAction(await open(), "news", undefined).catch(() => undefined);
  assert.equal((await nextGift(container.mysteryGifts!, "g1", "news")).kind, "new");
});

test("Berry Crush: o começo chamado duas vezes no mesmo instante gasta uma Berry de cada um", async () => {
  const container = await setup(["d1", "d2"]);
  for (const userId of ["d1", "d2"]) await container.bag.add(userId, "oran-berry", 5);
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "d1", name: "D1" }, { userId: "d2", name: "D2" }] });
  assert.ok("room" in created);
  for (const userId of ["d1", "d2"]) await choose(container, created.room, userId, "oran-berry");
  await Promise.all([startIfReady(container, created.room), startIfReady(container, created.room)]);
  for (const userId of ["d1", "d2"]) assert.equal((await container.bag.get(userId))["oran-berry"], 4, userId);
});

test("Berry Crush: o bot cai ao dar o pó e, na volta, ninguém fica com o pó e a Berry de volta", async () => {
  const container = await setup(["e1", "e2"]);
  for (const userId of ["e1", "e2"]) await container.bag.add(userId, "oran-berry", 5);
  const created = await createRoom(container, { kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: "e1", name: "E1" }, { userId: "e2", name: "E2" }] });
  assert.ok("room" in created);
  const { room } = created;
  for (const userId of ["e1", "e2"]) await choose(container, room, userId, "oran-berry");
  const begin = Date.now();
  await startIfReady(container, room, begin);
  tickRoom(room, begin + 3000);
  for (let now = begin + 3000; room.status === "playing" && now < begin + 60_000; now += 250) {
    press(room, "e1", "crush", [], now);
    press(room, "e2", "crush", [], now + 30);
    tickRoom(room, now + 60);
  }
  assert.equal(room.status, "over");
  const save = container.campaigns.save.bind(container.campaigns);
  container.campaigns.save = async (userId, ...rest) => {
    if (userId === "e2") throw new Error("o bot caiu");
    return save(userId, ...rest);
  };
  await applyResults(container, room).catch(() => undefined);
  container.campaigns.save = save;
  await restoreRooms({ ...container, rooms: { list: async () => ((await container.rooms!.list("minigame")) as { id: string }[]).map((entry) => ({ ...entry, id: entry.id + "-volta" })), save: async () => undefined, delete: async () => undefined } } as never);
  for (const userId of ["e1", "e2"]) {
    const powder = Number((await container.campaigns.get(userId))!.state.vars.SLIDEDEX_BERRY_POWDER ?? 0);
    const berries = (await container.bag.get(userId))["oran-berry"];
    assert.ok(powder > 0 ? berries === 4 : berries === 5, userId + ": " + powder + " de pó e " + berries + " Berries");
  }
});
