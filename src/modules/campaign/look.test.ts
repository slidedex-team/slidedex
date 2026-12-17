import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { applyLook, decodeLook, DEFAULT_LOOK, encodeLook, lookCode, lookMask, LOOK_PARTS, LOOK_SHEETS, SWATCHES, type Look, type LookSheet } from "./look.js";
import { image, sprite } from "./render.js";
import { trainerBackSheet } from "../battle-render/assets.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { loadWorld } from "./world.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("Visual: o código tem um caractere por parte e recusa cor que não existe", () => {
  assert.equal(encodeLook(DEFAULT_LOOK), "0000000");
  assert.equal(lookCode(DEFAULT_LOOK), undefined, "tudo original não precisa de código");
  const look = { hat: 6, hair: 4, top: 10, bottom: 3, skin: 1, bag: 13, shoes: 5 };
  assert.equal(encodeLook(look), "64a31d5");
  assert.deepEqual(decodeLook("64a31d5"), look);
  assert.deepEqual(decodeLook("64a31d"), { ...look, shoes: 0 }, "os códigos de antes dos sapatos continuam valendo");
  assert.equal(decodeLook("000090"), undefined, "a pele só tem " + SWATCHES.skin.length + " tons");
  for (const bad of ["", "00000000", "00000", "ABCDEF", "00-000", "000000z", 123456, null]) assert.equal(decodeLook(bad), undefined, String(bad));
  assert.equal(LOOK_PARTS.length, 7);
});

test("Visual: troca só as cores da parte escolhida (o boné do Red, sem mexer na jaqueta)", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  const plain = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL", "down"))!;
  const colors = (image: typeof plain, from: number, to: number) => {
    const found = new Set<string>();
    for (let y = from; y < to; y++) for (let x = 0; x < image.width; x++) {
      const i = (y * image.width + x) * 4;
      if (image.data[i + 3]) found.add([image.data[i], image.data[i + 1], image.data[i + 2]].join(","));
    }
    return found;
  };
  // Azul no boné: em cima aparece o azul, embaixo a jaqueta continua vermelha
  const blue = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@600000", "down"))!;
  assert.ok(colors(blue, 0, 20).has("57,115,222"), "o boné ficou azul");
  assert.ok(!colors(blue, 0, 20).has("197,57,57"), "sem o vermelho no boné");
  assert.ok(colors(blue, 23, 32).has("197,57,57"), "a jaqueta continua vermelha");
  assert.deepEqual(colors(plain, 23, 32), colors(blue, 23, 32));
  // código inválido ou outro personagem: o sprite fica como no jogo
  assert.deepEqual((await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@zzzzzz", "down"))!.data, plain.data);
  const oak = await sprite(world, "OBJ_EVENT_GFX_PROF_OAK", "down");
  assert.deepEqual((await sprite(world, "OBJ_EVENT_GFX_PROF_OAK@600000", "down"))!.data, oak!.data);
  // a Leaf: o chapéu é o branco
  const leaf = (await sprite(world, "OBJ_EVENT_GFX_GREEN_NORMAL@600000", "down"))!;
  assert.ok(colors(leaf, 0, 20).has("57,115,222"));
  assert.equal(applyLook(plain, "red_normal", DEFAULT_LOOK), plain, "tudo original devolve o mesmo quadro");
});

const SHEET_FILES: Record<LookSheet, [string, number, number, number]> = {
  red_normal: ["assets/overworld/objects/red_normal.png", 16, 32, 9],
  red_bike: ["assets/overworld/objects/red_bike.png", 32, 32, 9],
  red_surf: ["assets/overworld/objects/red_surf.png", 16, 32, 9],
  green_normal: ["assets/overworld/objects/green_normal.png", 16, 32, 9],
  green_bike: ["assets/overworld/objects/green_bike.png", 32, 32, 9],
  green_surf: ["assets/overworld/objects/green_surf.png", 16, 32, 9],
  red_front: ["assets/battle/firered-leafgreen/trainers/front/red.png", 64, 64, 1],
  leaf_front: ["assets/battle/firered-leafgreen/trainers/front/leaf.png", 64, 64, 1],
  red_back: ["assets/battle/firered-leafgreen/trainers/red-back.png", 64, 64, 5],
  leaf_back: ["assets/battle/firered-leafgreen/trainers/leaf-back.png", 64, 64, 5],
};

test("Visual: a máscara de cada folha cobre o desenho pixel a pixel e cada peça muda só os pixels dela", { skip: !hasAssets && "sem assets" }, async () => {
  const LETTER: Record<string, string> = { hat: "h", hair: "a", top: "t", bottom: "b", skin: "s", bag: "g", shoes: "f" };
  for (const sheet of LOOK_SHEETS) {
    const mask = lookMask(sheet)!;
    assert.ok(mask, sheet);
    const [file, width, height, frames] = SHEET_FILES[sheet];
    const picture = await image(file);
    const across = height === 32;
    assert.equal(mask.rows.length, across ? height : height * frames, sheet + ": linhas");
    for (let f = 0; f < frames; f++) {
      const ox = across ? f * width : 0;
      const oy = across ? 0 : f * height;
      const frame = { width, height, data: new Uint8Array(width * height * 4) };
      for (let y = 0; y < height; y++) frame.data.set(picture.data.subarray(((oy + y) * picture.width + ox) * 4, ((oy + y) * picture.width + ox + width) * 4), y * width * 4);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const letter = mask.rows[oy + y]![ox + x]!;
          const i = (y * width + x) * 4;
          assert.equal(letter === ".", frame.data[i + 3] === 0, sheet + " quadro " + f + ": transparência em " + x + "," + y);
          if (letter === "." || letter === "-") continue;
          const color = (frame.data[i]! << 16) | (frame.data[i + 1]! << 8) | frame.data[i + 2]!;
          assert.notEqual(mask.tones.get(letter)?.get(color), undefined, sheet + ": a cor " + color.toString(16) + " de " + letter + " tem tom");
        }
      // cada peça sozinha (com a cor 1 da paleta dela) só pinta os pixels marcados com a letra dela
      for (const part of LOOK_PARTS) {
        const look: Look = { ...DEFAULT_LOOK, [part]: SWATCHES[part].length - 1 };
        const done = applyLook(frame, sheet, look, f);
        for (let p = 0; p < width * height; p++) {
          const changed = done.data[p * 4] !== frame.data[p * 4] || done.data[p * 4 + 1] !== frame.data[p * 4 + 1] || done.data[p * 4 + 2] !== frame.data[p * 4 + 2];
          if (changed) assert.equal(mask.rows[oy + Math.floor(p / width)]![ox + (p % width)], LETTER[part], sheet + " quadro " + f + ": " + part + " mexeu em outro pixel");
        }
      }
    }
  }
});

