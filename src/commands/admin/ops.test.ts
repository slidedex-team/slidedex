import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { commandGate } from "../../core/commands/gate.js";
import { openDatabase } from "../../db/client.js";
import { AccessRepository } from "../../db/repositories/AccessRepository.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { AccessList, accessBlock } from "../../modules/access/access.js";
import { newGame } from "../../modules/campaign/state.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { giftsOf } from "../../modules/gifts/gifts.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { createLobby } from "../../modules/multibattle/MultiBattleService.js";
import { Backups } from "../../modules/ops/backup.js";
import { pauseBlock, Pauses } from "../../modules/ops/pause.js";
import { canPlay } from "../../modules/region/switch.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { heldTournament } from "../../modules/tournament/service.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { dropTradesOf, openTradeInvite } from "../trade/trade.js";
import admin from "./admin.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const OWNER = "100000000000000001";
const ASH = "200000000000000002";
const GARY = "200000000000000003";
const TESTER = "764259870563631114";
const MINUTE = 60_000;

interface Sent {
  id: string;
  body: string;
}

async function setup(dir = path.join(os.tmpdir(), "slidedex-sem-backup")) {
  const db = await openDatabase("memory:");
  const [trainers, pokemon, bag, rooms] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new RoomRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const isOwner = (id: string) => id === OWNER;
  const posted = new Map<string, Sent[]>([["c1", []], ["c2", []]]);
  const channel = (id: string) => {
    const list = posted.get(id);
    if (!list) return null;
    const bodyOf = (payload: { components: { toJSON(): unknown }[] }) => JSON.stringify(payload.components.map((part) => part.toJSON()));
    return {
      isSendable: () => true,
      isTextBased: () => true,
      send: async (payload: never) => (list.push({ id: id + "-" + list.length, body: bodyOf(payload) }), list.at(-1)),
      messages: {
        edit: async (messageId: string, payload: never) => void (list.find((entry) => entry.id === messageId)!.body = bodyOf(payload)),
        delete: async (messageId: string) => void list.splice(list.findIndex((entry) => entry.id === messageId), 1),
      },
    };
  };
  const client = { ws: { ping: 42 }, guilds: { cache: new Map([["g1", {}], ["g2", {}], ["g3", {}]]) }, channels: { fetch: async (id: string) => channel(id) } };
  const container = {
    config: { discord: { prefix: "." }, site: { url: "https://slidedex.test" }, memoryLimitMb: 1024 },
    gameData: data,
    text,
    sprites,
    trainers,
    pokemon,
    bag,
    rooms,
    game,
    battles: new BattleRepository(db),
    teamBattles: new TeamBattleRepository(db),
    campaigns: new CampaignRepository(db),
    pokedex: new PokedexRepository(db),
    emojis: new EmojiRegistry(),
    pauses: new Pauses(rooms),
    access: new AccessList(new AccessRepository(db), isOwner),
    backups: new Backups({ db, dir }),
    guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "c1" }, { guildId: "g2", announceChannelId: "c2" }], get: async () => ({ spawnChannelIds: [] }) },
    permissions: { isOwner },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  } as unknown as Container;
  for (const [index, id] of [ASH, GARY].entries()) await game.register(id, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const run = async (line: string, author = OWNER) => {
    const replies: string[] = [];
    const message = { author: { id: author }, content: ".adm " + line, guildId: "g1", guild: { id: "g1" }, member: null, client, reply: async (payload: { content?: string; components?: { toJSON(): unknown }[] }) => replies.push(payload.content ?? JSON.stringify(payload.components?.map((part) => part.toJSON()))) };
    await admin.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies.join("\n");
  };
  const give = async (userId: string, species: string, level = 5) =>
    (await game.addPokemon(userId, createPokemon(data, { species: data.species(species)!.dex, level, versionGroup: "firered-leafgreen", otId: game.otId((await trainers.find(userId))!), shiny: false, heldItem: null }), null)).owned;
  return { db, container, run, give, posted, isOwner };
}

const gate = (container: Container, userId: string, command = "jogar", now = Date.now()) => commandGate(container, { userId, command, guildId: null, channel: { id: "c" } } as never, now);

