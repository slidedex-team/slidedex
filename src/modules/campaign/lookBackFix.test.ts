import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { applyLookSheet, DEFAULT_LOOK, encodeLook, LOOK_HATS, LOOK_STYLES, type Look } from "./look.js";
import { sleeves } from "./lookBack.js";
import { styleRamps } from "./lookStyles.js";
import { image } from "./render.js";

const hasAssets = existsSync(path.join(paths.assets, "battle", "firered-leafgreen", "trainers", "red-back.png"));
const TRAINERS = "assets/battle/firered-leafgreen/trainers/";
const code = (look: Partial<Look>) => encodeLook({ ...DEFAULT_LOOK, ...look });
const hatOf = (name: string) => LOOK_HATS.findIndex((hat) => hat.name === name);
const styleOf = (name: string) => LOOK_STYLES.findIndex((style) => style.name === name);
const back = (who: "red" | "leaf", look: Partial<Look>) => image(TRAINERS + who + "-back.png@" + code(look));
type Picture = Awaited<ReturnType<typeof image>>;
const color = (picture: Picture, frame: number, x: number, y: number) => {
  const i = ((frame * 64 + y) * 64 + x) * 4;
  return picture.data[i + 3] ? [picture.data[i], picture.data[i + 1], picture.data[i + 2]].join(",") : "";
};
const count = (picture: Picture, frame: number, rgb: string, x0: number, x1: number, y0: number, y1: number) => {
  let total = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (color(picture, frame, x, y) === rgb) total++;
  return total;
};

test("Foto de costas: sem chapéu não sobra a sombra da aba nem a ponta do cabelo que ficava embaixo dela", { skip: !hasAssets && "sem assets" }, async () => {
  const leaf = await back("leaf", { cap: hatOf("Nenhum") });
  // a faixa escura (o castanho mais escuro do cabelo, 3 linhas logo abaixo de onde era a aba) vira o tom do meio
  assert.ok(count(leaf, 0, "90,65,41", 17, 33, 31, 32) <= 2, "a faixa escura no quadro 0: " + count(leaf, 0, "90,65,41", 17, 33, 31, 32));
  assert.ok(count(leaf, 1, "90,65,41", 15, 35, 35, 36) <= 2, "a faixa escura no quadro 1: " + count(leaf, 1, "90,65,41", 15, 35, 35, 36));
  // o degrau para fora da cabeça (a ponta do cabelo embaixo da aba) sai: a beira desce reta
  for (const [frame, x, y] of [[0, 16, 32], [0, 15, 32], [1, 13, 36], [1, 12, 36]] as const) assert.equal(color(leaf, frame, x, y), "", "o degrau em " + frame + ":" + x + "," + y);
  // o Red de cabelo comprido sem chapéu: sem a faixa escura e sem os riscos pretos soltos no quadro 1
  const red = await back("red", { cap: hatOf("Nenhum"), head: styleOf("Leaf") });
  assert.ok(count(red, 0, "106,41,41", 22, 40, 30, 31) <= 2, "a faixa escura no Red: " + count(red, 0, "106,41,41", 22, 40, 30, 31));
  assert.ok(count(red, 1, "0,0,0", 24, 30, 37, 39) <= 2, "os pretos soltos no quadro 1: " + count(red, 1, "0,0,0", 24, 30, 37, 39));
});

test("Foto de costas: a Leaf de cabelo curto não tem os restos pretos do cabelo comprido no meio da blusa", { skip: !hasAssets && "sem assets" }, async () => {
  const short = await back("leaf", { head: styleOf("Blue"), top: 9 });
  for (const [frame, x, y] of [[3, 27, 45], [3, 26, 48], [3, 26, 50], [4, 27, 52], [4, 28, 54], [4, 27, 55]] as const)
    assert.ok(!["0,0,0", ""].includes(color(short, frame, x, y)), "blusa em " + frame + ":" + x + "," + y + ": " + color(short, frame, x, y));
});

test("Foto de costas: o chapéu de cada um nas cores do boneco do mapa", { skip: !hasAssets && "sem assets" }, async () => {
  // a faixa do Bug Catcher é verde, como no mapa e de frente (não oliva)
  for (const who of ["red", "leaf"] as const) {
    const bug = await back(who, { cap: hatOf("Bug Catcher") });
    assert.ok(count(bug, 0, "57,139,0", 0, 63, 0, 34) + count(bug, 0, "32,65,16", 0, 63, 0, 34) > 4, who + ": a faixa verde");
    assert.equal(count(bug, 0, "164,131,32", 0, 63, 0, 34), 0, who + ": sem a faixa oliva");
  }
  // os bonés sem aba branca (Camper, Picnicker e Rocket): a aba do boné do Red fica no tom do chapéu (o branco que sobra é
  // o da gola, o mesmo de sem chapéu)
  const white = (picture: Picture, frame: number) => count(picture, frame, "238,238,255", 0, 63, 0, 33) + count(picture, frame, "197,197,222", 0, 63, 0, 33);
  for (const who of ["red", "leaf"] as const) {
    const bare = await back(who, { cap: hatOf("Nenhum") });
    for (const name of ["Camper", "Picnicker", "Team Rocket ♂", "Team Rocket ♀"]) {
      const cap = await back(who, { cap: hatOf(name) });
      for (let frame = 0; frame < 5; frame++) assert.ok(white(cap, frame) <= white(bare, frame), name + " (" + who + ") sem a aba branca no quadro " + frame + ": " + white(cap, frame) + " > " + white(bare, frame));
    }
  }
});

