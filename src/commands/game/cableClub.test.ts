import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import type { ComponentInteraction } from "../../core/interactions/types.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { arrive, destinations, mapEntry, reachable, settle } from "../../modules/campaign/engine.js";
import { answerScript } from "../../modules/campaign/script.js";
import { openSession, saveSession, withCampaignLock, type Session } from "../../modules/campaign/service.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { cableSelect, cableTick, seatLeave } from "./cableClub.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  for (const [index, id] of ["u1", "u2"].entries()) {
    await game.register(id, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    for (const species of [25, 1]) await game.addPokemon(id, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: index + 1 }), null);
    await saveSession((await openSession(container, id, id, null)) as Session);
    // jogando agora (meet.ts isPresent)
    await trainers.touch(id);
  }
  return container;
}

/** O canal e a interação do Discord: o que foi mandado fica guardado. */
function discord(picked: string[] = []) {
  const sent: { content?: string; mentions?: string[]; text: string }[] = [];
  const record = (payload: { content?: string; components?: unknown[]; allowedMentions?: { users?: string[] } }) => {
    sent.push({ ...(payload.content ? { content: payload.content } : {}), mentions: payload.allowedMentions?.users ?? [], text: payload.content ?? JSON.stringify((payload.components ?? []).map((component) => (component as { toJSON?(): unknown }).toJSON?.() ?? component)) });
    return { id: "m" + sent.length, channelId: "c" };
  };
  const channel = { isSendable: () => true, send: async (payload: never) => record(payload) };
  const client = { users: { fetch: async (id: string) => ({ id, username: id, displayName: id }) }, guilds: { cache: new Map() }, channels: { fetch: async () => channel } };
  const interaction = {
    client,
    guild: null,
    guildId: null,
    channelId: "c",
    users: new Map(picked.map((id) => [id, { id, bot: false, displayName: id }])),
    followUp: async (payload: never) => record(payload),
  } as unknown as ComponentInteraction;
  return { sent, interaction };
}

async function open(container: Container, id: string): Promise<Session> {
  return (await openSession(container, id, id === "u1" ? "Ash" : "Gary", null)) as Session;
}

