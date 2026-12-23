import assert from "node:assert/strict";
import { test } from "node:test";
import { ApplicationCommandOptionType, MessageFlags } from "discord.js";
import type { Container } from "../core/container.js";
import { CommandRegistry } from "../core/commands/CommandRegistry.js";
import { readOptions } from "../core/slash/options.js";
import { slashPayload } from "../core/slash/register.js";
import { autocompleteChoices, cleanChoices, runSlashCommand } from "../core/slash/run.js";
import { displayTextSize, markTipShown, MAX_DISPLAY_TEXT, offerSlashTip, resetTips, tipDue, tipText, withTip } from "../core/slash/tip.js";
import type { SlashOptions } from "../core/slash/types.js";
import { openDatabase } from "../db/client.js";
import { BagRepository } from "../db/repositories/BagRepository.js";
import { BattleRepository } from "../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../db/repositories/TrainerRepository.js";
import { createPokemon } from "../domain/pokemon/create.js";
import { seededRng } from "../domain/pokemon/rng.js";
import { EmojiRegistry } from "../modules/emojis/EmojiRegistry.js";
import { GameData } from "../modules/gamedata/GameData.js";
import { Translations } from "../modules/i18n/Translations.js";
import { SpriteRepository } from "../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../modules/trainers/TrainerService.js";
import { errorNotice, noticeCard } from "../modules/ui/v2.js";
import { buildCommands } from "./index.js";
import { bagChoices, partyChoices } from "./slashChoices.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const ME = "100000000000000001";
const commands = buildCommands();
const registry = new CommandRegistry(commands);
const slash = (name: string) => registry.resolveSlash(name)!.slash!;
const sub = (subcommand: string | undefined, values: SlashOptions["values"] = {}): SlashOptions => ({ group: undefined, subcommand, values });

test("barra: os comandos em pt-BR, nomes válidos no Discord, descrições curtas e sem travessão", () => {
  const payload = slashPayload(commands);
  const names = payload.map((command) => command.name).sort();
  assert.deepEqual(names, ["adm", "ajuda", "batalha", "cadastro", "conquistas", "conversa", "equipe", "estado", "evento", "exportar", "jogar", "missoes", "mochila", "oak", "perfil", "pokedex", "ranking", "relogio", "site"]);
  const json = JSON.stringify(payload);
  assert.ok(!json.includes("—"), "sem travessão longo");
  const walk = (entry: { name: string; description: string; options?: unknown[] }) => {
    assert.match(entry.name, /^[a-z0-9_-]{1,32}$/, entry.name);
    assert.ok(entry.description.length >= 1 && entry.description.length <= 100, entry.name + ": " + entry.description);
    for (const option of (entry.options ?? []) as (typeof entry)[]) walk(option);
  };
  for (const command of payload) walk(command as never);
  for (const name of ["adm", "evento"]) assert.equal(payload.find((command) => command.name === name)?.default_member_permissions, "32", name + " só para quem gerencia o servidor");
  for (const command of payload) assert.deepEqual(command.contexts, [0], command.name + " só em servidor");
});

