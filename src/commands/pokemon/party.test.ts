import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { CommandRegistry } from "../../core/commands/CommandRegistry.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import bag from "../bag/bag.js";
import { buildButtons, buildCommands } from "../index.js";
import party, { partyActionButton } from "./party.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const ME = "100000000000000001";

type Sent = { content?: string; components: { toJSON(): unknown }[] };
const textOf = (payload: Sent) => (payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()));

async function setup(species: number[] = [1, 4, 7]) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bagRepo = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bagRepo);
  const synced: string[] = [];
  game.onPartyOrder = (userId) => synced.push(userId);
  const container = {
    gameData: data,
    text,
    sprites,
    trainers,
    pokemon,
    bag: bagRepo,
    game,
    battles: new BattleRepository(db),
    campaigns: new CampaignRepository(db),
    emojis: new EmojiRegistry(),
    config: { discord: { prefix: "." } },
    logger: { info() {}, warn() {} },
  } as unknown as Container;
  await game.register(ME, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  for (const [i, dex] of species.entries()) await game.addPokemon(ME, createPokemon(data, { species: dex, level: 5 + i, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(i + 1)), null);
  const run = async (command: typeof party, line: string) => {
    const replies: string[] = [];
    const message = { author: { id: ME, username: "ash" }, guildId: null, reply: async (payload: Sent) => (replies.push(textOf(payload)), { edit: async () => undefined }) };
    await command.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies.join("\n");
  };
  const order = async () => (await game.party(ME)).map((owned) => owned.data.species);
  return { container, run, order, synced };
}

test(".info e .usar saíram: o resumo é o .equipe info e o uso de item é o .mochila usar", () => {
  const registry = new CommandRegistry(buildCommands());
  for (const name of ["info", "i", "usar", "use"]) assert.equal(registry.resolve(name), undefined, name);
  for (const name of ["equipe", "pokemon", "party", "time"]) assert.equal(registry.resolve(name)?.name, "equipe", name);
  assert.equal(registry.resolve("mochila")?.name, "mochila");
  // as páginas do resumo e a tela de usar item continuam respondendo nas mensagens já mandadas
  const prefixes = buildButtons().map((button) => button.prefix);
  for (const prefix of ["psum", "partyact", "use", "usesel", "usecur"]) assert.ok(prefixes.includes(prefix), prefix);
});

test(".equipe lider e .equipe posicao: mudam a ordem pela posição na equipe e avisam o site", async () => {
  const { run, order, synced } = await setup();
  assert.match(await run(party, "lider 3"), /Squirtle.*agora é o primeiro da equipe/);
  assert.deepEqual(await order(), [7, 1, 4]);
  assert.match(await run(party, "posicao 1 2"), /Squirtle.*Bulbasaur.*trocaram de lugar \(posições 1 e 2\)/);
  assert.deepEqual(await order(), [1, 7, 4]);
  assert.match(await run(party, "posição 3 1"), /trocaram de lugar/);
  assert.deepEqual(await order(), [4, 7, 1]);
  assert.deepEqual(synced, [ME, ME, ME]);

  assert.match(await run(party, "lider 1"), /já é o primeiro da equipe/);
  assert.match(await run(party, "posicao 1 5"), /Só tem 3 Pokémon na equipe\./);
  assert.match(await run(party, "lider 4"), /Só tem 3 Pokémon na equipe\./);
  assert.match(await run(party, "posicao 1"), /Use `\.equipe posicao <posição> <posição>`, por exemplo `\.equipe posicao 1 2`/);
  assert.match(await run(party, "posicao 2 2"), /duas posições diferentes/);
  assert.match(await run(party, "lider 7"), /Use `\.equipe lider <posição>`/);
  assert.match(await run(party, "lider abc"), /Use `\.equipe lider <posição>`/);
  assert.match(await run(party, "pikachu"), /\.dex pikachu/);
  assert.match(await run(party, "depositar 2"), /PC do Centro Pokémon/);
  assert.deepEqual(await order(), [4, 7, 1]);
  assert.equal(synced.length, 3);
});

test("tela da equipe: ao escolher um Pokémon, Tornar líder e Trocar (com quem, pelo select) mudam a ordem ali mesmo", async () => {
  const { container, run, order, synced } = await setup();
  const team = await container.game.party(ME);
  const card = await run(party, "");
  assert.ok(card.includes("partyact:" + ME + ":" + team[0]!.id + ":trocar"), "o primeiro troca de lugar");
  assert.ok(!card.includes(":lider\""), "o primeiro já é o líder");
  const press = async (id: string, values?: string[], user = ME) => {
    const out: { edit?: string; reply?: string } = {};
    const interaction = {
      user: { id: user, username: "ash" },
      guildId: null,
      isStringSelectMenu: () => Boolean(values),
      isButton: () => !values,
      values,
      deferUpdate: async () => undefined,
      editReply: async (payload: Sent) => void (out.edit = textOf(payload)),
      reply: async (payload: Sent) => void (out.reply = textOf(payload)),
    };
    await partyActionButton.execute(interaction as never, id.split(":").slice(1), container);
    return out;
  };
  // líder: o terceiro vai para a frente e a tela volta com o aviso e o cursor nele
  const lead = await press("partyact:" + ME + ":" + team[2]!.id + ":lider");
  assert.match(lead.edit!, /Squirtle.*agora é o primeiro da equipe/);
  assert.deepEqual(await order(), [7, 1, 4]);
  // trocar: a tela pergunta com quem (sem ele mesmo no select) e o select troca os dois
  const asking = await press("partyact:" + ME + ":" + team[0]!.id + ":trocar");
  assert.ok(asking.edit!.includes('"custom_id":"partyact:' + ME + ":" + team[0]!.id + ':swap"'));
  assert.ok(!asking.edit!.includes('"value":"' + team[0]!.id + '"'), "não troca com ele mesmo");
  assert.ok(asking.edit!.includes("partyact:" + ME + ":" + team[0]!.id + ":party"), "dá para cancelar");
  const swapped = await press("partyact:" + ME + ":" + team[0]!.id + ":swap", [String(team[1]!.id)]);
  assert.match(swapped.edit!, /Bulbasaur.*Charmander.*trocaram de lugar \(posições 2 e 3\)/);
  assert.deepEqual(await order(), [7, 4, 1]);
  assert.deepEqual(synced, [ME, ME]);
  // de outra pessoa não mexe; na batalha, avisa só para quem clicou
  assert.match((await press("partyact:" + ME + ":" + team[0]!.id + ":lider", undefined, "200000000000000002")).reply!, /não é sua/);
  await container.campaigns.save(ME, { map: "MAP_PALLET_TOWN", battle: { kind: "wild", early: false } } as never);
  assert.match((await press("partyact:" + ME + ":" + team[0]!.id + ":lider")).reply!, /numa batalha/);
  assert.deepEqual(await order(), [7, 4, 1]);
});

test(".equipe posicao: não muda a ordem na batalha, no Cable Club, no meio de algo no .jogar nem viajando", async () => {
  const { container, run, order, synced } = await setup();
  const blocked = async (state: object, pattern: RegExp) => {
    await container.campaigns.save(ME, { map: "MAP_PALLET_TOWN", ...state } as never);
    assert.match(await run(party, "posicao 1 2"), pattern);
    assert.match(await run(party, "lider 2"), pattern);
    assert.deepEqual(await order(), [1, 4, 7]);
  };
  await blocked({ battle: { kind: "wild", early: false } }, /numa batalha/);
  await blocked({ link: { mode: "trade" } }, /Cable Club/);
  await blocked({ script: { stack: [], pause: { kind: "link", mode: "trade" } } }, /Cable Club/);
  await blocked({ journey: { key: "x", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "c", guildId: null, clock: 0, until: Date.now() + 60_000, steps: 0, startedAt: 0 } }, /viajando agora.*\.viagem/);
  await blocked({ script: { stack: [{ label: "PalletTown_EventScript_Sign", pc: 0 }], pause: { kind: "party", purpose: "daycare" } } }, /Termine o que está aberto no `\.jogar`/);
  assert.equal(synced.length, 0);
  // a viagem parada (sem a próxima parada marcada) e o jogo livre deixam
  await container.campaigns.save(ME, { map: "MAP_PALLET_TOWN", journey: { key: "x", label: "Viridian City", map: "MAP_VIRIDIAN_CITY", channelId: "c", guildId: null, clock: 0, steps: 0, startedAt: 0 } } as never);
  assert.match(await run(party, "posicao 1 2"), /trocaram de lugar/);
  assert.deepEqual(await order(), [4, 1, 7]);
  // o resumo e o item não mudam a ordem: valem mesmo no meio de algo
  await container.campaigns.save(ME, { map: "MAP_PALLET_TOWN", script: { stack: [], pause: { kind: "mart", items: [] } } } as never);
  assert.match(await run(party, "info 1"), /psum:/);
});

test(".equipe info: o resumo é da posição na equipe, não do número de captura; sem número, um select pergunta qual", async () => {
  const { container, run } = await setup();
  const team = await container.game.party(ME);
  await container.game.arrangeParty(ME, 0, 2);
  const summary = await run(party, "info 1");
  // as páginas são do Squirtle (agora o primeiro); os outros só aparecem no anterior e no próximo da equipe
  assert.ok(summary.includes("psum:" + ME + ":" + team[2]!.id + ":skills:"), "o primeiro da equipe agora é o Squirtle");
  assert.ok(!summary.includes("psum:" + ME + ":" + team[0]!.id + ":skills:"));
  const picker = await run(party, "info");
  assert.ok(picker.includes('"custom_id":"partyact:' + ME + ':0:pick"'));
  for (const owned of team) assert.ok(picker.includes('"value":"' + owned.id + '"'), String(owned.id));
  assert.match(picker, /"label":"1\. Squirtle · Nv\. 7"/);
  assert.match(await run(party, "resumo 2"), /psum:/);
  assert.match(await run(party, "info 4"), /Só tem 3 Pokémon na equipe\./);
  assert.match(await run(party, "info 0"), /Use `\.equipe info <posição>`/);
  assert.match(await run(party, "item 2"), /held:/);
});

test(".equipe pelo nome: info, lider e posicao aceitam o nome (com erro de digitação também)", async () => {
  const { container, run, order } = await setup();
  const team = await container.game.party(ME);
  const squirtle = team.find((owned) => owned.data.species === 7 || String(owned.data.species) === "squirtle")!;
  assert.ok(squirtle, "o Squirtle está na equipe");
  assert.ok((await run(party, "info squirtle")).includes("psum:" + ME + ":" + squirtle.id + ":"));
  assert.match(await run(party, "lider squirtel"), /Squirtle.*agora é o primeiro da equipe/);
  assert.equal((await order())[0], 7);
});


test(".mochila usar: a posição é a da equipe, com aviso quando ela está vazia", async () => {
  const { container, run } = await setup([1, 4]);
  await container.bag.add(ME, "potion", 1);
  assert.match(await run(bag, "usar potion 3"), /Só tem 2 Pokémon na equipe\./);
  assert.match(await run(bag, "usar"), /Use `\.mochila usar <item> \[posição na equipe\]`, por exemplo `\.mochila usar potion 1`/);
  // sem a posição, a tela de equipe do item pergunta em qual
  assert.match(await run(bag, "usar potion"), new RegExp("usecur:" + ME + ":potion"));
});
