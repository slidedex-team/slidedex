import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { EmojiRegistry } from "../../modules/emojis/EmojiRegistry.js";
import { GameData } from "../../modules/gamedata/GameData.js";
import { Translations } from "../../modules/i18n/Translations.js";
import { pk3File } from "../../modules/pokemon/exportPk3.js";
import { metLocationNumber } from "../../modules/pokemon/metLocation.js";
import { TrainerService } from "../../modules/trainers/TrainerService.js";
import exportPokemon, { exportButton } from "./export.js";

const data = await GameData.load();
const texts = await Translations.load();
const ME = "100000000000000001";
const OTHER = "100000000000000002";

type Sent = { content?: string; components: { toJSON(): unknown }[]; files: { name: string | null; attachment: unknown }[]; flags?: number };
const textOf = (payload: Sent) => (payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()));

async function setup(extra: Partial<PokemonInstance> = {}) {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: texts, trainers, pokemon, bag, game, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } }, logger: { info() {}, warn() {} } } as unknown as Container;
  await game.register(ME, { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  for (const [i, dex] of [6, 25, 252].entries()) await game.addPokemon(ME, { ...createPokemon(data, { species: dex, level: 20 + i, versionGroup: "firered-leafgreen", otId: 0x20001, shiny: false }, seededRng(i + 1)), ...extra }, null);
  const run = async (line: string) => {
    const replies: Sent[] = [];
    const message = { author: { id: ME, username: "ash" }, guildId: null, reply: async (payload: Sent) => (replies.push(payload), { edit: async () => undefined }) };
    await exportPokemon.execute({ message, args: line.split(/\s+/).filter(Boolean), prefix: ".", container } as never);
    return replies[0]!;
  };
  const click = async (user: string, args: string[], value?: string) => {
    const replies: Sent[] = [];
    const interaction = { user: { id: user, username: "ash" }, values: value ? [value] : [], isStringSelectMenu: () => value !== undefined, reply: async (payload: Sent) => void replies.push(payload) };
    await exportButton.execute(interaction as never, args, container);
    return replies[0]!;
  };
  return { container, run, click, party: () => game.party(ME) };
}

test(".exportar: pela posição, pelo nome e a equipe inteira, e o Pokémon continua na equipe", async () => {
  const { run, party } = await setup();
  const before = JSON.stringify(await party());
  const one = await run("1");
  assert.deepEqual(one.files.map((file) => file.name), ["006-charizard-nv20-1.pk3"]);
  assert.equal((one.files[0]!.attachment as Buffer).length, 80);
  assert.ok(textOf(one).includes("attachment://006-charizard-nv20-1.pk3"));
  assert.deepEqual((await run("pikachu")).files.map((file) => file.name), ["025-pikachu-nv21-2.pk3"]);
  assert.equal((await run("equipe")).files.length, 3);
  const picker = await run("");
  assert.equal(picker.files.length, 0);
  assert.ok(textOf(picker).includes("A equipe inteira"));
  assert.ok(textOf(await run("5")).includes("Só tem 3"));
  assert.equal(JSON.stringify(await party()), before);
});

test("Exportar: o botão e o select respondem só para o dono, e só com Pokémon dele", async () => {
  const { click, party } = await setup();
  const [first] = await party();
  assert.equal((await click(ME, [ME, String(first!.id)])).files.length, 1);
  assert.equal((await click(ME, [ME, "pick"], "equipe")).files.length, 3);
  assert.equal((await click(OTHER, [ME, String(first!.id)])).files.length, 0);
  assert.equal((await click(OTHER, [OTHER, String(first!.id)])).files.length, 0);
});

test(".pk3: os números são os do jogo (espécie na ordem interna da Gen 3, golpes, item, bola e lugar)", async () => {
  const { container, party } = await setup({ heldItem: "leftovers", ball: "ultra-ball", metLocation: "MAPSEC_PALLET_TOWN" });
  const treecko = (await party())[2]!;
  const { body } = await pk3File(container, treecko, "ash");
  assert.equal(body.readUInt16LE(0x20), 277);
  assert.equal(body.readUInt16LE(0x22), 200);
  assert.equal(body.readUInt16LE(0x2c), data.move(treecko.data.moves[0]!.move)!.id);
  assert.equal((body.readUInt16LE(0x46) >> 11) & 0xf, 2);
  assert.equal(body.readUInt16LE(0x46) >> 15, 1);
  assert.equal(body[0x45], 88);
});

test(".pk3: o lugar de encontro em número, com os especiais do jogo", () => {
  assert.equal(metLocationNumber("Presente"), 0xff);
  assert.equal(metLocationNumber("Troca"), 0xfe);
  assert.equal(metLocationNumber("Ovo especial"), 0xfd);
  assert.equal(metLocationNumber("Kanto"), 0xff);
  assert.equal(metLocationNumber("MAPSEC_LITTLEROOT_TOWN"), 0);
  assert.equal(metLocationNumber("MAPSEC_MIRAGE_TOWER", "emerald"), 0xc7);
  assert.equal(metLocationNumber("MAPSEC_UNDERWATER_128", "emerald"), 0x35);
  assert.equal(metLocationNumber("MAPSEC_UNDERWATER_128"), 0x45);
  assert.equal(metLocationNumber("MAPSEC_PALLET_TOWN", "emerald"), 0x58);
});
