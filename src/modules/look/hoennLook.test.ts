import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import type { RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { siteJourney } from "../campaign/journeyService.js";
import { composeOverworld, playerGraphics, sprite, sunk } from "../campaign/render.js";
import { openSession, saveSession, type Session } from "../campaign/service.js";
import type { SceneFrame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, encodeRedLook, lookSuffix, withPiece, withRedPiece } from "./catalog.js";

/** O personagem criado em Kanto é o mesmo em Hoenn, com o visual escolhido no site. */

const leaf = withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "chapeu", "red");
const red = withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket");
const hoenn = loadWorld("hoenn");
const same = (a: RgbaImage, b: RgbaImage) => a.width === b.width && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

/** O desenho está inteiro na imagem, com o canto em (x, y)? */
function drawnAt(image: RgbaImage, picture: RgbaImage, x: number, y: number): boolean {
  for (let py = 0; py < picture.height; py++)
    for (let px = 0; px < picture.width; px++) {
      const from = (py * picture.width + px) * 4;
      const to = ((y + py) * image.width + x + px) * 4;
      if (picture.data[from + 3] && [0, 1, 2].some((channel) => image.data[to + channel] !== picture.data[from + channel])) return false;
    }
  return true;
}

const shot = (map: string, x: number, y: number, look: string | undefined, female: boolean, avatar?: SceneFrame["avatar"]) =>
  composeOverworld(hoenn, { map, player: { x, y, facing: "down" }, objects: [], ...(avatar ? { avatar } : {}) }, { originX: x * 16 - 112, originY: y * 16 - 80, viewW: 240, viewH: 160 }, { female, ...(look ? { look } : {}) });

test("Hoenn: a pé e de bicicleta, o boneco é o de Kanto com o visual escolhido", async () => {
  for (const [female, look] of [[true, encodeLook(leaf)], [false, encodeRedLook(red)]] as const) {
    for (const [avatar, width] of [[undefined, 16], ["bike", 32], ["acro-bike", 32]] as const) {
      const picture = (await sprite(loadWorld(), playerGraphics(female, avatar) + "@" + look, "down"))!;
      assert.ok(!same(picture, (await sprite(loadWorld(), playerGraphics(female, avatar), "down"))!), "o visual muda o boneco");
      assert.ok(drawnAt(await shot("MAP_LITTLEROOT_TOWN", 10, 12, look, female, avatar), picture, 112 + 8 - width / 2, 80 + 16 - picture.height), female + " " + avatar);
    }
  }
});

test("Hoenn: debaixo d'água o personagem fica na prancha, com o mesmo visual, na cor do fundo do mar", async () => {
  const code = encodeLook(leaf);
  const dry = (await sprite(hoenn, playerGraphics(true, "dive") + "@" + code, "down"))!;
  const map = Object.keys(hoenn.maps).find((id) => hoenn.maps[id]!.type === "MAP_TYPE_UNDERWATER" && hoenn.maps[id]!.width > 20)!;
  const image = await shot(map, 10, 10, code, true, "dive");
  assert.ok(drawnAt(image, sunk(dry), 112, 80 + 16 - dry.height - 4));
  assert.ok(!drawnAt(image, dry, 112, 80 + 16 - dry.height - 4));
});

test("Hoenn: a foto do Emerald (Hall da Fama, Battle Dome, Pokédex) vem com o visual", async () => {
  const assets = await loadDefaultBattleAssets();
  for (const [name, suffix] of [["leaf", lookSuffix(true, leaf)], ["red", lookSuffix(false, red)]] as const) {
    const [plain, dressed, kanto] = await Promise.all(["emerald", "emerald", "firered-leafgreen"].map((game, index) => assets.image("assets/battle/" + game + "/trainers/front/" + name + ".png" + (index ? suffix : ""))));
    assert.ok(!same(plain!, dressed!) && same(dressed!, kanto!), name);
  }
});

test("Hoenn: o save novo começa com o visual de Kanto, e mudar no site muda os dois", async () => {
  const db = await openDatabase("file::memory:");
  const data = await GameData.load();
  const [trainers, pokemon, bag] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), config: { discord: { prefix: "." } } } as unknown as Container;
  const start = async () => {
    await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
    await saveSession((await openSession(container, "u1", "Ana", null)) as Session);
  };
  const look = async () => (await container.campaigns.get("u1"))!.state.look;
  const wear = (item: string) => siteJourney(container, { id: "v1", userId: "u1", acao: "visual", at: 1, item });
  await start();
  assert.match((await wear(encodeLook(leaf))).aviso ?? "", /Visual salvo/);
  await inRegion("hoenn", start);
  assert.deepEqual(await inRegion("hoenn", look), leaf);
  const other = withPiece(leaf, "roupa", DEFAULT_LOOK.roupa);
  await inRegion("hoenn", () => wear(encodeLook(other)));
  assert.deepEqual([await look(), await inRegion("hoenn", look)], [other, other]);
  await wear(encodeLook(DEFAULT_LOOK));
  assert.deepEqual([await look(), await inRegion("hoenn", look)], [undefined, undefined], "o padrão também vale nos dois");
});
