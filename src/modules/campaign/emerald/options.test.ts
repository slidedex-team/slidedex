import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { playButton } from "../../../commands/game/play.js";
import type { Container } from "../../../core/container.js";
import { openDatabase } from "../../../db/client.js";
import { BagRepository } from "../../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../../db/saves.js";
import type { RegionId } from "../../../domain/games.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { GameData } from "../../gamedata/GameData.js";
import { Translations } from "../../i18n/Translations.js";
import { SpriteRepository } from "../../sprites/SpriteRepository.js";
import { TrainerService } from "../../trainers/TrainerService.js";
import { buildScreen, openSession, saveSession, type ScreenOptions, type Session } from "../service.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

type Payload = { components: unknown[]; files?: { name: string; attachment: Buffer }[] };
const json = (payload: Payload) => JSON.stringify(payload.components.map((entry) => (entry as { toJSON?: () => unknown }).toJSON?.() ?? entry));
const picture = (payload: Payload) => payload.files![0]!;

async function setup() {
  const db = await openDatabase("file::memory:");
  const [trainers, pokemon, bag] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const open = async () => (await openSession(container, "u1", "May", null)) as Session;
  const session = await open();
  Object.assign(session.state, { script: undefined, frames: [] });
  await saveSession(session);
  let shown: Payload | undefined;
  /** Um clique no Discord, com o valor escolhido quando é um select. */
  const click = async (args: string[], values?: string[]): Promise<Payload> => {
    const interaction = {
      user: { id: "u1", username: "May" }, guildId: null, guild: null, channelId: "c", message: { id: "m1" }, deferred: false, replied: false, values,
      isStringSelectMenu: () => Boolean(values), isButton: () => !values, isModalSubmit: () => false,
      async deferUpdate() { this.deferred = true; },
      async editReply(payload: Payload) { shown = payload; return { id: "m1" }; },
      async reply() {},
    };
    await playButton.execute(interaction as never, ["u1", ...args], container);
    return shown!;
  };
  const screen = async (change: Partial<Session["state"]> = {}, options: ScreenOptions = {}) => {
    const now = await open();
    Object.assign(now.state, change);
    return (await buildScreen(now, options)) as unknown as Payload;
  };
  return { open, click, screen };
}

const play = (region: RegionId, run: (game: Awaited<ReturnType<typeof setup>>) => Promise<void>) => () => inRegion(region, async () => run(await setup()));

test("Opções em Hoenn: um clique no menu mostra a tela OPTION, e cada opção muda nela", play("hoenn", async ({ open, click }) => {
  const first = await click(["field"], ["f:options"]);
  assert.equal(picture(first).name, "opcoes.png");
  assert.match(json(first), /"custom_id":"jg:u1:opt:frame"/);
  const set = await click(["opt", "set"]);
  const scene = await click(["opt", "scene"]);
  const frame = await click(["opt", "frame"], ["7"]);
  if (process.env.SLIDEDEX_SHOT) writeFileSync(process.env.SLIDEDEX_SHOT, picture(frame).attachment);
  assert.equal(new Set([first, set, scene, frame].map((shown) => picture(shown).attachment.toString("base64"))).size, 4);
  assert.deepEqual((await open()).state.options, { battleStyle: "set", battleSceneOff: true, windowFrame: 7 });
  await click(["opt", "frame"], ["21"]);
  assert.equal((await open()).state.options?.windowFrame, 7, "só existem 20 molduras");
  assert.equal(picture(await click(["stay"])).name, "mapa.png");
}));

test("Opções em Hoenn: a moldura escolhida vale na loja e nas janelas do mapa", play("hoenn", async ({ click, screen }) => {
  const shop = async () => picture(await screen({ script: { pause: { kind: "mart", items: ["ITEM_POTION"] } } as never })).attachment;
  const field = async () => picture(await screen({ script: { pause: { kind: "choice", options: ["Sim", "Não"], x: 0, y: 0 } } as never })).attachment;
  const before = [await shop(), await field()];
  await click(["opt", "frame"], ["12"]);
  const after = [await shop(), await field()];
  assert.ok(!before[0]!.equals(after[0]!), "loja");
  assert.ok(!before[1]!.equals(after[1]!), "mapa");
}));

test("Opções em Kanto: continuam por cima do mapa, sem a moldura", play("kanto", async ({ click }) => {
  const options = await click(["field"], ["f:options"]);
  assert.equal(picture(options).name, "mapa.png");
  assert.doesNotMatch(json(options), /opt:frame/);
}));
