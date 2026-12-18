import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { paths } from "../../shared/paths.js";
import { gifContainer } from "../battle-anim/gif.js";
import { renderSequenceBody, type SequenceStep } from "../battle-anim/index.js";
import { DEFAULT_LOOK, encodeLook, withPiece } from "../look/catalog.js";
import { leafPhoto } from "../look/render.js";
import { BattleAssets } from "./assets.js";
import type { RgbaImage } from "./image.js";
import { composeBattleScene, type BattleScene } from "./scene.js";
import { placeFoeTrainers, trainerFrontCorner, trainerFrontFile } from "./trainer.js";

const assetsPromise = BattleAssets.load();
const animSkip = existsSync(path.join(paths.assets, "battle-anim", "firered-leafgreen", "graphics.bin")) ? false : "rode npm run scrape:battle-anim (assets/battle-anim ausente)";
// a Leaf de roupa da Misty, cabelo da Erika e boné do Red; e a de roupa da Agatha
const misty = withPiece(withPiece(withPiece(DEFAULT_LOOK, "roupa", "misty"), "cabelo", "erika"), "chapeu", "red");
const agatha = withPiece(DEFAULT_LOOK, "roupa", "agatha");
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

test("trainerFrontFile: leaf@<código> é a foto da Leaf com o visual; o Red e as costas ficam com o desenho do jogo", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const code = encodeLook(misty);
  assert.equal(trainerFrontFile(set, "leaf@" + code), set.trainerFronts.leaf + "@" + code);
  assert.equal(trainerFrontFile(set, "ninguem@" + code), undefined);
  assert.deepEqual(trainerFrontCorner({ set }, "leaf@" + code, 176, { width: 64, height: 64 }), trainerFrontCorner({ set }, "leaf", 176, { width: 64, height: 64 }));
  assert.deepEqual(await assets.image(set.trainerFronts.leaf + "@" + code), leafPhoto(misty));
  assert.deepEqual((await assets.image(set.trainerFronts.red! + "@" + code)).data, (await assets.image(set.trainerFronts.red!)).data, "o Red não tem visual");
  assert.deepEqual((await assets.image(set.trainerFronts.leaf + "@zzz")).data, (await assets.image(set.trainerFronts.leaf!)).data, "código inválido: a foto do jogo");
  assert.deepEqual((await assets.image(set.trainerFronts.leaf + "@" + encodeLook(DEFAULT_LOOK))).data, (await assets.image(set.trainerFronts.leaf!)).data, "o padrão é a foto do jogo, pixel por pixel");
});

test("cena: a foto de frente da adversária com visual (leaf@) sai com o visual", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const scene = (trainer: string): BattleScene => ({ versionGroup: "firered-leafgreen", playerTrainer: "red", foeTrainer: { pic: trainer }, partyStatus: { player: ["healthy"], foe: ["healthy"] } });
  const plain = await composeBattleScene(scene("leaf"), { assets });
  const dressed = await composeBattleScene(scene("leaf@" + encodeLook(misty)), { assets });
  const photo = leafPhoto(misty);
  const rect = { ...trainerFrontCorner({ set }, "leaf", placeFoeTrainers([{ pic: "leaf" }])[0]!.x, photo), width: photo.width, height: photo.height };
  assert.notDeepEqual(region(dressed, rect), region(plain, rect), "a foto mudou com o visual");
});

test("abertura (intro-slide e o arremesso): a foto da adversária com visual aparece", { skip: animSkip }, async () => {
  const scene: BattleScene = { versionGroup: "firered-leafgreen", environment: "link", player: null, foe: null };
  const rect = await photoRect("leaf");
  const slide = async (pic: string) => (await stepFrames({ kind: "intro-slide", scene, back: "red", fronts: [{ pic }] })).at(-1)!;
  const [plain, dressed, other] = await Promise.all([slide("leaf"), slide("leaf@" + encodeLook(misty)), slide("leaf@" + encodeLook(agatha))]);
  assert.notDeepEqual(region(dressed, rect), region(plain, rect), "o visual muda a foto no fim do intro-slide");
  assert.notDeepEqual(region(dressed, rect), region(other, rect), "cada visual sai de um jeito");
  const throwing = async (pic: string) =>
    (await stepFrames({ kind: "send-out", scene: { versionGroup: "firered-leafgreen", environment: "link", foe: charmander, player: null }, side: "foe", trainer: { fronts: [{ pic }] } }))[0]!;
  const [plainThrow, dressedThrow] = await Promise.all([throwing("leaf"), throwing("leaf@" + encodeLook(misty))]);
  assert.notDeepEqual(region(dressedThrow, rect), region(plainThrow, rect), "a treinadora com visual sai de cena mandando o Pokémon");
});