test("Foto de costas: as toucas na Leaf sem o risco claro do cabelo nem a linha preta dupla", { skip: !hasAssets && "sem assets" }, async () => {
  const swimmer = await back("leaf", { cap: hatOf("Swimmer"), head: styleOf("Red") });
  // o tom mais claro do cabelo do Red (a aba do chapéu da Leaf virada cabelo) não aparece embaixo da touca
  assert.equal(count(swimmer, 0, "172,123,65", 36, 44, 28, 30), 0, "o risco claro embaixo da touca");
  // as linhas pretas de 2 pixels de altura (entre duas cores) são as do desenho, as mesmas da touca do Swimmer
  const doubles = (picture: Picture) => {
    let total = 0;
    const black = (frame: number, x: number, y: number) => color(picture, frame, x, y) === "0,0,0";
    const filled = (frame: number, x: number, y: number) => color(picture, frame, x, y) !== "" && !black(frame, x, y);
    for (let frame = 0; frame < 5; frame++)
      for (let y = 18; y < 40; y++)
        for (let x = 1; x < 63; x++) if (black(frame, x, y) && black(frame, x, y + 1) && filled(frame, x, y - 1) && filled(frame, x, y + 2) && color(picture, frame, x - 1, y) && color(picture, frame, x + 1, y)) total++;
    return total;
  };
  for (const name of ["Sailor", "Chef", "Capitão"]) {
    const dome = await back("leaf", { cap: hatOf(name), head: styleOf("Red") });
    assert.ok(doubles(dome) <= doubles(swimmer) + 3, name + ": linhas pretas duplas embaixo da touca: " + doubles(dome) + " (Swimmer: " + doubles(swimmer) + ")");
  }
});

test("Foto de costas e de frente: a munhequeira e as mangas da camiseta do Red", { skip: !hasAssets && "sem assets" }, async () => {
  // a munhequeira da Leaf fica azul-marinho em todos os quadros, como a do Red
  const leaf = await back("leaf", { top: 5 });
  for (const [frame, x, y] of [[1, 8, 54], [2, 10, 36], [3, 49, 28], [4, 49, 59]] as const) assert.equal(color(leaf, frame, x, y), "57,57,123", "munhequeira no quadro " + frame);
  // a roupa sem manga (a regata do Poké Dude) e a do próprio Red deixam a camiseta como só trocar a cor da jaqueta
  const jacket = await back("red", { top: 6 });
  for (const body of [styleOf("Poké Dude"), styleOf("Red")]) {
    const dressed = await back("red", { top: 6, body });
    assert.equal(color(dressed, 0, 45, 52), color(jacket, 0, 45, 52), "a manga de costas com a roupa " + body);
  }
  const raw = await image(TRAINERS + "front/red.png");
  const front = (look: Partial<Look>) => {
    const full = { ...DEFAULT_LOOK, ...look };
    return sleeves(raw, applyLookSheet(raw, { sheet: "red_front" }, full, styleRamps(full, false, true)), "red_front", full);
  };
  const at = (picture: Picture, x: number, y: number) => color(picture, 0, x, y);
  assert.equal(at(front({ top: 6, body: styleOf("Poké Dude") }), 25, 26), at(front({ top: 6 }), 25, 26), "a manga do braço levantado de frente");
  assert.equal(at(front({ body: styleOf("Red") }), 25, 26), at(raw, 25, 26), "a roupa do próprio Red deixa a manga original");
});

test("Foto de costas: o Swimmer ♂ fica sem camisa (sem as mangas azul-marinho e sem a gola), e com a cor da roupa escolhida volta a ter camisa", { skip: !hasAssets && "sem assets" }, async () => {
  // o tronco e os braços, sem a munhequeira na mão (que fica, como a do Swimmer no mapa)
  const navy = (picture: Picture, frame: number) => count(picture, frame, "90,98,189", 20, 63, 38, 63) + count(picture, frame, "57,57,123", 20, 63, 38, 63);
  const collar = (picture: Picture) => count(picture, 0, "238,238,255", 30, 50, 40, 44) + count(picture, 0, "197,197,222", 30, 50, 40, 44);
  const [plain, swimmer, dark, shirt] = await Promise.all([back("red", {}), back("red", { body: styleOf("Swimmer ♂") }), back("red", { body: styleOf("Swimmer ♂"), skin: 4 }), back("red", { body: styleOf("Swimmer ♂"), top: 5 })]);
  assert.ok(navy(plain, 0) > 40 && collar(plain) > 10, "o Red tem a camiseta e a gola");
  for (const frame of [0, 1, 3]) assert.ok(navy(swimmer, frame) <= 4, "as mangas no quadro " + frame + ": " + navy(swimmer, frame));
  assert.equal(collar(swimmer), 0, "a gola");
  assert.ok(count(swimmer, 0, "255,230,180", 40, 63, 44, 63) > 10, "o braço de fora com a pele da foto");
  assert.ok(count(dark, 0, "156,106,74", 40, 63, 44, 63) > 10, "com a pele escolhida");
  assert.ok(count(shirt, 0, "255,230,180", 40, 63, 44, 52) < count(swimmer, 0, "255,230,180", 40, 63, 44, 52), "com cor de roupa, a manga é de pano");
});
