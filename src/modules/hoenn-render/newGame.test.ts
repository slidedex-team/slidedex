import assert from "node:assert/strict";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { renderGenderChoice } from "../registration/render.js";
import { composeEmeraldBirchScreen, renderEmeraldBirchFarewell, renderEmeraldBirchIntro, renderEmeraldGenderClip, speechBoxes } from "./birch.js";
import { composeEmeraldStarterScreen, renderEmeraldStarterClip } from "./starter.js";

const bytes = (image: RgbaImage) => Buffer.from(image.data).toString("base64");
const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 3)];
const isGif = (data: Buffer) => data.subarray(0, 6).toString("latin1") === "GIF89a";

test("fala do Birch: \\p limpa a caixa e \\l sobe uma linha", () => {
  assert.deepEqual(speechBoxes("Um\\ndois\\ltrês\\pQuatro\\p"), ["Um\ndois", "dois\ntrês", "Quatro"]);
});

test("abertura do Emerald: cada parada é diferente e o chão desliza 60 pixels com o jogador", async () => {
  const screens = await Promise.all([
    composeEmeraldBirchScreen({ step: "speech", text: "Oi!" }),
    composeEmeraldBirchScreen({ step: "speech", text: "Oi!", lotad: true }),
    composeEmeraldBirchScreen({ step: "gender", gender: "male" }),
    composeEmeraldBirchScreen({ step: "gender", gender: "female" }),
    composeEmeraldBirchScreen({ step: "gender", gender: "female", frame: 4 }),
    composeEmeraldBirchScreen({ step: "name", gender: "male" }),
    composeEmeraldBirchScreen({ step: "confirm-name", gender: "male", name: "BRENDAN" }),
  ]);
  assert.equal(new Set(screens.map(bytes)).size, screens.length);
  assert.deepEqual(pixel(screens[0]!, 80, 90), [255, 255, 164]);
  assert.deepEqual(pixel(screens[2]!, 80, 90), [0, 0, 0]);
  assert.deepEqual(pixel(screens[2]!, 140, 90), [255, 255, 164]);
});

test("abertura do Emerald: os três GIFs e a pergunta do cadastro", async () => {
  const [intro, gender, farewell] = await Promise.all([renderEmeraldBirchIntro({ scale: 1 }), renderEmeraldGenderClip({ scale: 1 }), renderEmeraldBirchFarewell({ gender: "female", name: "MAY" }, { scale: 1 })]);
  for (const clip of [intro, gender, farewell]) assert.ok(isGif(clip.gif) && clip.durationMs > 4000);
  assert.ok(!(await renderGenderChoice("emerald", "")).equals(await renderGenderChoice("emerald", "", "female")));
});

test("mala do Birch: a mão em cada Poké Ball, a faixa do nome e o Pokémon escolhido", async () => {
  const starters = [
    { species: 252, name: "TREECKO", category: "Pokémon Lagartixa da Floresta" },
    { species: 255, name: "TORCHIC", category: "Pokémon Pintinho" },
    { species: 258, name: "MUDKIP", category: "Pokémon Peixe da Lama" },
  ] as const;
  const screens = await Promise.all(([0, 1, 2] as const).flatMap((cursor) => [composeEmeraldStarterScreen({ starters, cursor }), composeEmeraldStarterScreen({ starters, cursor, chosen: true })]));
  assert.equal(new Set(screens.map(bytes)).size, 6);
  assert.equal(bytes(screens[2]!), bytes(await composeEmeraldStarterScreen({ starters })));
  assert.deepEqual(pixel(screens[1]!, 120, 27), [255, 255, 255]);
  assert.ok(isGif((await renderEmeraldStarterClip({ starters, cursor: 2 }, { scale: 1 })).gif));
});