test(".adm emergencia: só o dono usa, e a lista de todos os comandos leva a ela", async () => {
  const { run } = await setup();
  for (const command of ["emergencia", "pausar tudo", "portas abrir confirmar", "hoenn abrir confirmar", "anunciar oi", "saude", "soltar " + GARY, "save " + GARY, "presente todos confirmar 10 | x"]) assert.match(await run(command, ASH), /Só o dono do bot/, command);
  const help = await run("emergencia");
  assert.match(help, /Se algo der errado/);
  for (const command of ["saude", "pausar", "voltar", "anunciar", "soltar", "save"]) assert.ok(help.includes(".adm " + command), command);
  const all = await run("");
  for (const topic of ["Jogadores", "Se algo der errado", "Lançamento", "Moderação"]) assert.ok(all.includes(topic), topic);
});

test(".adm pausar: cada parte para sozinha, o dono continua, a pausa vence e sobrevive ao reinício", async () => {
  const { container, run, give } = await setup();
  assert.match(await run("pausar constructor"), /Diga o que pausar/);
  assert.match(await run("voltar constructor"), /Diga o que volta/);
  await container.access!.setOpen(true, OWNER);
  const duel = () => createLobby(container, { guildId: "g1", channelId: "c1", versionGroup: "firered-leafgreen", players: [{ userId: ASH, name: "Ash" }, { userId: GARY, name: "Gary" }] });
  const trade = () => openTradeInvite(container, ".", { userId: ASH, name: "Ash" }, { userId: GARY, name: "Gary" });
  for (const id of [ASH, GARY]) for (const species of ["pikachu", "eevee"]) await give(id, species);

  assert.match(await run("pausar pizza"), /Diga o que pausar: tudo, batalhas/);
  assert.match(await run("pausar trocas 30m Arrumando @everyone"), /Pausado, até <t:\d+:f>/);
  const blocked = await trade();
  assert.ok("error" in blocked && /As trocas estão pausadas e voltam <t:\d+:R>\. Arrumando/.test(blocked.error), JSON.stringify(blocked));
  const room = await duel();
  assert.ok("row" in room, "a batalha não é uma troca");
  await container.teamBattles.delete(room.row.id);
  await run("pausar batalhas");
  assert.match(((await duel()) as { error: string }).error, /batalhas entre jogadores estão pausadas por enquanto/);
  assert.ok((await gate(container, ASH)).ok, "o resto do jogo segue");
  assert.match(await run("pausas"), /🔴 \*\*trocas\*\*[\s\S]*🟢 \*\*minijogos\*\*/);

  const restarted = { ...container, pauses: new Pauses(container.rooms) } as Container;
  assert.ok(await pauseBlock(restarted, "trocas", ASH), "o reinício não tira a pausa");
  assert.equal(await pauseBlock(restarted, "trocas", ASH, Date.now() + 31 * MINUTE), undefined, "venceu sozinha");
  assert.equal(await pauseBlock(restarted, "trocas", OWNER), undefined, "o dono testa o conserto");
  const broken = { pauses: new Pauses({ get: async () => Promise.reject(new Error("banco fora")) } as never) };
  assert.equal(await pauseBlock(broken, "tudo", ASH), undefined, "sem banco, nada para sozinho");

  await run("pausar tudo Voltamos já");
  const closed = await gate(container, ASH, "jogar", Date.now() + MINUTE);
  assert.ok(!closed.ok && closed.kind === "closed" && /em manutenção por enquanto\. Voltamos já/.test(closed.text));
  assert.ok((await gate(container, ASH, "adm", Date.now() + 2 * MINUTE)).ok, "a moderação continua");
  assert.ok((await gate(container, OWNER)).ok);
  assert.match(await run("voltar tudo"), /Voltou: trocas, batalhas, tudo/);
  assert.ok("payload" in (await trade()));
  assert.equal(await dropTradesOf(container, GARY), 1);
  assert.match(await run("voltar trocas"), /não estava pausado/);
});

test("pausa: o prazo do torneio que acabaria vai para a frente, o que está longe não muda", () => {
  const now = 1_000_000_000;
  const base = { id: "t", guildId: "g1", channelId: "c1", openedBy: OWNER, createdAt: 0, players: [], rounds: [] };
  assert.equal(heldTournament({ ...base, status: "inscricoes", closesAt: now + MINUTE } as never, now)?.closesAt, now + 120 * MINUTE);
  assert.equal(heldTournament({ ...base, status: "andamento", closesAt: 0, deadline: now - 1 } as never, now)?.deadline, now + 120 * MINUTE);
  assert.equal(heldTournament({ ...base, status: "andamento", closesAt: 0, deadline: now + 90 * MINUTE } as never, now), undefined);
  assert.equal(heldTournament({ ...base, status: "fim", closesAt: 0 } as never, now), undefined);
});

