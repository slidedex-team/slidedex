import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { Client } from "discord.js";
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
import { ownerPanel } from "./panel.js";

const data = await GameData.load();
const OWNER = "100000000000000001";
const PARTNER = "100000000000000009";
const ASH = "200000000000000002";
const GARY = "200000000000000003";
type Reply = { erro?: string; aviso?: string; adm?: any };

async function setup(dir = path.join(os.tmpdir(), "slidedex-sem-backup")) {
  const db = await openDatabase("memory:");
  const [trainers, pokemon, bag, rooms] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new RoomRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const isOwner = (id: string) => id === OWNER || id === PARTNER;
  const posts: string[] = [];
  const channel = { isSendable: () => true, isTextBased: () => true, send: async (payload: { components: { toJSON(): unknown }[] }) => (posts.push(JSON.stringify(payload.components.map((part) => part.toJSON()))), { id: String(posts.length) }), messages: { edit: async () => {}, delete: async () => {} } };
  const names: Record<string, string> = { [OWNER]: "Ueslei", [PARTNER]: "Erick", [ASH]: "Ash", [GARY]: "Gary" };
  const client = {
    ws: { ping: 42 },
    guilds: { cache: new Map([["g1", {}]]) },
    channels: { fetch: async () => channel },
    users: { fetch: async (id: string) => (names[id] ? { username: names[id]!.toLowerCase(), globalName: names[id], displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png", send: async () => undefined } : Promise.reject(new Error("não achei"))) },
  } as unknown as Client;
  const container = {
    config: { discord: { prefix: "." }, site: { url: "http://127.0.0.1:9" }, memoryLimitMb: 1024 },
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
    guildSettings: { withAnnouncements: async () => [{ guildId: "g1", announceChannelId: "c1" }] },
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
  return { container, client, posts, give, start, ask, yes };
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
