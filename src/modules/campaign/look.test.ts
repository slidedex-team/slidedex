import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { applyLook, decodeLook, DEFAULT_LOOK, encodeLook, lookCode, LOOK_HATS, lookMask, LOOK_PARTS, LOOK_SHEETS, LOOK_STYLES, STYLE_NECK, SWATCHES, type Look, type LookSheet } from "./look.js";
import { styleMask } from "./lookStyles.js";
import { image, sprite } from "./render.js";
import { trainerBackSheet } from "../battle-render/assets.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { loadWorld } from "./world.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

test("Visual: o código tem um caractere por parte e recusa cor que não existe", () => {
  assert.equal(encodeLook(DEFAULT_LOOK), "0000000000");
  assert.equal(lookCode(DEFAULT_LOOK), undefined, "tudo original não precisa de código");
  const look = { hat: 6, hair: 4, top: 10, bottom: 3, skin: 1, bag: 13, shoes: 5, head: 6, body: 12, cap: 7 };
  assert.equal(encodeLook(look), "64a31d56c7");
  assert.deepEqual(decodeLook("64a31d56c7"), look);
  assert.deepEqual(decodeLook("64a31d56c"), { ...look, cap: 0 }, "os códigos de antes do chapéu continuam valendo");
  assert.deepEqual(decodeLook("64a31d5"), { ...look, head: 0, body: 0, cap: 0 }, "os códigos de antes dos estilos continuam valendo");
  assert.deepEqual(decodeLook("64a31d"), { ...look, shoes: 0, head: 0, body: 0, cap: 0 }, "os códigos de antes dos sapatos continuam valendo");
  assert.equal(decodeLook("000090"), undefined, "a pele só tem " + SWATCHES.skin.length + " tons");
  for (const bad of ["", "00000000", "00000000000", "00000", "ABCDEF", "00-000", "000000z", "000000z00", "000000000z", 123456, null]) assert.equal(decodeLook(bad), undefined, String(bad));
  assert.equal(LOOK_PARTS.length, 10);
  assert.ok(LOOK_STYLES.length <= 36 && LOOK_HATS.length <= 36, "cada estilo cabe num caractere");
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

test("Visual: cabelo e chapéu de outro personagem por cima do rosto do jogador, e a roupa nas linhas de baixo", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  const style = (name: string) => LOOK_STYLES.findIndex((entry) => entry.name === name);
  const hatOf = (name: string) => LOOK_HATS.findIndex((entry) => entry.name === name);
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const colors = (picture: { width: number; data: Uint8Array }, from: number, to: number) => {
    const found = new Set<number>();
    for (let y = from; y < to; y++) for (let x = 0; x < picture.width; x++) {
      const i = (y * picture.width + x) * 4;
      if (picture.data[i + 3]) found.add((picture.data[i]! << 16) | (picture.data[i + 1]! << 8) | picture.data[i + 2]!);
    }
    return found;
  };
  for (const facing of ["down", "up", "left"] as const)
    for (const step of [0, 1, 2] as const) {
      const red = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL", facing, step))!;
      const mixed = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: style("Bug Catcher"), cap: hatOf("Nenhum") }), facing, step))!;
      const where = facing + " " + step;
      // o corpo continua o do Red, e do chapéu de palha do Bug Catcher (a faixa verde) não sobra nada
      const row = (picture: typeof red, y: number) => picture.data.subarray(y * 16 * 4, (y + 1) * 16 * 4);
      for (let y = STYLE_NECK + 2 + (step ? 1 : 0); y < 32; y++) assert.deepEqual(row(mixed, y), row(red, y), where + ": o corpo do Red na linha " + y);
      assert.ok(!colors(mixed, 0, STYLE_NECK).has(0x398b00) && !colors(mixed, 0, STYLE_NECK).has(0x204110), where + ": sem o chapéu");
      assert.ok(!colors(mixed, 0, STYLE_NECK).has(0xc53939), where + ": sem o boné do Red");
      // de frente, o rosto (os olhos e a boca) é o do Red
      if (facing === "down") {
        const eye = 21 + (step ? 1 : 0);
        for (let y = eye; y < eye + 2; y++) assert.deepEqual(mixed.data.subarray((y * 16 + 4) * 4, (y * 16 + 12) * 4), red.data.subarray((y * 16 + 4) * 4, (y * 16 + 12) * 4), where + ": o rosto do Red na linha " + y);
      }
    }
  // a cor do chapéu não pinta o cabelo: com o cabelo da Lass e sem chapéu, trocar a cor do chapéu não muda nada
  const lass = style("Lass");
  const bare = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: lass, cap: hatOf("Nenhum") }), "down"))!;
  assert.deepEqual((await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: lass, cap: hatOf("Nenhum"), hat: 6 }), "down"))!.data, bare.data);
  // com o boné do Youngster, a cor do chapéu pinta o boné e o cabelo continua com as cores da Lass
  const capped = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: lass, cap: hatOf("Youngster"), hat: 6 }), "down"))!;
  assert.ok(colors(capped, 0, 20).has(0x3973de), "o boné azul");
  assert.ok(colors(capped, 0, STYLE_NECK).has(0x836200) || colors(capped, 0, STYLE_NECK).has(0xd5ac20), "o cabelo da Lass");
  // os enfeites não mudam com a cor: a faixa branca do Black Belt e a frente branca do boné do Red
  const belt = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: style("Black Belt"), cap: hatOf("Nenhum"), hair: 7 }), "down"))!;
  assert.ok(colors(belt, 0, STYLE_NECK).has(0xffffff), "a faixa do Black Belt continua branca");
  const redCap = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ cap: hatOf("Boné do Red"), hat: 6 }), "down"))!;
  assert.ok(colors(redCap, 0, STYLE_NECK).has(0xeeeeff) && !colors(redCap, 0, STYLE_NECK).has(0xc53939), "o boné do Red azul com a frente branca");
  // a cor do cabelo pinta o cabelo e não o boné
  const dyed = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: lass, cap: hatOf("Youngster"), hair: 3 }), "down"))!;
  assert.ok(colors(dyed, 0, 18).has(0xffde4a), "o boné amarelo do Youngster continua");
  assert.notDeepEqual(dyed.data, (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ head: lass, cap: hatOf("Youngster") }), "down"))!.data);
  // tudo original: o sprite do jogo
  assert.deepEqual((await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({}), "down"))!.data, (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL", "down"))!.data);
  // a roupa do Hiker com a jaqueta azul: só a roupa muda de cor
  const hiker = style("Hiker");
  const plainBody = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ body: hiker }), "down"))!;
  const blueBody = (await sprite(world, "OBJ_EVENT_GFX_RED_NORMAL@" + code({ body: hiker, top: 6 }), "down"))!;
  assert.notDeepEqual(plainBody.data.subarray(STYLE_NECK * 64), blueBody.data.subarray(STYLE_NECK * 64));
  assert.deepEqual(plainBody.data.subarray(0, STYLE_NECK * 64), blueBody.data.subarray(0, STYLE_NECK * 64));
  // de Bicycle e surfando: a cabeça vestida no lugar da cabeça do boneco (sai o boné do Red, entra o chapéu do Chef)
  for (const mode of ["BIKE", "SURF"])
    for (const facing of ["down", "up", "left"] as const) {
      const plain = (await sprite(world, "OBJ_EVENT_GFX_RED_" + mode, facing))!;
      assert.deepEqual((await sprite(world, "OBJ_EVENT_GFX_RED_" + mode + "@" + code({}), facing))!.data, plain.data, mode + " " + facing + ": tudo original");
      const chef = (await sprite(world, "OBJ_EVENT_GFX_RED_" + mode + "@" + code({ head: style("Bug Catcher"), cap: hatOf("Chef") }), facing))!;
      const all = colors(chef, 0, chef.height);
      assert.ok(colors(plain, 0, plain.height).has(0xff6a4a) && !all.has(0xff6a4a), mode + " " + facing + ": sem o boné do Red");
      assert.ok(all.has(0xffffff), mode + " " + facing + ": com o chapéu do Chef");
    }
  // todo estilo é um boneco de 9 quadros com cabelo (ou chapéu, que vira o cabelo de baixo) em cada quadro, e todo chapéu tem chapéu em cada quadro
  for (const entry of LOOK_STYLES.slice(1)) {
    const info = world.graphics[entry.gfx!];
    assert.ok(info && info.width === 16 && info.height === 32 && info.frames >= 9, entry.name);
    const mask = styleMask(entry.gfx!)!;
    assert.ok(mask, entry.name);
    for (let frame = 0; frame < 9; frame++) assert.ok(mask.rows.some((line) => /[AH]/.test(line.slice(frame * 16, frame * 16 + 16))), entry.name + " quadro " + frame);
  }
  for (const entry of LOOK_HATS.slice(2)) {
    const mask = styleMask(entry.gfx!)!;
    for (let frame = 0; frame < 9; frame++) assert.ok(mask.rows.some((line) => line.slice(frame * 16, frame * 16 + 16).includes("H")), entry.name + " quadro " + frame);
  }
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