test("barra: as opções viram os args do comando com ponto", () => {
  assert.deepEqual(slash("equipe").args!(sub("ver")), []);
  assert.deepEqual(slash("equipe").args!(sub("info", { posicao: 2 })), ["info", "2"]);
  assert.deepEqual(slash("equipe").args!(sub("info")), ["info"]);
  assert.deepEqual(slash("equipe").args!(sub("lider", { posicao: 3 })), ["lider", "3"]);
  assert.deepEqual(slash("equipe").args!(sub("posicao", { de: 1, para: 2 })), ["posicao", "1", "2"]);
  assert.deepEqual(slash("mochila").args!(sub("usar", { item: "potion", posicao: 1 })), ["usar", "potion", "1"]);
  assert.deepEqual(slash("mochila").args!(sub("ver", { bolso: "bolas" })), ["bolas"]);
  assert.deepEqual(slash("perfil").args!(sub(undefined, { jogador: "100000000000000002" })), ["<@100000000000000002>"]);
  assert.deepEqual(slash("perfil").args!(sub(undefined)), []);
  assert.deepEqual(slash("pokedex").args!(sub(undefined, { especie: "25" })), ["25"]);
  assert.deepEqual(slash("ranking").args!(sub(undefined, { categoria: "badges" })), ["badges"]);
  assert.deepEqual(slash("adm").args!(sub("item", { acao: "dar", jogador: "100000000000000002", item: "poke-ball", quantidade: "10" })), ["item", "dar", "<@100000000000000002>", "poke-ball", "10"]);
  assert.deepEqual(slash("adm").args!(sub("pokemon", { jogador: "100000000000000002", especie: "mr-mime", nivel: 30, shiny: true })), ["pokemon", "dar", "<@100000000000000002>", "mr-mime", "30", "shiny"]);
  assert.deepEqual(slash("adm").args!(sub("erros", { desligar: true })), ["erros", "off"]);
  const canais = (subcommand: string, values: SlashOptions["values"] = {}): SlashOptions => ({ group: "canais", subcommand, values });
  assert.deepEqual(slash("adm").args!(canais("ver")), ["canais"]);
  assert.deepEqual(slash("adm").args!(canais("jogo", { canal: "100000000000000003" })), ["canais", "jogo", "<#100000000000000003>"]);
  assert.deepEqual(slash("adm").args!(canais("jogo")), ["canais", "jogo", "aqui"]);
  assert.deepEqual(slash("adm").args!(canais("aparicoes", { canal: "100000000000000003", minutos: 15 })), ["canais", "aparicoes", "<#100000000000000003>", "15"]);
  assert.deepEqual(slash("adm").args!(canais("avisos", { desligar: true, canal: "100000000000000003" })), ["canais", "avisos", "off"]);
  assert.deepEqual(slash("adm").args!(sub("comando", { texto: "canais jogo", canal: "100000000000000003" })), ["canais", "jogo", "<#100000000000000003>"]);
  assert.equal(slash("jogar").visibility, "public");
  assert.equal(slash("batalha").visibility, "public");
  assert.equal(slash("equipe").visibility ?? "personal", "personal");
});

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data,
    text,
    sprites,
    trainers,
    pokemon,
    bag,
    game,
    battles: new BattleRepository(db),
    campaigns: new CampaignRepository(db),
    emojis: new EmojiRegistry(),
    config: { discord: { prefix: "." } },
    logger: { info() {}, warn() {}, error() {}, debug() {} },
    permissions: { isOwner: () => false },
  } as unknown as Container;
  await game.register(ME, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  for (const [i, dex] of [1, 4, 7].entries()) await game.addPokemon(ME, createPokemon(data, { species: dex, level: 5 + i, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(i + 1)), null);
  await bag.add(ME, "potion", 3);
  await bag.add(ME, "poke-ball", 5);
  return container;
}

type Call = { method: string; options?: Record<string, unknown> };

function interaction(commandName: string, options: unknown[]) {
  const calls: Call[] = [];
  let next = 1;
  const message = () => ({ id: "m" + next++, channelId: "c1" });
  return {
    calls,
    commandName,
    options: { data: options },
    id: "i1",
    user: { id: ME, username: "ash", displayName: "Ash" },
    member: null,
    guild: null,
    guildId: null,
    channel: null,
    channelId: "c1",
    createdTimestamp: Date.now(),
    createdAt: new Date(),
    client: { users: { fetch: async () => undefined }, channels: { cache: new Map(), fetch: async () => null } },
    deferReply: async (options: Record<string, unknown>) => void calls.push({ method: "deferReply", options }),
    reply: async (options: Record<string, unknown>) => (calls.push({ method: "reply", options }), { resource: { message: message() } }),
    editReply: async (options: Record<string, unknown>) => (calls.push({ method: "editReply", options }), message()),
    followUp: async (options: Record<string, unknown>) => (calls.push({ method: "followUp", options }), message()),
    deleteReply: async () => void calls.push({ method: "deleteReply" }),
    fetchReply: async () => message(),
  };
}

const textOf = (call: Call | undefined) => String(call?.options?.content ?? "") + JSON.stringify((call?.options?.components as { toJSON(): unknown }[] | undefined)?.map((part) => part.toJSON()) ?? []);

test("/equipe lider posicao:3 roda o mesmo handler do .equipe lider 3, reservado e só para quem usou", async () => {
  const container = await setup();
  const fake = interaction("equipe", [{ name: "lider", type: ApplicationCommandOptionType.Subcommand, options: [{ name: "posicao", type: ApplicationCommandOptionType.Integer, value: 3 }] }]);
  await runSlashCommand({ commands: registry, container } as never, fake as never);
  assert.deepEqual(fake.calls.map((call) => call.method), ["deferReply", "editReply"]);
  assert.deepEqual(fake.calls[0]?.options, { flags: MessageFlags.Ephemeral });
  assert.ok(textOf(fake.calls[1]).includes("agora é o primeiro da equipe"));
  assert.deepEqual((await container.game.party(ME)).map((owned) => owned.data.species), [7, 1, 4]);
});

test("/equipe: erro no handler vira aviso só para quem usou", async () => {
  const container = await setup();
  const broken = { ...container, game: { party: async () => Promise.reject(new Error("caiu")) } } as unknown as Container;
  const fake = interaction("equipe", [{ name: "lider", type: ApplicationCommandOptionType.Subcommand, options: [{ name: "posicao", type: ApplicationCommandOptionType.Integer, value: 2 }] }]);
  await runSlashCommand({ commands: registry, container: broken } as never, fake as never);
  assert.ok(textOf(fake.calls.at(-1)).includes("Algo deu errado"));
});

test("autocompletar: a equipe com posição e nome, e os itens da mochila com a quantidade", async () => {
  const container = await setup();
  const party = await partyChoices(container, ME, "");
  assert.deepEqual(party.map((choice) => choice.value), [1, 2, 3]);
  assert.match(party[0]!.name, /^1\. Bulbasaur · Nv\. 5$/);
  assert.deepEqual((await partyChoices(container, ME, "squ")).map((choice) => choice.value), [3]);
  const bag = await bagChoices(container, ME, "pot");
  assert.deepEqual(bag, [{ name: data.item("potion")!.displayName + " ×3", value: "potion" }]);
  const focus = { name: "item", value: "", subcommand: "usar", options: readOptions([]) };
  const fromCommand = await autocompleteChoices(registry.resolveSlash("mochila"), focus, { userId: ME, guild: null, container });
  assert.equal(fromCommand.length, 2);
});

test("autocompletar: demorou, lista vazia; o que o Discord recusaria sai", async () => {
  const slow = { name: "x", description: "", execute: async () => undefined, slash: { data: { name: "x", toJSON: () => ({ name: "x", description: "x" }) }, autocomplete: () => new Promise<never>(() => undefined) } };
  const focus = { name: "a", value: "", subcommand: undefined, options: readOptions([]) };
  assert.deepEqual(await autocompleteChoices(slow as never, focus, { userId: ME, guild: null, container: {} as Container }, 10), []);
  const cleaned = cleanChoices([{ name: "x".repeat(120), value: "a" }, { name: " ", value: "b" }, { name: "ok", value: "c".repeat(101) }, ...Array.from({ length: 30 }, (_, i) => ({ name: "n" + i, value: i }))]);
  assert.equal(cleaned.length, 25);
  assert.equal(cleaned[0]!.name.length, 100);
});

test("dica: no comando com ponto, uma vez por pessoa por dia, no pé do cartão", async () => {
  resetTips();
  const equipe = registry.resolve("equipe")!;
  const now = Date.parse("2026-12-19T15:00:00Z");
  const sent: unknown[] = [];
  const message = () => ({ author: { id: ME }, reply: async (payload: unknown) => void sent.push(payload) }) as never;
  const first = message();
  offerSlashTip(first, equipe, now);
  await (first as { reply(payload: unknown): Promise<void> }).reply(errorNotice("erro"));
  assert.ok(!JSON.stringify(sent[0]).includes("Dica"), "aviso de texto não leva a dica");
  assert.ok(tipDue(equipe, ME, now), "e ela continua para a próxima");
  const second = message();
  offerSlashTip(second, equipe, now);
  await (second as { reply(payload: unknown): Promise<void> }).reply(noticeCard("equipe"));
  const tipped = sent[1] as { components: { toJSON(): { content?: string } }[] };
  assert.equal(tipped.components.at(-1)?.toJSON().content, tipText("equipe"));
  assert.ok(tipText("equipe").includes("Dica: use /equipe, a resposta fica só para você"));
  assert.ok(!tipDue(equipe, ME, now), "já mostrou hoje");
  assert.ok(tipDue(equipe, ME, now + 86_400_000), "amanhã de novo");
  assert.ok(!tipDue(registry.resolve("jogar")!, "outro", now), "o /jogar é público: sem a dica");
  markTipShown("outro", now);
  assert.ok(!tipDue(equipe, "outro", now));
  assert.equal(withTip({ components: Array.from({ length: 40 }, () => ({ toJSON: () => ({ type: 10 }) })), flags: MessageFlags.IsComponentsV2 }, "equipe"), undefined, "cartão cheio fica sem a dica");
  // o Discord recusa a mensagem inteira com mais de 4000 caracteres de texto (o .ajuda do dono quebrou assim)
  const long = { components: [{ toJSON: () => ({ type: 17, components: [{ type: 10, content: "x".repeat(MAX_DISPLAY_TEXT - 20) }] }) }], flags: MessageFlags.IsComponentsV2 };
  assert.equal(displayTextSize(long.components), MAX_DISPLAY_TEXT - 20);
  assert.equal(withTip(long, "ajuda"), undefined, "texto quase no limite fica sem a dica");
});
