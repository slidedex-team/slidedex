import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { PRESENCE_MS } from "../../modules/campaign/meet.js";
import { openSession, saveSession, type Session } from "../../modules/campaign/service.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { SpriteRepository } from "../../modules/sprites/SpriteRepository.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import { dropTradesOf } from "../trade/trade.js";
import { siteMeet } from "./siteMeet.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const ME = "100000000000000001";
const RIVAL = "200000000000000002";

type Sent = { components: { toJSON(): unknown }[]; allowedMentions?: { users?: string[] } };

/** Dois saves com a Pokédex e 2 Pokémon, jogando agora, e um servidor de mentira com os dois. */
async function setup(together = true) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), teamBattles: new TeamBattleRepository(db), rooms: new RoomRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  const members = new Map<string, unknown>([[ME, { displayName: "Red", user: { id: ME, username: "red", bot: false } }]]);
  if (together) members.set(RIVAL, { displayName: "Blue", user: { id: RIVAL, username: "blue", bot: false } });
  const guild = { id: "900000000000000001", members: { cache: members, fetch: async () => { throw new Error("fora do servidor"); } } };
  const sent: Sent[] = [];
  const channel = { id: "800000000000000001", guild, isSendable: () => true, send: async (payload: Sent) => (sent.push(payload), { id: "700000000000000001", url: "https://discord.com/channels/900000000000000001/800000000000000001/700000000000000001" }) };
  const client = { guilds: { cache: new Map([[guild.id, guild]]) }, channels: { cache: new Map(), fetch: async (id: string) => (id === channel.id ? channel : null) }, users: { cache: new Map(), fetch: async () => undefined } };
  const sessions: Session[] = [];
  for (const [index, userId] of [ME, RIVAL].entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
    for (const species of [1, 16]) await game.addPokemon(userId, createPokemon(data, { species, level: 10, versionGroup: "firered-leafgreen", otId: index + 1 }), null);
    const session = (await openSession(container, userId, "Treinador" + index, null)) as Session;
    session.state.map = "MAP_PALLET_TOWN";
    session.state.player = { x: 8 + index, y: 10, facing: "down", elevation: 3 };
    session.state.flags.push("FLAG_SYS_POKEDEX_GET");
    await saveSession(session, { channelId: channel.id, messageId: "m" + index });
    await trainers.touch(userId);
    sessions.push(session);
  }
  const ask = (acao: "batalhar" | "trocar", formato?: "single" | "double", com = RIVAL) => siteMeet(client as never, container, { id: "x", userId: ME, acao, com, ...(formato ? { formato } : {}), at: Date.now() });
  return { container, ask, sent, channel, mine: sessions[0]!, theirs: sessions[1]! };
}

test("batalhar pelo mapa do site: a sala abre no canal de quem clicou, marca só o outro e volta o link", async () => {
  const { container, ask, sent } = await setup();
  const reply = await ask("batalhar", "double");
  assert.equal(reply.erro, undefined);
  assert.match(reply.aviso!, /Blue/);
  assert.equal(reply.link, "https://discord.com/channels/900000000000000001/800000000000000001/700000000000000001");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.allowedMentions, { users: [RIVAL] });
  assert.match(JSON.stringify(sent[0]!.components.map((part) => part.toJSON())), /Batalha Dupla/);
  assert.ok(await container.teamBattles.findByUser(RIVAL));
  // chamar de novo com a sala aberta não abre outra
  assert.match((await ask("batalhar", "single")).erro!, /Colosseum/);
  assert.equal(sent.length, 1);
});

test("trocar pelo mapa do site: o convite do Trade Center vai para o canal marcando só o outro", async () => {
  const { ask, sent } = await setup();
  const reply = await ask("trocar");
  assert.equal(reply.erro, undefined);
  assert.match(reply.aviso!, /troca enviado para Blue/);
  assert.deepEqual(sent[0]!.allowedMentions?.users, [RIVAL]);
});

test("convite pelo mapa do site: cada motivo de não dar certo volta para o cartão e nada vai para o Discord", async () => {
  const { container, ask, sent, mine, theirs } = await setup();
  assert.match((await ask("batalhar", "single", ME)).erro!, /outro treinador/);
  await container.trainers.touch(RIVAL, Date.now() - PRESENCE_MS - 60_000);
  assert.match((await ask("batalhar")).erro!, /saiu do jogo/);
  await container.trainers.touch(RIVAL);

  theirs.state.journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", until: Date.now() + 60_000 } as never;
  await saveSession(theirs);
  assert.match((await ask("trocar")).erro!, /viajando agora/);
  delete theirs.state.journey;
  theirs.state.flags = theirs.state.flags.filter((flag) => flag !== "FLAG_SYS_POKEDEX_GET");
  await saveSession(theirs);
  assert.match((await ask("trocar")).erro!, /ainda está começando/);
  theirs.state.flags.push("FLAG_SYS_POKEDEX_GET");
  await saveSession(theirs);

  mine.state.journey = { key: "h:VIRIDIAN_CITY", label: "Viridian City", until: Date.now() + 60_000 } as never;
  await saveSession(mine);
  assert.match((await ask("trocar")).erro!, /Você está viajando/);
  delete mine.state.journey;
  await saveSession(mine);

  const party = await container.game.party(ME);
  await container.pokemon.update(party[1]!.id, { isEgg: true });
  assert.match((await ask("batalhar")).erro!, /pelo menos dois Pokémon/);
  assert.deepEqual(sent, []);
});

test("convite pelo mapa do site: sem servidor em comum, explica onde abrir o jogo", async () => {
  const { ask, sent } = await setup(false);
  assert.match((await ask("batalhar")).erro!, /servidor em que vocês dois estão/);
  assert.deepEqual(sent, []);
});

test("trocar pelo mapa do site: se o Discord recusa a mensagem do convite, a troca não fica presa", async () => {
  const { container, ask, sent, channel } = await setup();
  await dropTradesOf(container, ME);
  const send = channel.send;
  channel.send = async () => { throw new Error("Missing Access"); };
  await assert.rejects(ask("trocar"), /Missing Access/);
  channel.send = send;
  assert.equal((await ask("trocar")).erro, undefined);
  assert.equal(sent.length, 1);
});

test("convite pelo mapa do site: o motivo que marca alguém no Discord chega com o nome, sem o ID", async () => {
  const { ask } = await setup();
  assert.equal((await ask("batalhar", "single")).erro, undefined);
  const again = await ask("batalhar", "single");
  assert.equal(again.erro, "Red já está em outra batalha no Colosseum.");
});