test(".adm portas: abre para todo mundo só com a confirmação, sem abrir Hoenn, e fecha de novo", async () => {
  const { db, container, run, isOwner } = await setup();
  assert.match((await accessBlock(container, ASH)) ?? "", /teste fechado/);
  assert.match(await run("portas abrir"), /todo mundo agora[\s\S]*portas abrir confirmar/);
  assert.ok(await accessBlock(container, ASH), "sem confirmar nada muda");
  assert.match(await run("portas abrir confirmar"), /aberto para todo mundo/);
  assert.equal(await accessBlock(container, ASH), undefined);
  assert.equal(await canPlay(container, ASH, "hoenn"), false);
  assert.equal(await canPlay(container, TESTER, "hoenn"), false, "com as portas abertas Hoenn é só do dono");
  assert.equal(await new AccessList(new AccessRepository(db), isOwner).isOpen(), true, "o reinício não fecha");
  await run("portas fechar confirmar");
  assert.ok(await accessBlock(container, ASH));
  assert.equal(await accessBlock(container, TESTER), undefined, "a lista volta a valer");
  const forced = { ...container, access: new AccessList(new AccessRepository(db), isOwner, true) } as Container;
  assert.equal(await accessBlock(forced, ASH), undefined);
});

test(".adm hoenn: ninguém entra antes de o dono liberar, e aí abre para todos sem mexer nas portas", async () => {
  const { db, container, run, isOwner } = await setup();
  assert.equal(await canPlay(container, OWNER, "hoenn"), true);
  assert.equal(await canPlay(container, TESTER, "hoenn"), false, "nem quem está no teste fechado");
  assert.match(await run("hoenn"), /trancada/);
  assert.match(await run("hoenn abrir"), /todo mundo que joga[\s\S]*hoenn abrir confirmar/);
  assert.equal(await canPlay(container, TESTER, "hoenn"), false, "sem confirmar nada muda");
  assert.match(await run("hoenn abrir confirmar"), /Hoenn está liberada/);
  assert.equal(await canPlay(container, TESTER, "hoenn"), true);
  assert.ok(await accessBlock(container, ASH), "o jogo continua só da lista");
  assert.equal(await new AccessList(new AccessRepository(db), isOwner).hoennOpen(), true, "o reinício não tranca");
  assert.match(await run("hoenn fechar confirmar"), /trancada/);
  assert.equal(await canPlay(container, TESTER, "hoenn"), false);
});

test(".adm anunciar: mostra antes, sai com as linhas nos canais de avisos, corrige e apaga", async () => {
  const { run, posted } = await setup();
  const bodies = () => [...posted.values()].map((list) => list.map((entry) => entry.body));
  assert.match(await run("anunciar confirmar"), /Não há aviso esperando/);
  assert.match(await run("anunciar O jogo volta às 20h.\nObrigado pela paciência!"), /em 2 servidores[\s\S]*volta às 20h[\s\S]*1 servidor não recebe/);
  assert.deepEqual(bodies(), [[], []], "nada sai sem confirmar");
  assert.match(await run("anunciar confirmar"), /enviado em 2 servidores/);
  for (const [body] of bodies()) assert.match(body!, /20h\.\\nObrigado/);
  assert.match(await run("anunciar confirmar"), /Não há aviso esperando/, "confirmar de novo não repete");
  assert.match(await run("anunciar editar O jogo volta às 21h."), /corrigido em 2 canais/);
  for (const [body] of bodies()) assert.match(body!, /21h/);
  posted.delete("c2");
  assert.match(await run("anunciar apagar"), /apagado em 1 canal\.[\s\S]*Em 1 canal não deu certo/);
  assert.deepEqual(posted.get("c1"), []);
});