/** Na frente do balcão da atendente da direita do 2º andar (o Cable Club), com a Pokédex. */
async function atCounter(container: Container, id: string): Promise<Session> {
  const session = await open(container, id);
  session.state.flags.push("FLAG_SYS_POKEDEX_GET");
  session.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 2;
  await mapEntry.enterMap(session.host, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F", 10, 4, "up");
  await settle(session.host);
  const attendant = session.host.world.maps.MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F!.objects.find((object) => object.script === "Common_EventScript_DirectCornerAttendant")!;
  await arrive(session.host, { kind: "talk", object: attendant.id });
  return session;
}

/** A pausa de agora sem o estreitamento de tipo de um assert anterior. */
const pauseKind = (session: Session) => session.state.script?.pause?.kind;
const texts = (session: Session) => session.state.frames.map((frame) => frame.text).join("\n");
/** Espera o que foi feito no jogo do outro (cada um na sua vez). */
const flush = (id: string) => withCampaignLock(id, async () => undefined);

/** Trade Center, "Sim" para salvar: o cabo espera (LINKUP). */
async function chooseTradeCenter(session: Session): Promise<void> {
  await answerScript(session.host, 0, mapEntry);
  assert.match(texts(session), /Quer salvar o jogo\?/);
  await answerScript(session.host, 1, mapEntry);
}

test("Cable Club: salvar antes de ligar o cabo; dizendo Não, a atendente se despede", async () => {
  const container = await setup();
  const ash = await atCounter(container, "u1");
  await answerScript(ash.host, 0, mapEntry);
  assert.deepEqual(ash.state.script?.pause, { kind: "yesno", multichoice: false, save: true });
  ash.state.frames = [];
  await answerScript(ash.host, 0, mapEntry);
  assert.equal(ash.state.script, undefined);
  assert.match(texts(ash), /Volte sempre/);

  const again = await atCounter(container, "u1");
  await chooseTradeCenter(again);
  assert.match(texts(again), /Ash salvou o jogo\.[\s\S]*Aguarde, por favor/);
  assert.equal(again.state.script?.pause?.kind, "link");
});

test("Cable Club: os dois falam com a atendente, entram no Trade Center, sentam, a troca abre e quem sai leva o outro", async () => {
  const container = await setup();
  // Ash chama o Gary e espera no cabo; o aviso vai para o canal marcando o Gary
  const ash = await atCounter(container, "u1");
  await chooseTradeCenter(ash);
  const call = discord(["u2"]);
  const chosen = await cableSelect(ash, call.interaction as never, ash.state.script!.pause as never);
  assert.deepEqual(ash.state.script?.pause, { kind: "link", mode: "trade", waiting: ["u2"] });
  for (const post of chosen.posts) await post(call.interaction);
  assert.deepEqual(call.sent[0]?.mentions, ["u2"]);
  assert.match(call.sent[0]!.text, /Trade Center/);
  await saveSession(ash);

  // o Gary escolhe o mesmo: o cabo liga sozinho e os dois entram, cada um no seu lado da porta
  const gary = await atCounter(container, "u2");
  await chooseTradeCenter(gary);
  gary.state.frames = [];
  const channel = discord();
  await cableTick(gary, channel.interaction);
  await saveSession(gary);
  assert.equal(gary.state.map, "MAP_TRADE_CENTER");
  assert.deepEqual([gary.state.player.x, gary.state.player.y], [6, 8]);
  assert.match(texts(gary), /Pode entrar/);
  assert.deepEqual(gary.state.link?.members, ["u1", "u2"]);
  await flush("u1");
  const ashIn = await open(container, "u1");
  assert.equal(ashIn.state.map, "MAP_TRADE_CENTER");
  assert.deepEqual([ashIn.state.player.x, ashIn.state.player.y], [5, 8]);
  assert.equal(ashIn.state.link?.id, 0);
  assert.deepEqual(channel.sent[0]?.mentions, ["u1"], "a tela nova do Ash vai para o canal marcando ele");

  // a sala: as duas cadeiras, a atendente e a saída; a cadeira de quem já está nela some do menu
  ashIn.state.frames = [];
  const labels = destinations(ashIn.host).map((destination) => destination.label);
  assert.ok(labels.includes("Sentar à esquerda") && labels.includes("Sentar à direita") && labels.includes("Sair da sala"));
  const seat0 = destinations(ashIn.host).find((destination) => destination.key === "seat:0")!;
  ashIn.state.player = { ...ashIn.state.player, x: 4, y: 5 };
  await arrive(ashIn.host, seat0.goals[0]!.arrival);
  assert.equal(ashIn.state.script?.pause?.kind, "seat");
  assert.equal(ashIn.state.player.facing, "right");
  ashIn.state.frames = [];
  await cableTick(ashIn, discord().interaction);
  assert.equal(ashIn.state.script?.pause?.kind, "seat", "sozinho, continua esperando");
  await saveSession(ashIn);

  const garyIn = await open(container, "u2");
  garyIn.state.frames = [];
  await cableTick(garyIn, discord().interaction);
  assert.deepEqual(garyIn.state.link?.taken?.map(({ x, y, userId, busy }) => ({ x, y, userId, busy })), [{ x: 4, y: 5, userId: "u1", busy: true }]);
  // TryInteractWithPlayer: o Ash está sentado, ocupado demais para conversar
  const talk = destinations(garyIn.host).find((destination) => destination.key === "lp:u1")!;
  assert.equal(talk.label, "Falar com u1");
  await arrive(garyIn.host, talk.goals[0]!.arrival);
  assert.match(texts(garyIn), /ocupado\s+demais para notar/);
  garyIn.state.frames = [];
  assert.ok(!destinations(garyIn.host).some((destination) => destination.key === "seat:0"));
  const seat1 = destinations(garyIn.host).find((destination) => destination.key === "seat:1")!;
  garyIn.state.player = { ...garyIn.state.player, x: 7, y: 5 };
  await arrive(garyIn.host, seat1.goals[0]!.arrival);
  garyIn.state.frames = [];
  const table = discord();
  const posts = await cableTick(garyIn, table.interaction);
  for (const post of posts) await post(table.interaction);
  assert.equal(garyIn.state.script, undefined, "os dois sentaram: a troca começa");
  assert.match(table.sent[0]!.text, /Troca: u1 e u2/);
  assert.deepEqual(table.sent[0]!.mentions, ["u1", "u2"]);
  await saveSession(garyIn);
  await flush("u1");
  const ashSeated = await open(container, "u1");
  assert.equal(ashSeated.state.script, undefined);
  assert.equal(ashSeated.state.link?.seat, undefined);

  // o Ash sai pela porta: a atendente pergunta, ele volta para o balcão e o Gary sai junto
  ashSeated.state.frames = [];
  const exit = destinations(ashSeated.host).find((destination) => destination.label === "Sair da sala")!;
  await arrive(ashSeated.host, exit.goals[0]!.arrival);
  assert.match(texts(ashSeated), /A conexão será encerrada se você sair da sala/);
  ashSeated.state.frames = [];
  await answerScript(ashSeated.host, 1, mapEntry);
  await settle(ashSeated.host);
  assert.equal(ashSeated.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
  // sai pela porta atrás do balcão, vira para a atendente e desce para a frente do balcão (Movement_PlayerExitLinkRoom)
  const farewell = ashSeated.state.frames.find((frame) => /Espero ver você de novo/.test(frame.text))!;
  assert.deepEqual([farewell.player.x, farewell.player.y, farewell.player.facing], [9, 2, "right"]);
  assert.deepEqual([ashSeated.state.player.x, ashSeated.state.player.y], [9, 4]);
  assert.ok(!reachable(ashSeated.host).some((route) => route.destination.label.includes("Trade Center")), "a passagem atrás do balcão fecha de novo");
  assert.match(texts(ashSeated), /Encerrando a conexão[\s\S]*Cartão de Treinador[\s\S]*Espero ver você de novo/);
  assert.equal(ashSeated.state.link, undefined);
  assert.equal(ashSeated.state.vars.VAR_CABLE_CLUB_STATE, 0);
  await cableTick(ashSeated, discord().interaction);
  await flush("u2");
  const garyOut = await open(container, "u2");
  assert.equal(garyOut.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
  assert.equal(garyOut.state.link, undefined);
  assert.match(texts(garyOut), /Espero ver você de novo/);
});

test("Cable Club: quem chamou para outro serviço dá 'escolheram coisas diferentes'; na cadeira, B levanta", async () => {
  const container = await setup();
  const gary = await atCounter(container, "u2");
  await answerScript(gary.host, 1, mapEntry);
  await answerScript(gary.host, 1, mapEntry);
  await answerScript(gary.host, 1, mapEntry);
  assert.equal(gary.state.script?.pause?.kind, "link");
  await cableSelect(gary, discord(["u1"]).interaction as never, gary.state.script!.pause as never);
  await saveSession(gary);

  const ash = await atCounter(container, "u1");
  await chooseTradeCenter(ash);
  ash.state.frames = [];
  await cableTick(ash, discord().interaction);
  assert.equal(ash.state.script?.pause?.kind, "link", "convite de outro serviço não liga sozinho");
  await cableSelect(ash, discord(["u2"]).interaction as never, ash.state.script!.pause as never);
  assert.equal(ash.state.script, undefined);
  assert.match(texts(ash), /escolheram coisas diferentes/);

  // sentado sozinho no Colosseum, o B levanta (CABLE_SEAT_FAILED)
  ash.state.link = { mode: "single", members: ["u1", "u2"], id: 0 };
  await mapEntry.enterMap(ash.host, "MAP_BATTLE_COLOSSEUM_2P", 3, 5, "up");
  const spot = destinations(ash.host).find((destination) => destination.key === "seat:0")!;
  assert.equal(spot.label, "Lado esquerdo");
  await arrive(ash.host, spot.goals[0]!.arrival);
  assert.equal(pauseKind(ash), "seat");
  await seatLeave(ash);
  assert.equal(ash.state.script, undefined);
  assert.equal(ash.state.link?.seat, undefined);
});

test("Cable Club: quem chamou e foi embora não puxa ninguém para a sala", async () => {
  const container = await setup();
  const ash = await atCounter(container, "u1");
  await chooseTradeCenter(ash);
  await cableSelect(ash, discord(["u2"]).interaction as never, ash.state.script!.pause as never);
  await saveSession(ash);
  await container.trainers.touch("u1", Date.now() - 24 * 60 * 60_000);
  const gary = await atCounter(container, "u2");
  await chooseTradeCenter(gary);
  gary.state.frames = [];
  await cableTick(gary, discord().interaction);
  assert.equal(gary.state.map, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F");
  assert.equal(pauseKind(gary), "link");
});
