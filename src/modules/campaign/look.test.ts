import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { applyLook, decodeLook, DEFAULT_LOOK, encodeLook, lookCode, LOOK_HATS, lookMask, LOOK_PARTS, LOOK_SHEETS, LOOK_STYLES, STYLE_NECK, SWATCHES, type Look, type LookSheet } from "./look.js";
import { styleMask, styleRamps } from "./lookStyles.js";
import { composeOverworld, image, sprite } from "./render.js";
import { trainerBackSheet } from "../battle-render/assets.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { cellAt, cellBehavior, loadWorld } from "./world.js";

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
  // o Velho (o último cabelo e a última roupa, "z") saiu: quem tinha ele fica com o original e o resto do visual
  assert.deepEqual(decodeLook("6000000zz7"), { ...DEFAULT_LOOK, hat: 6, head: 0, body: 0, cap: 7 });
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
  // com uma cor escolhida, a beira que era escura continua escura (o cabelo loiro da Beauty, o chapéu branco do Hiker)
  const lightEdges = (picture: { width: number; height: number; data: Uint8Array }) => {
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < picture.width && y < picture.height && picture.data[(y * picture.width + x) * 4 + 3]! > 0;
    const found = new Set<string>();
    for (let y = 0; y < picture.height; y++)
      for (let x = 0; x < picture.width; x++) {
        const i = (y * picture.width + x) * 4;
        if (on(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !on(x + dx!, y + dy!)) && picture.data[i]! * 0.3 + picture.data[i + 1]! * 0.59 + picture.data[i + 2]! * 0.11 > 110) found.add(x + "," + y);
      }
    return found;
  };
  for (const [mode, look] of [["NORMAL", { head: style("Beauty"), cap: hatOf("Nenhum"), hair: 4 }], ["BIKE", { cap: hatOf("Hiker"), hat: 13 }], ["SURF", { cap: hatOf("Team Rocket ♀"), hat: 9 }]] as const) {
    const shape = { ...look, hair: 0, hat: 0 };
    for (const facing of ["down", "up", "left"] as const) {
      const before = lightEdges((await sprite(world, "OBJ_EVENT_GFX_RED_" + mode + "@" + code(shape), facing))!);
      const after = [...lightEdges((await sprite(world, "OBJ_EVENT_GFX_RED_" + mode + "@" + code(look), facing))!)].filter((key) => !before.has(key));
      assert.deepEqual(after, [], mode + " " + facing + ": beira clara nova");
    }
  }
  // a calça branca (e as botas brancas da Team Rocket) na beira do boneco fica escura, no lugar do contorno
  for (const [mode, name, facing, step, x, y] of [["SURF", "Chef", "left", 2, 4, 27], ["BIKE", "Team Rocket ♂", "up", 1, 11, 25]] as const) {
    const pic = (await sprite(world, "OBJ_EVENT_GFX_RED_" + mode + "@" + code({ body: style(name) }), facing, step))!;
    const i = (y * pic.width + x) * 4;
    assert.ok(pic.data[i]! * 0.3 + pic.data[i + 1]! * 0.59 + pic.data[i + 2]! * 0.11 < 110, mode + " " + name + ": a beira em " + x + "," + y);
  }
  // de Bicycle de lado, pedalando: as rodas são da bicicleta e não pegam a cor da roupa
  for (const step of [1, 2] as const) {
    const plain = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE", "left", step))!;
    const chef = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE@" + code({ body: style("Chef") }), "left", step))!;
    for (let y = 27; y < 30; y++)
      for (const x of [5, 6, 7, 8, 9, 10, 11, 18, 19, 20, 21, 22, 23, 24]) {
        const i = (y * plain.width + x) * 4;
        assert.deepEqual([...chef.data.subarray(i, i + 4)], [...plain.data.subarray(i, i + 4)], "roda " + step + " " + x + "," + y);
      }
    const back = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE", "up", step))!;
    const rocket = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE@" + code({ body: style("Team Rocket ♂") }), "up", step))!;
    for (let y = 27; y < 31; y++) {
      const i = (y * back.width + 15) * 4;
      assert.deepEqual([...rocket.data.subarray(i, i + 4)], [...back.data.subarray(i, i + 4)], "pneu de trás " + step + " 15," + y);
    }
  }
  // a Leaf de Bicycle e surfando sem o chapéu: o cabelo comprido nas costas continua (sem buraco); com o cabelo curto do
  // Hiker, ali vai a jaqueta, também a pé
  const opaqueBelow = (picture: NonNullable<Awaited<ReturnType<typeof sprite>>>, from: number) => {
    let count = 0;
    for (let y = from; y < picture.height; y++) for (let x = 0; x < picture.width; x++) if (picture.data[(y * picture.width + x) * 4 + 3]) count++;
    return count;
  };
  for (const mode of ["BIKE", "SURF", "NORMAL"])
    for (const facing of ["down", "up", "left"] as const) {
      const plain = (await sprite(world, "OBJ_EVENT_GFX_GREEN_" + mode, facing))!;
      for (const look of [{ cap: 1 }, { head: style("Hiker"), cap: 1 }]) {
        const dressed = (await sprite(world, "OBJ_EVENT_GFX_GREEN_" + mode + "@" + code(look), facing))!;
        if (mode !== "NORMAL") assert.equal(opaqueBelow(dressed, 24), opaqueBelow(plain, 24), mode + " " + facing + " " + JSON.stringify(look) + ": sem buraco nas costas");
        if (look.head) assert.ok(!colors(dressed, 0, dressed.height).has(0xac7b41), mode + " " + facing + ": sem o cabelo comprido da Leaf");
      }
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
  // o chapéu, o cabelo e a roupa de outro personagem chegam às fotos nas cores dele: o chapéu do Chef deixa o boné branco
  // (só onde a cor do chapéu ficou original: escolhida, vale a escolhida)
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const chef = code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Chef") });
  const capArea = (picture: typeof plain) => {
    const found = new Set<string>();
    for (let y = 0; y < 20; y++) for (let x = 0; x < picture.width; x++) {
      const i = (y * picture.width + x) * 4;
      if (picture.data[i + 3]) found.add([picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(","));
    }
    return found;
  };
  const front = "assets/battle/firered-leafgreen/trainers/front/red.png";
  assert.ok(capArea(await assets.image(front)).has("197,65,65"), "o boné vermelho do Red");
  assert.ok(!capArea(await assets.image(front + "@" + chef)).has("197,65,65"), "sem o vermelho do boné do Red");
  assert.ok(capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Chef"), hat: 6 }))).has("57,115,222"), "a cor escolhida vale mais");
  // de frente, o chapéu e o cabelo mudam de forma: o boné do Youngster (da foto dele) no lugar do boné do Red, e sem
  // chapéu o cabelo aparece (nada do vermelho do boné em cima da cabeça)
  const youngster = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Youngster") })));
  assert.ok(youngster.has("255,222,74") && !youngster.has("246,205,123") && !youngster.has("255,98,90"), "o boné amarelo do Youngster, no amarelo do mapa");
  const bare = await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Nenhum") }));
  assert.ok(!capArea(bare).has("255,98,90") && !capArea(bare).has("197,65,65"), "sem o boné do Red");
  assert.ok([...Array(64).keys()].some((x) => bare.data[(10 * 64 + x) * 4 + 3]), "com o cabelo em cima da cabeça");
  // a Leaf com um cabelo curto (o do Blue) perde as mechas compridas do ombro; com um comprido (o da Beauty), não
  const leafFront = "assets/battle/firered-leafgreen/trainers/front/leaf.png";
  const shoulder = (picture: typeof plain) => [...Array(7).keys()].flatMap((dy) => [...Array(7).keys()].filter((dx) => picture.data[((22 + dy) * 64 + 40 + dx) * 4 + 3])).length;
  const styleOf = (name: string) => LOOK_STYLES.findIndex((entry) => entry.name === name);
  assert.equal(shoulder(await assets.image(leafFront + "@" + code({ cap: 1, head: styleOf("Blue") }))), 0, "sem mecha no ombro com o cabelo do Blue");
  assert.ok(shoulder(await assets.image(leafFront + "@" + code({ cap: 1, head: styleOf("Beauty") }))) > 20, "com a mecha no ombro com o cabelo da Beauty");
  // o chapéu de palha do Bug Catcher (cor de pêssego com a faixa verde, como no mapa e de costas) e o do Sailor (desenhado
  // inteiro, a mão dele fica de fora)
  const straw = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Bug Catcher") })));
  assert.ok(straw.has("246,189,148") && straw.has("57,139,0") && !straw.has("238,222,148") && !straw.has("98,164,222") && !straw.has("255,98,90"), "o chapéu de palha do Bug Catcher");
  // o boné do Fisherman com os lados vermelhos e a touca do Swimmer com o contorno cinza, como no mapa
  const fisher = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Fisherman") })));
  assert.ok(fisher.has("230,106,74") && !fisher.has("246,123,49"), "os lados vermelhos do boné do Fisherman");
  const swim = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Swimmer") })));
  assert.ok(swim.has("139,139,148") && !swim.has("49,115,172") && !swim.has("180,205,255"), "a touca do Swimmer sem o azul da foto dele");
  const sailor = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Sailor") })));
  assert.ok(sailor.has("246,246,255") && !sailor.has("189,139,106"), "o chapéu do Sailor sem a mão dele");
  // os chapéus sem foto de frente: o quepe do Policial com o distintivo dourado, e o do Chef nas cores escolhidas
  const police = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Policial") })));
  assert.ok(police.has("246,213,90") && police.has("123,106,222") && !police.has("255,98,90"), "o quepe azul do Policial");
  const chefDyed = capArea(await assets.image(front + "@" + code({ cap: LOOK_HATS.findIndex((hat) => hat.name === "Chef"), hat: 5 })));
  assert.ok(chefDyed.has("106,230,213") && !chefDyed.has("246,246,255"), "o gorro do Chef verde-água");
  // de costas, nos 5 quadros: o chapéu da Leaf no Red, o boné do Red na Leaf e, sem chapéu, cabelo no alto da cabeça
  const back = (who: "red" | "leaf", look: Partial<Look>) => assets.image(set.trainerBacks[who]!.file + "@" + code(look));
  const count = (picture: typeof plain, frame: number, color: string) => {
    let total = 0;
    for (let y = frame * 64; y < frame * 64 + 28; y++) for (let x = 0; x < 64; x++) {
      const i = (y * 64 + x) * 4;
      if (picture.data[i + 3] && [picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(",") === color) total++;
    }
    return total;
  };
  const top = (picture: typeof plain, frame: number) => ({ has: (color: string) => count(picture, frame, color) > 0 });
  const hatOf = (name: string) => LOOK_HATS.findIndex((hat) => hat.name === name);
  const [redLeafHat, leafRedCap, redBare, leafBare] = await Promise.all([
    back("red", { cap: hatOf("Chapéu da Leaf") }),
    back("leaf", { cap: hatOf("Boné do Red") }),
    back("red", { cap: hatOf("Nenhum") }),
    back("leaf", { cap: hatOf("Nenhum") }),
  ]);
  for (let frame = 0; frame < 5; frame++) {
    assert.ok(top(redLeafHat, frame).has("238,238,255") && top(redLeafHat, frame).has("57,57,123"), "o chapéu da Leaf no Red, quadro " + frame);
    // da Leaf sobra só o branco da aba do boné, nada do chapéu
    assert.ok(top(leafRedCap, frame).has("255,115,90") && count(leafRedCap, frame, "238,238,255") < 12, "o boné do Red na Leaf, quadro " + frame);
    for (const [picture, name] of [[redBare, "Red"], [leafBare, "Leaf"]] as const) {
      const colors = top(picture, frame);
      assert.ok(!colors.has("255,115,90") && !colors.has("238,238,255") && !colors.has("197,197,222"), "sem chapéu (" + name + "), quadro " + frame);
      assert.ok(colors.has("139,98,74"), "com cabelo (" + name + "), quadro " + frame);
    }
  }
  // de costas, o cabelo comprido vai junto do cabelo: a Leaf de cabelo curto fica sem ele nas costas e o Red de cabelo
  // comprido ganha o da Leaf, nos 5 quadros (contando os tons do cabelo roxo da cintura para baixo da cabeça)
  const purple = new Set(SWATCHES.hair[9]!.ramp!.map((value) => [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff].join(",")));
  const longHair = async (who: "red" | "leaf", look: Partial<Look>) => {
    const picture = await back(who, { hair: 9, ...look });
    return [0, 1, 2, 3, 4].map((frame) => {
      let total = 0;
      for (let y = frame * 64 + 40; y < frame * 64 + 64; y++) for (let x = 0; x < 64; x++) {
        const i = (y * 64 + x) * 4;
        if (picture.data[i + 3] && purple.has([picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(","))) total++;
      }
      return total;
    });
  };
  const [leafLong, leafShort, redShort, redLong] = await Promise.all([longHair("leaf", {}), longHair("leaf", { head: styleOf("Red") }), longHair("red", {}), longHair("red", { head: styleOf("Beauty") })]);
  for (let frame = 0; frame < 5; frame++) {
    assert.ok(leafLong[frame]! > 120 && leafShort[frame]! < 80, "a Leaf de cabelo curto sem o cabelo comprido nas costas, quadro " + frame);
    assert.ok(redShort[frame]! < 40 && redLong[frame]! > 120, "o Red de cabelo comprido com ele nas costas, quadro " + frame);
  }
  // de Bicycle, a roupa do Hiker muda as cores do corpo e a cabeça fica igual
  const world = loadWorld();
  const bike = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE", "left"))!;
  const hiker = (await sprite(world, "OBJ_EVENT_GFX_RED_BIKE@" + code({ body: LOOK_STYLES.findIndex((style) => style.name === "Hiker") }), "left"))!;
  assert.notDeepEqual(hiker.data, bike.data);
  // outra foto não muda
  const brock = set.trainerFronts["leader-brock"]!;
  assert.deepEqual((await assets.image(brock + "@600000")).data, (await assets.image(brock)).data);
});


test("Visual: na foto de frente todo chapéu e cabelo fecha com contorno, sem buraco nem pixel solto", { skip: !hasAssets && "sem assets" }, async () => {
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const hatOf = (name: string) => LOOK_HATS.findIndex((hat) => hat.name === name);
  const styleOf = (name: string) => LOOK_STYLES.findIndex((entry) => entry.name === name);
  const color = (picture: Awaited<ReturnType<typeof image>>, x: number, y: number) => {
    const i = (y * 64 + x) * 4;
    return picture.data[i + 3] ? [picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(",") : "";
  };
  const front = (who: "red" | "leaf", look: Partial<Look>) => image("assets/battle/firered-leafgreen/trainers/front/" + who + ".png@" + code(look));
  // o boné do Fisherman vem com o contorno marrom da foto dele em volta da parte laranja
  const fisher = await front("red", { cap: hatOf("Fisherman") });
  assert.equal(color(fisher, 37, 10), "106,74,74", "o contorno do lado direito do boné do Fisherman");
  assert.equal(color(fisher, 22, 15), "98,98,131", "a ponta esquerda da aba do Fisherman");
  // a aba do Hiker passa da cabeça: sem cabelo embaixo, fecha com o contorno do chapéu
  const hiker = await front("red", { cap: hatOf("Hiker"), head: styleOf("Blue") });
  for (const x of [21, 22]) assert.equal(color(hiker, x, 16), "0,0,24", "embaixo da aba do Hiker em " + x);
  // o chapéu de marinheiro cobre a largura da cabeça (a aba enrolada passa dos lados), em branco
  const sailor = await front("red", { cap: hatOf("Sailor") });
  for (const x of [24, 36]) assert.equal(color(sailor, x, 14), "246,246,255", "a aba do Sailor em " + x);
  // o próprio chapéu escolhido de volta é o da foto, igual ao original (a aba azul do chapéu da Leaf continua azul)
  for (const [who, cap] of [["red", "Boné do Red"], ["leaf", "Chapéu da Leaf"]] as const) {
    const raw = await image("assets/battle/firered-leafgreen/trainers/front/" + who + ".png");
    assert.deepEqual([...(await front(who, { cap: hatOf(cap) })).data], [...raw.data], who + " com o " + cap);
  }
  // e nenhum chapéu, com cabelo do jogador ou de outro, deixa buraco cercado ou pixel solto em volta da cabeça
  for (const who of ["red", "leaf"] as const) {
    const raw = await image("assets/battle/firered-leafgreen/trainers/front/" + who + ".png");
    for (let cap = 0; cap < LOOK_HATS.length; cap++)
      for (const head of [0, styleOf("Blue"), styleOf("Beauty"), styleOf("Leaf")]) {
        const picture = await front(who, { cap, head, hair: 6 });
        const on = (target: typeof picture, x: number, y: number) => x >= 0 && y >= 0 && x < 64 && y < 64 && target.data[(y * 64 + x) * 4 + 3]! > 0;
        const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
        for (let y = 0; y < 40; y++)
          for (let x = 0; x < 64; x++) {
            const around = sides.filter(([dx, dy]) => on(picture, x + dx, y + dy)).length;
            const where = who + " cap " + cap + " head " + head + " em " + x + "," + y;
            if (on(picture, x, y)) assert.ok(around > 0, "pixel solto: " + where);
            else if (around === 4) assert.ok(!on(raw, x, y) && sides.every(([dx, dy]) => on(raw, x + dx, y + dy)), "buraco: " + where);
          }
      }
  }
  // sem chapéu, o cabelo fica rente à cabeça do jogador: não sobe acima de onde ia o chapéu nem passa dos ombros
  const top = (picture: Awaited<ReturnType<typeof image>>) => {
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (picture.data[(y * 64 + x) * 4 + 3]) return y;
    return 64;
  };
  const width = (picture: Awaited<ReturnType<typeof image>>, y: number) => {
    const xs = [...Array(64).keys()].filter((x) => picture.data[(y * 64 + x) * 4 + 3]);
    return xs.length ? Math.max(...xs) - Math.min(...xs) + 1 : 0;
  };
  for (const [who, head] of [["leaf", 0], ["leaf", styleOf("Lass")], ["leaf", styleOf("Bug Catcher")], ["red", 0], ["red", styleOf("Lass")], ["red", styleOf("Bug Catcher")]] as const) {
    const bare = await front(who, { cap: hatOf("Nenhum"), head });
    assert.ok(top(bare) >= 8, who + " head " + head + ": o cabelo começa em " + top(bare));
    assert.ok(width(bare, 14) <= 17, who + " head " + head + ": o cabelo tem " + width(bare, 14) + " de largura");
  }
});

test("Mapa: no mato alto a folhagem cobre as pernas de quem está parado nele, como no FireRed", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  const map = world.maps.MAP_ROUTE1!;
  const grass = world.behaviors.MB_TALL_GRASS;
  assert.equal(cellBehavior(cellAt(map, 12, 7)!), grass);
  assert.notEqual(cellBehavior(cellAt(map, 12, 5)!), grass);
  const feet = async (x: number, y: number, hidePlayer: boolean) => {
    const camera = { originX: x * 16 - 112, originY: y * 16 - 72, viewW: 240, viewH: 160 };
    const canvas = await composeOverworld(world, { map: "MAP_ROUTE1", player: { x, y, facing: "down", elevation: 3 } as never, objects: [] }, camera, { female: false, hidePlayer });
    const rows = (from: number, to: number) => [...Array(to - from).keys()].flatMap((k) => [...canvas.data.subarray(((88 - 16 + from + k) * 240 + 112) * 4, ((88 - 16 + from + k) * 240 + 128) * 4)]);
    return { legs: rows(13, 15), body: rows(4, 9) };
  };
  const [inGrass, emptyGrass, onPath, emptyPath] = await Promise.all([feet(12, 7, false), feet(12, 7, true), feet(12, 5, false), feet(12, 5, true)]);
  const leaves = await image(world.graphics.TALL_GRASS!.file);
  assert.deepEqual(inGrass.legs, [...leaves.data.subarray(13 * 16 * 4, 15 * 16 * 4)], "as pernas ficam atrás da folhagem (o quadro parado do mato alto)");
  assert.notDeepEqual(inGrass.body, emptyGrass.body, "o corpo aparece acima do mato");
  assert.notDeepEqual(onPath.legs, emptyPath.legs, "fora do mato, as pernas aparecem");
});

test("Visual: de costas, o cabelo sem chapéu é cabelo (sem a abertura e a viseira do boné) e o Swimmer, o Sailor e o Chef têm formatos próprios", { skip: !hasAssets && "sem assets" }, async () => {
  const assets = await loadDefaultBattleAssets();
  const set = assets.set("firered-leafgreen");
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const hatOf = (name: string) => LOOK_HATS.findIndex((hat) => hat.name === name);
  const back = (who: "red" | "leaf", look: Partial<Look>) => assets.image(set.trainerBacks[who]!.file + "@" + code(look));
  const color = (picture: Awaited<ReturnType<typeof back>>, frame: number, x: number, y: number) => {
    const i = ((frame * 64 + y) * 64 + x) * 4;
    return picture.data[i + 3] ? [picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(",") : "";
  };
  const bare = await back("red", { cap: hatOf("Nenhum") });
  // a abertura preta de trás do boné (31..33, 24..26 no quadro 0) vira cabelo, e a franja para na bochecha
  for (const [x, y] of [[31, 24], [32, 25], [33, 26]]) assert.equal(color(bare, 0, x!, y!), color(bare, 0, 36, y!), "sem a abertura do boné em " + x + "," + y);
  for (const x of [51, 52]) assert.ok(["", "0,0,0"].includes(color(bare, 0, x, 29)), "a franja não passa do rosto em " + x);
  // as três toucas: o Sailor com a aba enrolada mais larga, o Chef mais alto e com a faixa mais estreita que a copa
  const width = (picture: typeof bare, y: number) => [...Array(64).keys()].filter((x) => color(picture, 0, x, y)).length;
  const top = (picture: typeof bare) => [...Array(64).keys()].find((y) => width(picture, y) > 0)!;
  const [swimmer, sailor, chef] = await Promise.all([back("red", { cap: hatOf("Swimmer") }), back("red", { cap: hatOf("Sailor") }), back("red", { cap: hatOf("Chef") })]);
  assert.ok(top(chef) < top(sailor) && top(sailor) < top(swimmer), "o Chef é o mais alto e o Swimmer o mais baixo");
  assert.ok(width(sailor, 25) > width(swimmer, 25), "a aba enrolada do Sailor é mais larga que a touca");
  const cloth = (picture: typeof bare, y: number) => [...Array(64).keys()].filter((x) => color(picture, 0, x, y).split(",").reduce((sum, value) => sum + Number(value || 0), 0) > 540).length;
  assert.ok(cloth(chef, 20) > cloth(chef, 26), "a copa do Chef é mais larga que a faixa");
  // os quepes do Capitão e do Policial: a copa chata em cima (sem o calombo do boné) e a faixa escura embaixo
  const captain = await back("red", { cap: hatOf("Capitão") });
  assert.ok(width(captain, top(captain)) >= 10, "o alto do quepe é chato");
  assert.equal(color(captain, 0, 40, 26), "139,139,148", "a faixa cinza do quepe do Capitão");
  // as cores da roupa vêm da peça principal: a camisa vermelha do Hiker (não o cinza da barba) e o jaleco branco do Chef
  // (não o lenço vermelho)
  const topOf = (name: string) => styleRamps({ ...DEFAULT_LOOK, body: LOOK_STYLES.findIndex((entry) => entry.name === name) }).top!;
  assert.deepEqual(topOf("Hiker"), [0xe66a4a, 0x943929, 0x521000]);
  assert.equal(topOf("Chef")[0], 0xffffff);
  // a roupa de outro personagem leva junto as mangas da camiseta do Red, e a munhequeira fica azul-marinho
  const scientist = await back("red", { body: LOOK_STYLES.findIndex((entry) => entry.name === "Scientist") });
  assert.notEqual(color(scientist, 0, 45, 52), "57,57,123", "a manga do jaleco do Scientist");
  assert.equal(color(scientist, 3, 49, 28), "57,57,123", "a munhequeira continua");
  // de frente também: a manga do braço levantado vai na cor do jaleco, e a barra da camiseta embaixo do colete fica preta
  const front = await image("assets/battle/firered-leafgreen/trainers/front/red.png@" + code({ body: LOOK_STYLES.findIndex((entry) => entry.name === "Scientist") }));
  const at = (x: number, y: number) => [0, 1, 2].map((k) => front.data[(y * 64 + x) * 4 + k]).join(",");
  assert.notEqual(at(25, 26), "24,41,82", "a manga do jaleco de frente");
  assert.equal(at(28, 40), "24,41,82", "a barra da camiseta");
  // a calça branca do jaleco: a perna de trás fica cinza-claro (o tom médio do pano branco das fotos), não cinza-escuro
  const shade = at(36, 45).split(",").map(Number).reduce((a, b) => a + b, 0);
  assert.ok(shade > 500, "a perna de trás da calça branca: " + at(36, 45));
  // e a touca do Swimmer não tem o pontinho da abertura do boné: a sombra de trás é de um tom só
  assert.equal(new Set([[30, 23], [31, 24], [32, 25], [33, 26]].map(([x, y]) => color(swimmer, 0, x!, y!))).size, 1);
  // a boca da Leaf no arremesso é da cor da boca, não da saia
  const leafRaw = await back("leaf", {});
  const leafSkirt = await back("leaf", { body: LOOK_STYLES.findIndex((entry) => entry.name === "Bug Catcher") });
  for (const [frame, x, y] of [[3, 36, 39], [2, 44, 41]] as const) assert.equal(color(leafSkirt, frame, x, y), color(leafRaw, frame, x, y), "a boca no quadro " + frame);
});

test("Visual: na foto de frente cada pixel da roupa, da pele e do sapato segue a peça certa", { skip: !hasAssets && "sem assets" }, async () => {
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const front = (who: "red" | "leaf", look: Partial<Look>) => image("assets/battle/firered-leafgreen/trainers/front/" + who + ".png@" + code(look));
  const color = (picture: Awaited<ReturnType<typeof image>>, x: number, y: number) => {
    const i = (y * 64 + x) * 4;
    return (picture.data[i]! << 16) | (picture.data[i + 1]! << 8) | picture.data[i + 2]!;
  };
  const red = await front("red", {}), leaf = await front("leaf", {});
  // a sombra do zíper no peito do Red é da jaqueta: com a pele escura ela não vira mancha marrom, e com a jaqueta branca
  // ela acompanha a jaqueta
  const dark = await front("red", { skin: 4 });
  for (const [x, y] of [[30, 27], [32, 30], [35, 37]] as const) assert.equal(color(dark, x, y), color(red, x, y), "a sombra do zíper em " + x + "," + y);
  const scientist = await front("red", { body: LOOK_STYLES.findIndex((entry) => entry.name === "Scientist") });
  assert.notEqual(color(scientist, 32, 30), color(red, 32, 30), "a sombra do zíper acompanha a jaqueta");
  // a calça não aparece embaixo do sapato do Red, e a sola continua clara com sapato de outra cor
  const yellow = await front("red", { bottom: 3 });
  for (const [x, y] of [[22, 62], [26, 59], [43, 60]] as const) assert.equal(color(yellow, x, y), color(red, x, y), "o sapato em " + x + "," + y);
  // nas fotos, o tom escuro da pele fica entre o médio e o escuro da cor escolhida (o braço da Pokébola não vira contorno)
  const skin = SWATCHES.skin[4]!.ramp!;
  assert.notEqual(color(dark, 40, 35), skin[2], "o braço da Pokébola com a pele escura");
  // o brilho do joelho da Leaf é da pele, e as meias acompanham a blusa
  assert.notEqual(color(await front("leaf", { skin: 4 }), 26, 44), 0xffffff, "o joelho da Leaf com a pele escura");
  assert.notEqual(color(await front("leaf", { top: 1 }), 22, 55), color(leaf, 22, 55), "as meias da Leaf na cor da blusa");
  // a calça Marinho escolhida fica com o tom claro perto do médio, como o jeans da foto (as duas pernas na mesma cor)
  const shine = (value: number) => ((value >> 16) & 0xff) * 3 + ((value >> 8) & 0xff) * 6 + (value & 0xff);
  const navy = await front("red", { bottom: 7 });
  const pants = (raw: number) => [...Array(64 * 64).keys()].map((i) => [i % 64, Math.floor(i / 64)] as const).filter(([x, y]) => y > 40 && color(red, x, y) === raw).map(([x, y]) => color(navy, x, y));
  const [lightLeg, middleLeg] = [pants(0x7bbdde)[0]!, pants(0x528bb4)[0]!];
  assert.ok(shine(lightLeg) / shine(middleLeg) <= 1.5, "a perna clara da calça Marinho: " + lightLeg.toString(16) + " contra " + middleLeg.toString(16));
});

test("Visual: a própria roupa, o próprio chapéu e o próprio cabelo dão a foto original, de frente e de costas", { skip: !hasAssets && "sem assets" }, async () => {
  const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
  const styleOf = (name: string) => LOOK_STYLES.findIndex((entry) => entry.name === name);
  const hatOf = (name: string) => LOOK_HATS.findIndex((hat) => hat.name === name);
  const pictures = { red: ["front/red.png", "red-back.png"], leaf: ["front/leaf.png", "leaf-back.png"] };
  const own = { red: { body: styleOf("Red"), head: styleOf("Red"), cap: hatOf("Boné do Red") }, leaf: { body: styleOf("Leaf"), head: styleOf("Leaf"), cap: hatOf("Chapéu da Leaf") } };
  for (const who of ["red", "leaf"] as const)
    for (const picture of pictures[who]) {
      const file = "assets/battle/firered-leafgreen/trainers/" + picture;
      const raw = await image(file);
      for (const look of [{ body: own[who].body }, { cap: own[who].cap }, own[who]])
        assert.deepEqual([...(await image(file + "@" + code(look))).data], [...raw.data], who + " " + picture + " " + JSON.stringify(look));
    }
});