test("Visual: as fotos do jogador na batalha (de costas, com o arremesso), no cartão e no ranking ganham as mesmas cores", { skip: !hasAssets && "sem assets" }, async () => {
  const assets = await loadDefaultBattleAssets();
  const set = assets.set("firered-leafgreen");
  const sheet = trainerBackSheet(set, "red@600000")!;
  assert.equal(sheet.file, set.trainerBacks.red!.file + "@600000");
  assert.equal(trainerBackSheet(set, "red"), set.trainerBacks.red);
  assert.equal(trainerBackSheet(set, "ninguem@600000"), undefined);
  const plain = await assets.image(set.trainerBacks.red!.file);
  const dressed = await assets.image(sheet.file);
  assert.equal(dressed.height, plain.height, "os 5 quadros do arremesso");
  const has = (picture: typeof plain, top: number, color: string) => {
    for (let y = top; y < top + 64; y++) for (let x = 0; x < picture.width; x++) {
      const i = (y * picture.width + x) * 4;
      if (picture.data[i + 3] && [picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(",") === color) return true;
    }
    return false;
  };
  for (const frame of [0, 64, 128, 192, 256]) {
    assert.ok(has(dressed, frame, "57,115,222"), "boné azul no quadro " + frame / 64);
    assert.ok(!has(plain, frame, "57,115,222"));
  }
  // de frente: a foto da batalha, do Hall of Fame e do cartão (o mesmo desenho)
  for (const file of ["assets/battle/firered-leafgreen/trainers/front/red.png", "assets/trainer-card/firered-leafgreen/trainer-male.png"]) {
    const front = await assets.image(file + "@600000");
    assert.ok(has(front, 0, "57,115,222"), file);
    assert.ok(has(await image(file + "@600000"), 0, "57,115,222"), "o ranking abre pela render do mapa: " + file);
  }
  // outra foto não muda
  const brock = set.trainerFronts["leader-brock"]!;
  assert.deepEqual((await assets.image(brock + "@600000")).data, (await assets.image(brock)).data);
});

