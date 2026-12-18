import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { paths } from "../../shared/paths.js";
import { gifContainer } from "../battle-anim/gif.js";
import { renderSequenceBody, type SequenceStep } from "../battle-anim/index.js";
import { DEFAULT_LOOK, encodeLook, LOOK_HATS, type Look } from "../campaign/look.js";
import { BattleAssets } from "./assets.js";
import type { RgbaImage } from "./image.js";
import { composeBattleScene, type BattleScene } from "./scene.js";
import { placeFoeTrainers, trainerFrontCorner, trainerFrontFile } from "./trainer.js";

const assetsPromise = BattleAssets.load();
const animSkip = existsSync(path.join(paths.assets, "battle-anim", "firered-leafgreen", "graphics.bin")) ? false : "rode npm run scrape:battle-anim (assets/battle-anim ausente)";
const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
// boné do Youngster azul com cabelo e blusa coloridos; e cabelo, blusa e calça amarelos
const capped = code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Youngster"), hat: 6, hair: 1, top: 1 });
const yellow = code({ hair: 3, top: 3, bottom: 3 });
const charmander = { species: 4, name: "Charmander", level: 12, gender: "male" as const, shiny: false, hp: 31, maxHp: 35, status: null };

type Rect = { x: number; y: number; width: number; height: number };

function region(image: RgbaImage, rect: Rect): string[] {
  const out: string[] = [];
  for (let y = Math.max(0, rect.y); y < Math.min(image.height, rect.y + rect.height); y++)
    for (let x = Math.max(0, rect.x); x < Math.min(image.width, rect.x + rect.width); x++) {
      const o = (y * image.width + x) * 4;
      out.push(image.data[o] + "," + image.data[o + 1] + "," + image.data[o + 2]);
    }
  return out;
}

function colors(image: RgbaImage): Set<string> {
  const found = new Set<string>();
  for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]) found.add(image.data[i] + "," + image.data[i + 1] + "," + image.data[i + 2]);
  return found;
}

async function photoRect(pic: string): Promise<Rect> {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const photo = await assets.image(trainerFrontFile(set, pic)!);
  return { ...trainerFrontCorner({ set }, pic, placeFoeTrainers([{ pic }])[0]!.x, photo), width: photo.width, height: photo.height };
}

// Quadros (240x160) de um passo da animação.
async function stepFrames(step: SequenceStep): Promise<RgbaImage[]> {
  const { body } = await renderSequenceBody([step], { scale: 1 });
  const gif = gifContainer([body], 1, 0);
  const { data, info } = await sharp(gif, { pages: -1 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const meta = await sharp(gif, { pages: -1 }).metadata();
  const size = info.width * meta.pageHeight! * 4;
  return Array.from({ length: meta.pages! }, (_, i) => ({ width: info.width, height: meta.pageHeight!, data: new Uint8Array(data.subarray(i * size, (i + 1) * size)) }));
}

test("trainerFrontFile: <pic>@<código> é a foto base com o visual; pic desconhecido dá undefined", async () => {
  const set = (await assetsPromise).set("firered-leafgreen");
  assert.equal(trainerFrontFile(set, "red"), set.trainerFronts.red);
  assert.equal(trainerFrontFile(set, "red@" + capped), set.trainerFronts.red + "@" + capped);
  assert.equal(trainerFrontFile(set, "leaf@" + yellow), set.trainerFronts.leaf + "@" + yellow);
  assert.equal(trainerFrontFile(set, "ninguem@" + capped), undefined);
  assert.deepEqual(trainerFrontCorner({ set }, "red@" + capped, 176, { width: 64, height: 64 }), trainerFrontCorner({ set }, "red", 176, { width: 64, height: 64 }));
});

test("cena: a foto de frente do adversário com visual (red@/leaf@) sai com as cores do visual", async () => {
  const assets = await assetsPromise;
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const set = assets.set(versionGroup);
    for (const [pic, look] of [["red", capped], ["leaf", yellow]] as const) {
      const scene = (trainer: string): BattleScene => ({ versionGroup, playerTrainer: "red", foeTrainer: { pic: trainer }, partyStatus: { player: ["healthy"], foe: ["healthy"] } });
      const plain = await composeBattleScene(scene(pic), { assets });
      const dressed = await composeBattleScene(scene(pic + "@" + look), { assets });
      const photo = await assets.image(set.trainerFronts[pic]! + "@" + look);
      const rect = { ...trainerFrontCorner({ set }, pic, placeFoeTrainers([{ pic }])[0]!.x, photo), width: photo.width, height: photo.height };
      const label = versionGroup + " " + pic + "@" + look;
      assert.notDeepEqual(region(dressed, rect), region(plain, rect), label + ": a foto mudou com o visual");
      const original = colors(await assets.image(set.trainerFronts[pic]!));
      const novel = [...colors(photo)].filter((color) => !original.has(color));
      assert.ok(novel.length > 0, label + ": o visual traz cores novas");
      const shown = new Set(region(dressed, rect));
      for (const color of novel) assert.ok(shown.has(color), label + ": cor " + color + " do visual na foto");
    }
  }
});

test("abertura (intro-slide e o arremesso): a foto do adversário com visual aparece pintada", { skip: animSkip }, async () => {
  const scene: BattleScene = { versionGroup: "firered-leafgreen", environment: "link", player: null, foe: null };
  const rect = await photoRect("red");
  const slide = async (pic: string) => (await stepFrames({ kind: "intro-slide", scene, back: "red", fronts: [{ pic }] })).at(-1)!;
  const [plain, dressed, other] = await Promise.all([slide("red"), slide("red@" + capped), slide("red@" + yellow)]);
  assert.notDeepEqual(region(dressed, rect), region(plain, rect), "o visual muda a foto no fim do intro-slide");
  assert.notDeepEqual(region(dressed, rect), region(other, rect), "cada visual pinta de um jeito");
  const leaf = (await stepFrames({ kind: "intro-slide", scene, back: "red", fronts: [{ pic: "leaf@" + yellow }] })).at(-1)!;
  assert.notDeepEqual(region(leaf, rect), region(await slide("leaf"), rect), "leaf@ também");
  const throwing = async (pic: string) =>
    (await stepFrames({ kind: "send-out", scene: { versionGroup: "firered-leafgreen", environment: "link", foe: charmander, player: null }, side: "foe", trainer: { fronts: [{ pic }] } }))[0]!;
  const [plainThrow, dressedThrow] = await Promise.all([throwing("red"), throwing("red@" + capped)]);
  assert.notDeepEqual(region(dressedThrow, rect), region(plainThrow, rect), "o treinador com visual sai de cena mandando o Pokémon");
});