test(".adm presente todos: mostra quantos, só vai com a confirmação e nunca chega duas vezes", async () => {
  const { container, run } = await setup();
  const waiting = async (id: string) => (await giftsOf(container.rooms, id)).map((gift) => [gift.title, gift.money]);
  assert.match(await run("presente todos 1000, poke ball 5"), /Diga os itens e o motivo/);
  const preview = await run("presente todos 1000, poke ball 5 | Desculpa pela queda");
  assert.match(preview, /\*\*2 pessoas\*\*/);
  assert.deepEqual(await waiting(ASH), []);
  const command = /`\.adm (presente todos confirmar[^`]+)`/.exec(preview)?.[1];
  assert.ok(command, preview);
  assert.match(await run(command), /no PC de \*\*2 pessoas/);
  assert.match(await run(command), /\*\*0 pessoas\*\*\. Outras 2 já tinham/);
  assert.deepEqual(await waiting(ASH), [["Desculpa pela queda", 1000]]);
  await container.trainers.touch(GARY);
  assert.match(await run("presente ativos 2h confirmar rare candy | Quem ficou"), /no PC de \*\*1 pessoa\*\*/);
  assert.deepEqual((await waiting(GARY)).map(([title]) => title), ["Desculpa pela queda", "Quem ficou"]);
  assert.equal((await waiting(ASH)).length, 1);
});

test(".adm pokemon tirar e devolver: sai do jogo guardado, volta igual, e a equipe nunca fica sem ninguém", async () => {
  const { container, run, give } = await setup();
  const first = await give(ASH, "pikachu", 12);
  const second = await give(ASH, "mew", 70);
  assert.match(await run("pokemon ver " + ASH), new RegExp("`" + second.index + "`.*Mew.*Nv\\. 70.*equipe"));
  assert.match(await run("pokemon tirar " + ASH + " 99"), /não tem esse Pokémon/);
  assert.match(await run("pokemon tirar " + ASH + " " + second.index), /Tirei .*Mew.* guardado/);
  assert.deepEqual((await container.pokemon.party(ASH)).map((owned) => [owned.id, owned.partySlot]), [[first.id, 0]]);
  assert.match(await run("pokemon tirar " + ASH + " " + first.index), /único da equipe/);
  assert.match(await run("pokemon ver " + ASH), /Tirados.*Mew/);
  assert.match(await run("pokemon devolver " + GARY + " " + second.index), /Não tirei/);
  assert.match(await run("pokemon devolver " + ASH + " " + second.index), /Mew.* voltou/);
  assert.match(await run("pokemon devolver " + ASH + " " + second.index), /Não tirei/, "só uma vez");
  const back = (await container.pokemon.party(ASH))[1]!;
  assert.deepEqual([back.data.species, back.data.level, back.data.personality], [second.data.species, 70, second.data.personality]);
});

test(".adm soltar: a batalha, a troca e a sala que travaram acabam e ninguém perde nada", async () => {
  const { container, run, give } = await setup();
  for (const id of [ASH, GARY]) for (const species of ["pikachu", "eevee"]) await give(id, species);
  await container.campaigns.save(ASH, { ...newGame(), respawn: "HEAL_LOCATION_VIRIDIAN_CITY", map: "MAP_ROUTE2", player: { x: 5, y: 50, facing: "up", elevation: 3 }, link: { id: 0 } as never });
  assert.ok("payload" in (await openTradeInvite(container, ".", { userId: ASH, name: "Ash" }, { userId: GARY, name: "Gary" })));
  await container.teamBattles.save({ id: "sala", guildId: "g1", channelId: "c1", messageId: null, status: "lobby", versionGroup: "firered-leafgreen", players: [{ userId: ASH, name: "Ash", side: "player", picks: [] }, { userId: GARY, name: "Gary", side: "foe", picks: [] }], state: null, log: [], updatedAt: new Date() });
  await container.battles.save({ userId: ASH, guildId: "g1", channelId: "c1", messageId: null, partyIds: [], state: "{quebrada", log: [], updatedAt: new Date() });
  const reply = await run("soltar <@" + ASH + ">");
  for (const part of [/está livre/, /a batalha\n/, /entre jogadores/, /a troca/, /saiu de \*\*Route 2\*\*/]) assert.match(reply, part);
  assert.equal(await container.battles.get(ASH), undefined);
  assert.equal(await container.teamBattles.findByUser(GARY), undefined);
  assert.deepEqual(await container.rooms!.list("trade"), []);
  const state = (await container.campaigns.get(ASH))!.state;
  assert.equal(state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F");
  assert.equal(state.link, undefined);
  assert.equal((await container.pokemon.party(ASH)).length, 2);
  assert.match(await run("soltar 299999999999999999"), /ainda não começou/);
});

test(".adm save: volta só aquela pessoa, sem duplicar o que ela trocou nem devolver o que foi tirado", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "slidedex-save-"));
  try {
    const { container, run, give } = await setup(dir);
    assert.match(await run("save " + ASH), /nenhum backup/);
    const [pikachu, eevee, mew] = [await give(ASH, "pikachu", 30), await give(ASH, "eevee", 20), await give(ASH, "mew", 70)];
    const onix = await give(GARY, "onix", 25);
    await give(GARY, "geodude");
    const state = { ...newGame(), map: "MAP_PEWTER_CITY", respawn: "HEAL_LOCATION_PEWTER_CITY" };
    state.flags = [...state.flags, "FLAG_BADGE01_GET"];
    await container.campaigns.save(ASH, state);
    await container.bag.add(ASH, "potion", 7);
    await container.trainers.setMoney(ASH, 5000);
    await container.backups!.run();

    // depois do backup: a troca, o Pokémon tirado, um que ele soltou e o progresso que se perdeu
    const partyOf = async (id: string) => (await container.pokemon.party(id)).map((owned) => owned.id);
    assert.ok(await container.pokemon.trade({ id: eevee.id, ownerId: ASH, newIndex: await container.trainers.reserveIndex(GARY), data: eevee.data }, { id: onix.id, ownerId: GARY, newIndex: await container.trainers.reserveIndex(ASH), data: onix.data }));
    assert.match(await run("pokemon tirar " + ASH + " " + mew.index), /Tirei/);
    await container.pokemon.update(pikachu.id, { level: 2 });
    await give(ASH, "caterpie");
    await container.bag.take(ASH, "potion", 7);
    await container.trainers.setMoney(ASH, 1);
    await container.campaigns.save(ASH, { ...newGame(), respawn: "HEAL_LOCATION_VIRIDIAN_CITY" });
    const garyBefore = await partyOf(GARY);

    assert.match(await run("save " + ASH), /`1` <t:\d+:f>/);
    assert.match(await run("save " + GARY + " 1"), /não estava no backup/, "sem jogo começado, nada a voltar");
    const preview = await run("save " + ASH + " 1");
    assert.match(preview, /No backup:\*\* 1 insígnias, 3 Pokémon, ₽5\.000, em Pewter City/);
    assert.equal((await container.trainers.find(ASH))?.money, 1, "olhar não muda nada");
    const command = /`\.adm (save \d+ 1 confirmar \d+)`/.exec(preview)?.[1];
    assert.ok(command, preview);
    const reply = await run(command);
    assert.match(reply, /com 1 Pokémon[\s\S]*1 não voltaram[\s\S]*1 que chegaram por troca/);

    assert.equal((await container.trainers.find(ASH))?.money, 5000);
    assert.equal((await container.bag.get(ASH)).potion, 7);
    assert.deepEqual(await partyOf(ASH), [pikachu.id, onix.id], "o Pikachu voltou e o Onix da troca ocupa a vaga");
    assert.equal((await container.pokemon.findById(pikachu.id))?.data.level, 30);
    assert.equal(await container.pokemon.findById(mew.id), undefined, "o tirado continua tirado");
    assert.deepEqual(await partyOf(GARY), garyBefore, "o outro jogador não muda");
    assert.equal((await container.pokemon.findById(eevee.id))?.ownerId, GARY);
    const after = (await container.campaigns.get(ASH))!.state;
    assert.equal(after.map, "MAP_PEWTER_CITY_POKEMON_CENTER_1F");
    assert.ok(after.flags.includes("FLAG_BADGE01_GET"));
    const next = await give(ASH, "rattata");
    assert.ok(next.index > onix.index, "o próximo Pokémon entra sem repetir número");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test(".adm saude: mostra o banco, o site fora do ar e o que está pausado", async () => {
  const { run } = await setup();
  await run("pausar minijogos");
  const report = await run("saude");
  assert.match(report, /em 3 servidores/);
  assert.match(report, /Discord:\*\* 🟢 42 ms/);
  assert.match(report, /Banco:\*\* (🟢|🟠 lento,)/);
  assert.match(report, /Site:\*\* 🔴 não respondeu/);
  assert.match(report, /Portas:\*\* 🔒/);
  assert.match(report, /Pausado:\*\* Os minijogos/);
});
