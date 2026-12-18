import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { DEFAULT_LOOK, encodeLook, lookMask, LOOK_STYLES, type LookSheet } from "./look.js";
import { styleRamps } from "./lookStyles.js";
import { image, sprite } from "./render.js";
import { loadWorld } from "./world.js";

const hasAssets = existsSync(path.join(paths.assets, "overworld"));

const bodyOf = (name: string) => LOOK_STYLES.findIndex((entry) => entry.name === name);
const photoOf = (name: string) => styleRamps({ ...DEFAULT_LOOK, body: bodyOf(name) }, false, true);
const light = (color: number) => ((color >> 16) & 0xff) * 3 + ((color >> 8) & 0xff) * 6 + (color & 0xff);
const sum = (color: number) => ((color >> 16) & 0xff) + ((color >> 8) & 0xff) + (color & 0xff);
const hex = (ramp: readonly number[] | undefined) => (ramp ?? []).map((color) => color.toString(16).padStart(6, "0")).join("/");

test("Roupa de outro personagem: nas fotos a peça fica na cor principal do boneco do mapa", { skip: !hasAssets && "sem assets" }, () => {
  // a jaqueta cáqui do Gentleman (a gravata vermelha não vira o tom médio)
  assert.equal(photoOf("Gentleman").top?.[1], 0xcdac62, "Gentleman " + hex(photoOf("Gentleman").top));
  // o terno do Giovanni não fica quase branco
  const giovanni = photoOf("Giovanni").top;
  assert.ok(giovanni?.every((color) => light(color) < light(0xc5c5d5)), "Giovanni " + hex(giovanni));
  // o uniforme da Team Rocket é escuro, como no mapa
  for (const name of ["Team Rocket ♂", "Team Rocket ♀"]) assert.equal(photoOf(name).top?.[1], 0x4a4a5a, name + " " + hex(photoOf(name).top));
  // a roupa da Daisy é verde-limão, sem o oliva do cabelo
  for (const part of ["top", "bottom"] as const) {
    const ramp = photoOf("Daisy")[part];
    assert.equal(ramp?.[1], 0x83cd31, "Daisy " + part + " " + hex(ramp));
    assert.ok(!ramp?.includes(0x525220), "Daisy " + part + " " + hex(ramp));
  }
  // a calça branca da Swimmer: branco no claro e cinza-claro no médio (não as duas pernas brancas)
  const swimmer = photoOf("Swimmer ♀").bottom!;
  assert.ok(swimmer[0] === 0xffffff && swimmer[1] !== 0xffffff && sum(swimmer[1]!) > 540, hex(swimmer));
});

test("Roupa de outro personagem: nas fotos o tom claro e o escuro ficam perto do médio (as duas pernas da mesma cor)", { skip: !hasAssets && "sem assets" }, () => {
  for (const name of ["Red", "Blue", "Youngster", "Cooltrainer ♀", "Hiker", "Daisy"])
    for (const part of ["top", "bottom"] as const) {
      const ramp = photoOf(name)[part];
      if (!ramp) continue;
      const [lighter, middle, darker] = ramp as [number, number, number];
      assert.ok(light(lighter) / light(middle) <= 1.46 && light(middle) / light(darker) <= 1.46, name + " " + part + " " + hex(ramp));
    }
});

test("Roupa do próprio jogador: o Red com a roupa do Red e a Leaf com a da Leaf ficam como no desenho do jogo", { skip: !hasAssets && "sem assets" }, async () => {
  const world = loadWorld();
  for (const [gfx, body] of [["RED", 1], ["GREEN", 2]] as const)
    for (const kind of ["BIKE", "SURF"])
      for (const facing of ["down", "up", "left", "right"] as const)
        for (const step of [0, 1, 2] as const) {
          const plain = (await sprite(world, `OBJ_EVENT_GFX_${gfx}_${kind}`, facing, step))!;
          const dressed = (await sprite(world, `OBJ_EVENT_GFX_${gfx}_${kind}@` + encodeLook({ ...DEFAULT_LOOK, body }), facing, step))!;
          assert.deepEqual([...dressed.data], [...plain.data], gfx + " " + kind + " " + facing + " " + step);
        }
  // na foto de frente, a calça do Red e a blusa da Leaf ficam nas cores da foto
  for (const [who, body, sheet, letter] of [["red", 1, "red_front", "b"], ["leaf", 2, "leaf_front", "t"]] as const) {
    const file = `assets/battle/firered-leafgreen/trainers/front/${who}.png`;
    const [plain, dressed] = [await image(file), await image(file + "@" + encodeLook({ ...DEFAULT_LOOK, body }))];
    const mask = lookMask(sheet as LookSheet)!;
    for (let y = 0; y < plain.height; y++)
      for (let x = 0; x < plain.width; x++) {
        if (mask.rows[y]?.[x] !== letter) continue;
        const i = (y * plain.width + x) * 4;
        assert.deepEqual([...dressed.data.slice(i, i + 4)], [...plain.data.slice(i, i + 4)], who + " " + letter + " em " + x + "," + y);
      }
  }
});
