import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { ChannelType, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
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
import { GuildSettingsRepository } from "../../db/repositories/GuildSettingsRepository.js";
import { SaveRepository } from "../../db/saves.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { AccessList } from "../../modules/access/access.js";
import { newGame } from "../../modules/campaign/state.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { giftsOf } from "../../modules/gifts/gifts.js";
import { Moderation } from "../../modules/moderation/moderation.js";
import { adminLog } from "../../modules/ops/adminLog.js";
import { Backups } from "../../modules/ops/backup.js";
import { Pauses } from "../../modules/ops/pause.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { MysteryGiftRepository } from "../../modules/mysteryGift/repository.js";
import { oakDisabled } from "../../modules/oak/oak.js";
import { errorChannelId } from "../../modules/ops/errorChannel.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { COMMUNITY_ROLE } from "../../modules/waitlist/card.js";
import { joinWaitlist, LAUNCH_AT, waitlistTotal } from "../../modules/waitlist/waitlist.js";
import { ownerPanel } from "./panel.js";

const data = await GameData.load();
const sprites = await SpriteRepository.load();
const OWNER = "100000000000000001";
const PARTNER = "100000000000000009";
const ASH = "200000000000000002";
const GARY = "200000000000000003";
const GUILD = "300000000000000001";
const OTHER_GUILD = "300000000000000002";
const [PLAY, NEWS, LOCKED] = ["400000000000000001", "400000000000000002", "400000000000000003"];
const BEFORE = { skip: Date.now() >= LAUNCH_AT };

/** Um servidor com um canal de texto, um de anúncios e um em que o bot não escreve. */
function guildOf(id: string, name: string, sent: { channel: string; mentions: unknown }[], role = false) {
  const channel = (channelId: string, label: string, type: ChannelType, writes: boolean) => ({
    id: channelId,
    name: label,
    type,
    rawPosition: Number(channelId.slice(-1)),
    parent: null,
    permissionsFor: () => ({ has: () => writes }),
    messages: { fetch: async (message: string) => ({ id: message }) },
    send: async (payload: { allowedMentions: unknown }) => (sent.push({ channel: channelId, mentions: payload.allowedMentions }), { id: "m" + sent.length }),
  });
  const list = id === GUILD ? [channel(NEWS, "comunicados", ChannelType.GuildAnnouncement, true), channel(PLAY, "jogar", ChannelType.GuildText, true), channel(LOCKED, "fechado", ChannelType.GuildText, false)] : [];
  return { id, name, channels: { cache: new Map(list.map((entry) => [entry.id, entry])), fetch: async () => null }, members: { me: {} }, roles: { cache: new Map(role ? [[COMMUNITY_ROLE, { id: COMMUNITY_ROLE, name: "Comunidade", mentionable: true }]] : []) } };
}
type Reply = { erro?: string; aviso?: string; adm?: any };

async function setup(dir = path.join(os.tmpdir(), "slidedex-sem-backup")) {
  const db = await openDatabase("memory:");
  const [trainers, pokemon, bag, rooms] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new RoomRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const isOwner = (id: string) => id === OWNER || id === PARTNER;
  const posts: string[] = [];
  const dms: string[] = [];
  const sent: { channel: string; mentions: unknown }[] = [];
  const saves = new SaveRepository(db);
  await saves.load();
  const guilds = [guildOf(OTHER_GUILD, "Anotações", sent), guildOf(GUILD, "PowerPoint", sent, true)];
  const channel = { isSendable: () => true, isTextBased: () => true, send: async (payload: { components: { toJSON(): unknown }[] }) => (posts.push(JSON.stringify(payload.components.map((part) => part.toJSON()))), { id: String(posts.length) }), messages: { edit: async () => {}, delete: async () => {} } };
  const names: Record<string, string> = { [OWNER]: "Ueslei", [PARTNER]: "Erick", [ASH]: "Ash", [GARY]: "Gary" };
  const client = {
    ws: { ping: 42 },
    guilds: { cache: new Map(guilds.map((guild) => [guild.id, guild])) },
    channels: { fetch: async () => channel, cache: guilds[1]!.channels.cache },
    fetchInvite: async (link: string) => (link.endsWith("/certo") ? { guild: { id: GUILD, name: "PowerPoint" } } : link.endsWith("/fora") ? { guild: { id: "9", name: "Outro" } } : Promise.reject(new Error("Unknown Invite"))),
    users: { fetch: async (id: string) => (names[id] ? { username: names[id]!.toLowerCase(), globalName: names[id], displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png", send: async (payload: { content: string }) => void dms.push(payload.content) } : Promise.reject(new Error("não achei"))) },
  } as unknown as Client;
  const container = {
    config: { discord: { prefix: ".", guildId: GUILD }, site: { url: "http://127.0.0.1:9" }, memoryLimitMb: 1024 },
    sprites,
    saves,
    mysteryGifts: new MysteryGiftRepository(db),
    gameData: data,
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
    moderation: new Moderation(),
    access: new AccessList(new AccessRepository(db), isOwner),
    backups: new Backups({ db, dir }),
    guildSettings: Object.assign(new GuildSettingsRepository(db), { withAnnouncements: async () => [{ guildId: GUILD, announceChannelId: "c1" }] }),
    permissions: { isOwner },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
  } as unknown as Container;
  const give = async (userId: string, species: number, level: number) => {
    await game.addPokemon(userId, createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }), null);
    return (await pokemon.party(userId)).at(-1)!;
  };
  const start = async (userId: string) => {
    await game.register(userId, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    await container.campaigns.save(userId, { ...newGame(), edition: "firered" });
  };
  const ask = (input: Record<string, unknown>, by = OWNER, now?: number) => ownerPanel(client, container, by, input, now) as Promise<Reply>;
  /** Pede, confere que a tela recebeu a pergunta e responde sim. */
  const yes = async (input: Record<string, unknown>, by = OWNER) => {
    const first = await ask(input, by);
    assert.ok(first.adm?.confirmar, "pergunta antes: " + JSON.stringify(first));
    return { question: first.adm.confirmar as { titulo: string; linhas: string[]; codigo: string }, reply: await ask({ ...input, codigo: first.adm.confirmar.codigo }, by) };
  };
  return { container, client, posts, dms, sent, give, start, ask, yes };
}

test("painel: quem não é dono não lê nem faz nada", async () => {
  const { container, ask, start } = await setup();
  await start(ASH);
  for (const input of [{ ver: "inicio" }, { ver: "jogador", id: ASH }, { fazer: "dinheiro", id: ASH, modo: "dar", valor: 1000 }, { fazer: "portas", abrir: true }]) {
    const reply = await ask(input, ASH);
    assert.match(reply.erro!, /Só os donos/);
    assert.equal(reply.adm, undefined);
  }
  assert.equal(await container.access!.isOpen(), false);
  assert.deepEqual(await adminLog(container), []);
  // um pedido de fora da lista de ações, mesmo com um nome que todo objeto do JavaScript tem
  for (const fazer of ["constructor", "__proto__", "apagarTudo"]) assert.match((await ask({ fazer })).erro!, /não conhece/);
});

test("painel: a ficha, dar e tirar item, dinheiro e Pokémon, com tudo no histórico dos dois", async () => {
  const { container, ask, yes, start, give } = await setup();
  await start(ASH);
  const mon = await give(ASH, 25, 12);
  await give(ASH, 6, 40);
  const sheet = (await ask({ ver: "jogador", id: ASH })).adm;
  assert.equal(sheet.nome, "Ash");
  assert.equal(sheet.versao, "Pokémon FireRed");
  assert.deepEqual(sheet.equipe.map((entry: { nome: string }) => entry.nome), ["Pikachu", "Charizard"]);
  assert.equal((await ask({ ver: "jogador", id: GARY })).adm.joga, false);

  const before = (await container.trainers.find(ASH))!.money;
  assert.match((await ask({ fazer: "dinheiro", id: ASH, modo: "dar", valor: "500" })).aviso!, /Dinheiro de Ash/);
  assert.equal((await container.trainers.find(ASH))!.money, before + 500);
  for (const valor of ["", "-5", "1.5", 1_000_000, null]) assert.match((await ask({ fazer: "dinheiro", id: ASH, modo: "dar", valor })).erro!, /vai de/);

  assert.match((await ask({ fazer: "item", id: ASH, item: "potion", quantidade: "3" })).aviso!, /3× Potion para Ash/);
  assert.match((await ask({ fazer: "item", id: ASH, item: "potion", quantidade: 9, tirar: true })).aviso!, /Tirei 3× Potion/);
  assert.match((await ask({ fazer: "item", id: ASH, item: "potion", quantidade: 1, tirar: true })).erro!, /não tem Potion/);
  assert.match((await ask({ fazer: "item", id: ASH, item: "nada", quantidade: 1 })).erro!, /Não achei esse item/);
  assert.match((await ask({ fazer: "item", id: GARY, item: "potion", quantidade: 1 })).erro!, /ainda não começou/);

  assert.match((await ask({ fazer: "pokemon", id: ASH, especie: "mew", nivel: 30, shiny: true }, PARTNER)).aviso!, /Mew Nv\. 30 ✨/);
  const { question, reply } = await yes({ fazer: "tirar", id: ASH, numero: mon.index });
  assert.match(question.titulo, /Tirar Pikachu Nv\. 12/);
  assert.match(reply.aviso!, /guardado/);
  assert.deepEqual((await ask({ ver: "jogador", id: ASH })).adm.tirados.map((entry: { nome: string }) => entry.nome), ["Pikachu"]);
  assert.ok((await ask({ fazer: "devolver", id: ASH, numero: mon.index })).adm.feito);
  const all = (await ask({ ver: "jogador", id: ASH })).adm;
  assert.deepEqual([all.tirados, all.pokemon.lista.filter((entry: { nome: string }) => entry.nome === "Pikachu").length], [[], 1]);

  const history = (await ask({ ver: "historico" })).adm.itens as { quem: string; via: string; texto: string }[];
  assert.equal(history.length, 6, "só o que deu certo entra no histórico");
  assert.ok(history.every((entry) => entry.via === "site" && !entry.texto.includes("<@")));
  assert.deepEqual([...new Set(history.map((entry) => entry.quem))].sort(), ["Erick", "Ueslei"]);
});

test("painel: a confirmação vale uma vez, só para o mesmo pedido, do mesmo dono e por 5 minutos", async () => {
  const { container, ask, start } = await setup();
  await start(ASH);
  const input = { fazer: "banir", id: ASH, tempo: "1d", motivo: "teste" };
  const now = Date.now();
  const { codigo } = (await ask(input, OWNER, now)).adm.confirmar;
  const banned = async () => Boolean(await container.moderation!.banOf(ASH, null, now));
  assert.ok((await ask({ ...input, codigo: "inventado" }, OWNER, now)).adm.confirmar);
  assert.ok((await ask({ ...input, codigo }, OWNER, now)).adm.confirmar, "a pergunta de antes foi trocada por outra");
  const second = (await ask(input, OWNER, now)).adm.confirmar.codigo as string;
  assert.ok((await ask({ ...input, tempo: "", codigo: second }, OWNER, now)).adm.confirmar, "outro prazo pergunta de novo");
  const third = (await ask(input, OWNER, now)).adm.confirmar.codigo as string;
  assert.ok((await ask({ ...input, codigo: third }, PARTNER, now)).adm.confirmar, "o sim de um não vale para o outro");
  assert.ok((await ask({ ...input, codigo: third }, OWNER, now + 6 * 60_000)).adm.confirmar, "venceu");
  assert.equal(await banned(), false);
  const last = (await ask(input, OWNER, now)).adm.confirmar.codigo as string;
  assert.ok((await ask({ ...input, codigo: last }, OWNER, now)).adm.feito);
  assert.equal(await banned(), true);
  assert.match((await ask({ fazer: "banir", id: PARTNER, tempo: "" })).erro!, /dono do bot não pode/);
  assert.ok((await ask({ fazer: "desbanir", id: ASH }, OWNER, now)).adm.feito);
  assert.equal(await banned(), false);
});

test("painel: a waitlist, as portas, Hoenn, as pausas, o aviso e os presentes", async () => {
  const { container, ask, yes, start, posts } = await setup();
  await start(ASH);
  await container.access!.join(GARY, "Gary", "quero jogar", Date.now());
  assert.deepEqual((await ask({ ver: "acesso" })).adm.fila.map((row: { nome: string; motivo: string }) => [row.nome, row.motivo]), [["Gary", "quero jogar"]]);
  assert.ok((await ask({ fazer: "acesso", id: GARY, modo: "permitir" })).adm.feito);
  assert.equal((await container.access!.get(GARY))?.status, "allowed");

  assert.ok((await yes({ fazer: "portas", abrir: true })).reply.adm.feito);
  assert.equal(await container.access!.isOpen(), true);
  assert.match((await ask({ fazer: "portas", abrir: true })).erro!, /já estão abertas/);
  assert.equal(await container.access!.hoennOpen(), false, "abrir as portas não libera Hoenn");
  assert.ok((await yes({ fazer: "hoenn", abrir: true })).reply.adm.feito);
  assert.equal(await container.access!.hoennOpen(), true);

  assert.ok((await ask({ fazer: "pausar", parte: "trocas", tempo: "2h", motivo: "arrumando" })).adm.feito);
  assert.match((await ask({ fazer: "pausar", parte: "trocas", tempo: "amanhã" })).erro!, /Não entendi o tempo/);
  assert.equal((await container.pauses!.active()).get("trocas")?.reason, "arrumando");
  assert.ok((await ask({ fazer: "voltar", parte: "trocas" })).adm.feito);
  assert.ok((await ask({ fazer: "pausar", parte: "tudo", tempo: "" })).adm.confirmar, "a manutenção pergunta antes");

  assert.ok((await yes({ fazer: "anunciar", texto: "**Oi** gente" })).reply.adm.feito);
  assert.equal(posts.length, 1);
  assert.match(posts[0]!, /Oi/);
  assert.equal((await ask({ ver: "avisos" })).adm.ultimo.texto, "**Oi** gente");

  const gift = { fazer: "presente", dinheiro: "1000", itens: [{ item: "rare-candy", quantidade: "2" }], motivo: "Sorteio" };
  assert.ok((await ask({ ...gift, quem: "ids", ids: [ASH, GARY] })).adm.feito);
  assert.deepEqual((await giftsOf(container.rooms, GARY)).map((entry) => [entry.title, entry.money]), [["Sorteio", 1000]]);
  const { question } = await yes({ ...gift, quem: "todos", motivo: "Natal" });
  assert.match(question.titulo, /1 pessoa/);
  assert.equal((await giftsOf(container.rooms, ASH)).length, 2);
  assert.match((await ask({ ...gift, quem: "ids", ids: ["1"] })).erro!, /Escolha um jogador/);
  assert.match((await ask({ fazer: "presente", quem: "ids", ids: [ASH], itens: [], motivo: "Vazio" })).erro!, /pelo menos um item/);
});

test("painel: volta o save de um backup depois de comparar os dois", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sd-painel-"));
  try {
    const { container, ask, yes, start, give } = await setup(dir);
    await start(ASH);
    await give(ASH, 25, 12);
    await container.trainers.setMoney(ASH, 5000);
    assert.ok((await ask({ fazer: "backup" })).adm.feito);
    await container.trainers.setMoney(ASH, 1);
    const [backup] = (await ask({ ver: "jogador", id: ASH })).adm.backups;
    const { question, reply } = await yes({ fazer: "save", id: ASH, backup: backup.nome });
    assert.match(question.linhas.join("\n"), /No backup: .*₽5\.000[\s\S]*Agora: .*₽1/);
    assert.ok(reply.adm.feito);
    assert.equal((await container.trainers.find(ASH))!.money, 5000);
    assert.match((await ask({ fazer: "save", id: ASH, backup: "../../etc/passwd" })).erro!, /não existe mais/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("painel: a waitlist, o convite e liberar pelo ID", BEFORE, async () => {
  const { container, ask, yes } = await setup();
  await joinWaitlist(container, container.rooms!, { id: GARY, username: "gary" });
  assert.equal((await ask({ ver: "jogador", id: GARY })).adm.naWaitlist, true);
  assert.equal((await ask({ ver: "acesso" })).adm.anuncio, 1);
  await container.access!.decide(ASH, "allowed", OWNER);
  await joinWaitlist(container, container.rooms!, { id: ASH, username: "ash" }, Date.now() + 1000);
  const shown = async () => (await ask({ ver: "acesso" })).adm.fila.map((row: { nome: string; situacao: string }) => [row.nome, row.situacao]);
  assert.deepEqual(await shown(), [["Gary", "waiting"], ["Ash", "allowed"]], "quem já está liberado também aparece");
  await container.access!.decide(ASH, "removed", OWNER);
  assert.deepEqual(await shown(), [["Gary", "waiting"], ["Ash", "removed"]], "e quem ficou sem acesso");
  assert.equal((await ask({ ver: "acesso" })).adm.totais.fila, 2);
  assert.equal((await ask({ ver: "inicio" })).adm.fila, 2);
  await yes({ fazer: "waitlist", id: ASH });
  const { question, reply } = await yes({ fazer: "waitlist", id: GARY });
  assert.match(question.linhas[0]!, /Gary perde a inscrição, o número e o presente/);
  assert.ok(reply.adm.feito);
  assert.equal(await waitlistTotal(container.rooms!), 0);
  assert.deepEqual(await giftsOf(container.rooms, GARY), []);
  assert.match((await ask({ fazer: "waitlist", id: GARY })).erro!, /não está na waitlist/);

  assert.match((await ask({ fazer: "acesso", modo: "permitir", ids: [ASH, GARY] })).aviso!, /Ash está liberado[\s\S]*Gary está liberado/);
  assert.ok(await container.access!.allowed(GARY));
  assert.match((await ask({ fazer: "acesso", modo: "permitir", ids: [ASH, "Gary"] })).erro!, /Escolha um jogador/);
  assert.ok((await yes({ fazer: "acesso", modo: "remover", id: ASH })).reply.adm.feito);
  assert.deepEqual((await ask({ ver: "acesso" })).adm.fora.map((row: { nome: string; situacao: string }) => [row.nome, row.situacao]), [["Ash", "removed"]]);

  assert.match((await ask({ fazer: "convite", link: "oi" })).erro!, /não é um convite/);
  assert.match((await ask({ fazer: "convite", link: "https://discord.gg/fora" })).erro!, /não está no servidor/);
  assert.ok((await ask({ fazer: "convite", link: "https://discord.gg/certo" })).adm.feito);
  assert.equal(await container.access!.invite(), "https://discord.gg/certo");
  assert.ok((await ask({ fazer: "convite", link: "" })).adm.feito);
  assert.equal(await container.access!.invite(), undefined);
});

test("painel: zerar mostra o que some, exige o código de 4 números, guarda o backup e não passa do lançamento", BEFORE, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "sd-painel-"));
  try {
    const { container, ask, start, give, dms } = await setup(dir);
    for (const id of [ASH, GARY]) await start(id);
    await give(ASH, 25, 12);
    await joinWaitlist(container, container.rooms!, { id: GARY, username: "gary" });
    const first = (await ask({ fazer: "zerar", id: ASH })).adm.confirmar;
    assert.match(first.titulo, /Zerar o jogo de Ash\?/);
    assert.ok(first.digitar && /^\d{4}$/.test(first.codigo));
    const wrong = first.codigo === "1000" ? "1001" : "1000";
    const second = (await ask({ fazer: "zerar", id: ASH, codigo: wrong })).adm.confirmar;
    assert.ok(await container.trainers.find(ASH), "o código errado não apaga e pergunta de novo");
    assert.ok((await ask({ fazer: "zerar", parte: "tudo", codigo: second.codigo })).adm.confirmar, "o código de uma pessoa não serve para tudo");
    assert.ok((await ask({ fazer: "zerar", id: ASH }, ASH)).erro);
    const again = (await ask({ fazer: "zerar", id: ASH })).adm.confirmar.codigo as string;
    assert.match((await ask({ fazer: "zerar", id: ASH, codigo: again })).aviso!, /Zerei o jogo de Ash/);
    assert.equal(await container.trainers.find(ASH), undefined);
    assert.ok(await container.trainers.find(GARY), "os outros ficam");
    assert.ok(dms.some((text) => /antes de zerar/.test(text)));

    const all = (await ask({ fazer: "zerar", parte: "waitlist" })).adm.confirmar.codigo as string;
    assert.ok((await ask({ fazer: "zerar", parte: "waitlist", codigo: all })).adm.feito);
    assert.equal(await waitlistTotal(container.rooms!), 0);
    assert.match((await ask({ fazer: "zerar", parte: "tudo" }, OWNER, LAUNCH_AT)).erro!, /já foi lançado/);
    for (const parte of ["constructor", "", undefined]) assert.match((await ask({ fazer: "zerar", parte })).erro!, /Escolha um jogador/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("painel: os canais, o Prof. Oak, os erros, os lugares e os bans de um servidor", async () => {
  const { container, ask, yes, start } = await setup();
  await start(ASH);
  const view = (await ask({ ver: "servidor" })).adm;
  assert.deepEqual(view.servidores.map((guild: { nome: string }) => guild.nome), ["PowerPoint", "Anotações"], "o oficial vem primeiro");
  assert.deepEqual(view.canais.map((channel: { nome: string }) => channel.nome), ["jogar", "comunicados", "fechado"]);

  assert.match((await ask({ fazer: "canal", servidor: GUILD, tipo: "jogo", canal: PLAY })).aviso!, /PowerPoint: Pronto.*#jogar/);
  assert.equal((await container.guildSettings.get(GUILD)).gameChannelId, PLAY);
  assert.match((await ask({ fazer: "canal", servidor: GUILD, tipo: "avisos", canal: LOCKED })).aviso!, /Falta ao bot/);
  assert.equal((await ask({ ver: "servidor", id: GUILD })).adm.escolhidos[2].falta.length, 2);
  assert.ok((await ask({ fazer: "canal", servidor: GUILD, tipo: "avisos", canal: "" })).adm.feito);
  assert.equal((await container.guildSettings.get(GUILD)).announceChannelId, null);
  assert.match((await ask({ fazer: "canal", servidor: "9", tipo: "jogo", canal: PLAY })).erro!, /não está nesse servidor/);
  assert.match((await ask({ fazer: "canal", servidor: OTHER_GUILD, tipo: "jogo", canal: PLAY })).erro!, /Não achei esse canal/);

  assert.ok((await ask({ fazer: "oak", servidor: GUILD, ligar: false })).adm.feito);
  assert.equal(await oakDisabled(container, GUILD), true);
  assert.match((await ask({ fazer: "erros", servidor: GUILD, canal: LOCKED })).erro!, /Falta ao bot/);
  assert.ok((await ask({ fazer: "erros", servidor: GUILD, canal: PLAY })).adm.feito);
  assert.equal(errorChannelId(), PLAY);
  assert.ok((await ask({ fazer: "erros", servidor: GUILD, canal: "" })).adm.feito);
  assert.equal(errorChannelId(), undefined);

  const place = view.lugares.find((entry: { nome: string }) => entry.nome === "Pokémon Tower").id as string;
  assert.ok((await yes({ fazer: "fechar", servidor: GUILD, lugar: place, tempo: "2h", motivo: "evento" })).reply.adm.feito);
  assert.match((await ask({ fazer: "fechar", servidor: GUILD, lugar: place, id: ASH, tempo: "" })).aviso!, /Barrei Ash de Pokémon Tower/);
  assert.match((await ask({ fazer: "fechar", servidor: GUILD, lugar: place, id: ASH, global: true })).erro!, /um servidor de cada vez/);
  assert.match((await ask({ fazer: "fechar", servidor: GUILD, lugar: "nada" })).erro!, /Escolha um lugar/);
  assert.ok((await container.moderation!.closedMaps(GARY, GUILD)).size > 1, "todos os andares fecham");
  assert.equal((await container.moderation!.closedMaps(GARY, OTHER_GUILD)).size, 0);
  assert.ok((await ask({ fazer: "abrir", servidor: GUILD, lugar: place })).adm.feito);
  assert.ok((await ask({ fazer: "abrir", servidor: GUILD, lugar: place, id: ASH })).adm.feito);
  assert.match((await ask({ fazer: "abrir", servidor: GUILD, lugar: place })).erro!, /já está aberto/);

  assert.match((await yes({ fazer: "banir", id: ASH, servidor: GUILD, tempo: "1d" })).question.linhas[0]!, /só em PowerPoint/);
  assert.equal(await container.moderation!.banOf(ASH, OTHER_GUILD), undefined, "o ban de um servidor não vale nos outros");
  const now = (await ask({ ver: "servidor", id: GUILD })).adm;
  assert.deepEqual(now.banidos.map((ban: { nome: string; global: boolean }) => [ban.nome, ban.global]), [["Ash", false]]);
  assert.match(now.registro[0].texto, /baniu Ash/);
  assert.match((await ask({ fazer: "desbanir", id: ASH })).erro!, /aba Servidor/);
  assert.ok((await ask({ fazer: "desbanir", id: ASH, servidor: GUILD })).adm.feito);
});

test("painel: o teaser só sai depois do sim, no canal escolhido, e avisa se já está lá", BEFORE, async () => {
  const { ask, yes, sent } = await setup();
  const order = { fazer: "teaser", servidor: GUILD, canal: NEWS };
  assert.match((await ask({ ...order, canal: LOCKED })).erro!, /Falta ao bot em #fechado/);
  const { question, reply } = await yes(order);
  assert.match(question.titulo, /#comunicados/);
  assert.match(question.linhas.join(" "), /PowerPoint.*cargo Comunidade e mais ninguém/);
  assert.match(reply.aviso!, /Mandei o teaser em #comunicados/);
  assert.deepEqual(sent, [{ channel: NEWS, mentions: { parse: [], roles: [COMMUNITY_ROLE] } }]);
  assert.match((await ask(order)).adm.confirmar.linhas.at(-1), /já está nesse canal/);
  assert.equal(sent.length, 1);
  assert.match((await ask(order, OWNER, LAUNCH_AT)).erro!, /já foi lançado/);
});

test("painel: o Mystery Gift do rascunho ao encerrado", async () => {
  const { container, ask, yes } = await setup();
  const card = { fazer: "rascunho", tipo: "card", titulo: "Presente de Mew", subtitulo: "SlideDex", texto: "Um Mew para quem joga.", dias: "7", cor: "2", premio: { tipo: "pokemon", especie: "mew", nivel: "10", golpes: "Psychic", ot: "EVENTO", otid: "" } };
  assert.match((await ask({ ...card, titulo: "" })).erro!, /título/);
  assert.match((await ask({ ...card, premio: { ...card.premio, golpes: "Nada" } })).erro!, /golpe/);
  assert.equal((await ask({ ver: "eventos" })).adm.lista.length, 0, "o erro não deixa um rascunho pela metade");
  const made = await ask(card);
  const id = made.adm.id as number;
  const one = (await ask({ ver: "eventos", id: String(id) })).adm.aberto;
  assert.match(one.imagem, /^data:image\/png;base64,iVBOR/);
  assert.deepEqual([one.titulo, one.pokemon.nome, one.pokemon.otid, one.dias, one.cor], ["Presente de Mew", "Mew", String(id), "7", 2]);
  assert.ok((await ask({ ...card, id, premio: { tipo: "item", item: "rare-candy", quantidade: "3" } })).adm.feito);
  assert.deepEqual((await container.mysteryGifts!.find(id))!.reward, { kind: "item", item: "rare-candy", quantity: 3 });
  assert.match((await yes({ fazer: "publicar", id })).question.linhas[0]!, /Rare Candy ×3/);
  assert.equal((await container.mysteryGifts!.receivable("card")).length, 1);
  assert.match((await ask({ ...card, id })).erro!, /Só dá para mudar um rascunho/);
  assert.ok((await yes({ fazer: "encerrar", id })).reply.adm.feito);
  assert.equal((await container.mysteryGifts!.receivable("card")).length, 0);

  const empty = (await ask({ ...card, premio: undefined })).adm.id as number;
  assert.match((await ask({ fazer: "publicar", id: empty })).erro!, /Escolha o prêmio/);
  assert.ok((await yes({ fazer: "descartar", id: empty })).reply.adm.feito);
  const news = (await ask({ fazer: "rascunho", tipo: "news", titulo: "Novidade", texto: "Hoje tem raid.", cor: 0, premio: card.premio })).adm.id as number;
  assert.equal((await container.mysteryGifts!.find(news))!.reward, null, "a notícia não leva prêmio");
  assert.ok((await yes({ fazer: "publicar", id: news })).reply.adm.feito);
});
