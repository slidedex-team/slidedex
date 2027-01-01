import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { AccessRepository } from "../../db/repositories/AccessRepository.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { ChatRepository } from "../../db/repositories/ChatRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { regionOf, SaveRepository } from "../../db/saves.js";
import { countRows, exportSnapshot } from "../../db/transfer.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { AccessList } from "../../modules/access/access.js";
import { newGame } from "../../modules/campaign/state.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { giftsOf, sendGift, takeGift } from "../../modules/gifts/gifts.js";
import { Backups } from "../../modules/ops/backup.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { joinWaitlist, LAUNCH_AT, waitlistTotal } from "../../modules/waitlist/waitlist.js";
import { achievementStats } from "../../modules/missions/service.js";
import admin from "./admin.js";
import { resetCommand } from "./reset.js";
import { takenFrom } from "./takePokemon.js";

const data = await GameData.load();
const OWNER = "100000000000000001";
const ASH = "200000000000000002";
const GARY = "200000000000000003";
const FAN = "200000000000000004";
const OTHER = "200000000000000005";
const BEFORE = { skip: Date.now() >= LAUNCH_AT };

async function setup() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-zerar-"));
  const db = await openDatabase("memory:");
  const [trainers, pokemon, bag, rooms, saves] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new RoomRepository(db), new SaveRepository(db)];
  await saves.load();
  const game = new TrainerService(data, trainers, pokemon, bag);
  const isOwner = (id: string) => id === OWNER;
  const dms: string[] = [];
  let synced = 0;
  const container = {
    config: { discord: { prefix: "." }, site: { url: "https://slidedex.test" }, memoryLimitMb: 1024 },
    gameData: data,
    trainers,
    pokemon,
    bag,
    rooms,
    saves,
    game,
    chat: new ChatRepository(db),
    battles: new BattleRepository(db),
    teamBattles: new TeamBattleRepository(db),
    campaigns: new CampaignRepository(db),
    pokedex: new PokedexRepository(db),
    access: new AccessList(new AccessRepository(db), isOwner),
    backups: new Backups({ db, dir }),
    permissions: { isOwner },
    syncSite: async () => void synced++,
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  } as unknown as Container;
  const client = { guilds: { cache: new Map([["g1", {}]]) }, channels: { fetch: async () => null }, users: { fetch: async () => ({ send: async (payload: { files: { name: string }[] }) => void dms.push(payload.files[0]!.name) }) } };
  const messageOf = (author: string, content: string, replies: string[]) => ({ author: { id: author, send: async (payload: { files: { name: string }[] }) => void dms.push(payload.files[0]!.name) }, content, guildId: "g1", guild: { id: "g1" }, member: null, client, reply: async (payload: { content?: string }) => replies.push(payload.content ?? "") });
  const run = async (line: string, author = OWNER) => {
    const replies: string[] = [];
    await admin.execute({ message: messageOf(author, ".adm " + line, replies), args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies.join("\n");
  };
  const sure = async (line: string) => run(line + " confirmar " + /confirmar (\d{4})/.exec(await run(line))![1]);
  const play = async (id: string) => {
    await game.register(id, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    await container.campaigns.save(id, newGame());
    await bag.add(id, "potion", 3);
    await game.addPokemon(id, createPokemon(data, { species: 25, level: 5, versionGroup: "firered-leafgreen", otId: game.otId((await trainers.find(id))!), shiny: false, heldItem: null }), null);
    await container.chat!.addPoints("g1", "2026-W53", id, 5, "c1");
  };
  return { db, container, rooms, run, sure, play, dms, client, messageOf, synced: () => synced, done: () => rm(dir, { recursive: true, force: true }).catch(() => undefined) };
}

test(".adm waitlist tirar: a pessoa sai com o número e o presente, e pode entrar de novo", BEFORE, async () => {
  const { container, rooms, run, done } = await setup();
  await container.access!.decide(ASH, "allowed", OWNER);
  for (const id of [OWNER, ASH, FAN, OTHER]) await joinWaitlist(container, rooms, { id, username: "u" + id.slice(-1) });
  await sendGift(rooms, FAN, { title: "Sorteio", items: [{ name: "potion", quantity: 1 }] });
  assert.equal(await waitlistTotal(rooms), 4);
  assert.match(await run("waitlist"), /O anúncio mostra \*\*4\*\*/, "o dono e quem já está liberado aparecem na conta");
  const listed = await run("waitlist");
  assert.match(listed, /Waitlist \(4\)/);
  for (const id of [OWNER, ASH, FAN, OTHER]) assert.ok(listed.includes("<@" + id + ">"), "a lista mostra todo mundo que entrou: " + id);
  assert.match(listed, new RegExp("<@" + ASH + ">.*liberado"));
  assert.match(await run("waitlist tirar"), /Diga quem sai/);
  assert.match(await run("waitlist tirar <@" + FAN + ">", ASH), /Só o dono do bot/);
  assert.match(await run("waitlist tirar <@" + OWNER + "> " + ASH + " " + FAN + " " + GARY), /saíram da waitlist[\s\S]*Não estava na lista: <@200000000000000003>/);
  assert.equal(await waitlistTotal(rooms), 1);
  assert.equal(await container.access!.get(FAN), undefined);
  assert.equal((await container.access!.get(ASH))?.status, "allowed", "quem está liberado continua");
  assert.deepEqual((await giftsOf(rooms, FAN)).map((gift) => gift.title), ["Sorteio"], "o presente que não é da waitlist fica");
  assert.deepEqual(await giftsOf(rooms, OWNER), []);
  assert.match(await run("waitlist tirar " + FAN), /não estava na waitlist/);
  assert.deepEqual(await joinWaitlist(container, rooms, { id: FAN, username: "fan" }), { kind: "joined", number: 3 });
  await done();
});

test(".adm zerar waitlist: só com o código mostrado, guarda o backup e a próxima inscrição é a nº 1", BEFORE, async () => {
  const { container, rooms, run, sure, play, dms, done } = await setup();
  await play(ASH);
  for (const id of [ASH, FAN]) await joinWaitlist(container, rooms, { id, username: "u" });
  assert.match(await run("zerar waitlist", ASH), /Só o dono do bot/);
  assert.match(await run("zerar waitlist"), /A waitlist inteira, com \*\*2\*\* pessoas/);
  assert.match(await run("zerar waitlist confirmar 0000"), /Para apagar/, "um código errado mostra de novo");
  const code = /confirmar (\d{4})/.exec(await run("zerar waitlist"))![1];
  assert.match(await run("zerar tudo confirmar " + code), /Para apagar/, "o código da waitlist não serve para tudo");
  assert.equal(await waitlistTotal(rooms), 2);
  assert.match(await sure("zerar waitlist"), /Zerado[\s\S]*\*\*2\*\* pessoas a menos/);
  assert.equal(await waitlistTotal(rooms), 0);
  assert.equal(dms.length, 1);
  assert.ok(await container.trainers.find(ASH), "o jogo de ninguém muda");
  assert.match(await run("zerar waitlist"), /Não há nada para zerar/);
  assert.deepEqual(await joinWaitlist(container, rooms, { id: OTHER, username: "novo" }), { kind: "joined", number: 1 });
  await done();
});

test(".adm zerar @jogador: apaga os dois saves só dela, o presente da waitlist volta e ela recomeça do zero", BEFORE, async () => {
  const { db, container, rooms, run, sure, play, synced, done } = await setup();
  await play(ASH);
  await play(GARY);
  await container.access!.decide(ASH, "allowed", OWNER);
  await joinWaitlist(container, rooms, { id: ASH, username: "ash" });
  await takeGift(rooms, ASH, 1);
  await container.saves!.activate(ASH, "hoenn");
  await play(ASH);
  const before = await exportSnapshot(db);
  assert.match(await run("zerar " + FAN), /não tem cadastro/);
  assert.match(await sure("zerar <@" + ASH + ">"), /Jogos: \*\*1\*\* pessoa e \*\*2\*\* Pokémon/);
  const after = await exportSnapshot(db);
  const without = JSON.stringify(Object.entries(after.tables).filter(([name]) => name !== "rooms" && name !== "access_list"));
  assert.ok(!without.includes(ASH), "nenhuma linha do jogo dela sobrou: " + without.slice(0, 500));
  const ofGary = (snapshot: typeof after) => Object.fromEntries(Object.entries(snapshot.tables).map(([name, rows]) => [name, rows.filter((row) => (row.user_id ?? row.owner_id) === GARY)]));
  assert.deepEqual(ofGary(after), ofGary(before), "o jogo dos outros não muda");
  assert.equal(regionOf(ASH), "kanto");
  assert.equal((await container.access!.get(ASH))?.status, "allowed");
  assert.deepEqual((await giftsOf(rooms, ASH)).map((gift) => gift.title), ["Presente da waitlist"]);
  assert.equal(await waitlistTotal(rooms), 1);
  assert.equal(synced(), 1, "o site esquece o jogo apagado");
  await play(ASH);
  assert.equal((await container.pokemon.party(ASH)).length, 1);
  await done();
});

test(".adm zerar tudo: jogos e waitlist vazios, com a lista de acesso e os ajustes no lugar; depois do lançamento não funciona", BEFORE, async () => {
  const { db, container, rooms, run, sure, play, messageOf, done } = await setup();
  for (const id of [ASH, GARY]) {
    await play(id);
    await container.access!.decide(id, "allowed", OWNER);
  }
  await joinWaitlist(container, rooms, { id: FAN, username: "fan" });
  await container.access!.setInvite("https://discord.gg/abc123");
  for (const line of ["zerar", "zerar constructor", "zerar __proto__"]) assert.match(await run(line), /Diga o que zerar/, line);
  const late = await resetCommand(container, messageOf(OWNER, "", []) as never, undefined, ["tudo"], ".", LAUNCH_AT);
  assert.ok(!late.ok && /já foi lançado/.test(late.text));
  assert.match(await sure("zerar tudo"), /Waitlist: \*\*1\*\* pessoa a menos[\s\S]*Jogos: \*\*2\*\* pessoas/);
  const rows = await countRows(db);
  for (const table of ["trainers", "pokemon", "bag_items", "campaigns", "pokedex", "battles", "chat_weeks", "active_saves"]) assert.equal(rows[table], 0, table);
  assert.equal(await waitlistTotal(rooms), 0);
  assert.equal(await container.access!.allowed(ASH), true);
  assert.equal(await container.access!.allowed(GARY), true);
  assert.equal(await container.access!.invite(), "https://discord.gg/abc123");
  await done();
});

test(".adm zerar @jogador: os torneios vencidos e o Pokémon tirado pelo dono não voltam no jogo novo", BEFORE, async () => {
  const { container, rooms, run, sure, play, done } = await setup();
  Object.assign(container, { emojis: new EmojiRegistry() });
  await play(ASH);
  await play(GARY);
  const extra = async (id: string, species: number) => (await container.game.addPokemon(id, createPokemon(data, { species, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null)).owned.index;
  for (const id of [ASH, GARY]) assert.match(await run("pokemon tirar " + id + " " + (await extra(id, 133))), /Tirei/);
  const later = Date.now() + 86_400_000;
  await rooms.save("tournament-win", "g1:t1", { userId: ASH }, later);
  await rooms.save("tournament-win", "g1:t2", { userId: GARY }, later);
  await rooms.save("tournament-final", "g1:t1", { players: [ASH, GARY] }, later);
  await sure("zerar " + ASH);
  await play(ASH);
  const [ash, gary] = [await achievementStats(container, ASH), await achievementStats(container, GARY)];
  assert.deepEqual([ash.tournaments, ash.finals], [0, 0]);
  assert.deepEqual([gary.tournaments, gary.finals], [1, 1], "o torneio do outro finalista continua");
  assert.deepEqual(await takenFrom(container, ASH), []);
  assert.equal((await takenFrom(container, GARY)).length, 1);
  await done();
});
