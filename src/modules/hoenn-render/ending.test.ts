import assert from "node:assert/strict";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { composeDiplomaScreen } from "../diploma-render/index.js";
import { composeHofFrames, composeHofPcScreen, type HofMon } from "../hall-of-fame-render/index.js";
import { playerGraphics, sprite } from "../campaign/render.js";
import { loadWorld } from "../campaign/world.js";
import { creditsMons, playEmeraldCredits } from "./credits.js";
import { hoennManifest } from "./kit.js";

const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
const same = (a: RgbaImage, b: RgbaImage) => Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;
const mon = (species: number, name: string): HofMon => ({ species, nickname: name, speciesName: name, gender: "male", level: 50, otId: 1234 });
const team = [mon(254, "SCEPTILE"), mon(310, "MANECTRIC")];

test("Hall da Fama do Emerald: cada Pokémon para 120 quadros e as faixas do fundo somem com o jogador", async () => {
  const frames = await composeHofFrames({ versionGroup: "emerald", team, player: { name: "MAY", female: true, trainerId: 7, playMinutes: 61 } });
  assert.equal(frames.filter((frame) => frame.duration === 120).length, team.length + 1);
  const band = pixel(frames[0]!.image, 0, 150);
  const last = frames.at(-1)!.image;
  assert.notDeepEqual(band, pixel(frames[0]!.image, 0, 100));
  assert.deepEqual(pixel(last, 239, 104), pixel(frames[0]!.image, 239, 104));
  assert.notDeepEqual(pixel(frames.at(-2)!.image, 0, 150), band);
});

test("Hall da Fama do PC do Emerald: a barra verde de cima e o número de Hoenn", async () => {
  const screen = { versionGroup: "emerald", number: 3, selected: 0 } as const;
  const hoenn = await composeHofPcScreen({ ...screen, team: [{ ...team[0]!, dexNumber: 3 }, team[1]!] });
  assert.deepEqual(pixel(hoenn, 239, 15), [0, 139, 90]);
  assert.ok(!same(hoenn, await composeHofPcScreen({ ...screen, team })));
  assert.ok(!same(hoenn, await composeHofPcScreen({ ...screen, team: [{ ...team[0]!, dexUnknown: true }, team[1]!] })));
});

test("diploma do Emerald: o de Hoenn e o nacional", async () => {
  const hoenn = await composeDiplomaScreen({ versionGroup: "emerald", playerName: "MAY" });
  const national = await composeDiplomaScreen({ versionGroup: "emerald", playerName: "MAY", national: true });
  assert.ok(!same(hoenn, national));
  assert.ok(!same(hoenn, await composeDiplomaScreen({ playerName: "MAY" })));
});

test("créditos do Emerald: 57 páginas, os capturados com o inicial por último e o THE END", async () => {
  assert.equal(hoennManifest<{ pages: unknown[] }>("ending").pages.length, 57);
  let state = 0;
  const random = () => (state = (state * 31 + 17) & 0xffff);
  const few = creditsMons([1, 2, 254], 254, random);
  assert.equal(few.length, 71);
  assert.equal(few.at(-1), 254);
  const many = creditsMons(Array.from({ length: 200 }, (_, i) => i + 1), 7, random);
  assert.equal(many.filter((species) => species === 7).length, 1);
  assert.equal(many.at(-1), 7);

  let clock = 0;
  let last: RgbaImage | undefined;
  const rider = await Promise.all(([1, 0, 2, 0] as const).map(async (step) => (await sprite(loadWorld("hoenn"), playerGraphics(false, "bike"), "left", step))!));
  await playEmeraldCredits({ female: false, rider, caught: [252, 263], starter: 252 }, (image, duration) => {
    clock += duration;
    last = image;
  }, { bike: 60, mons: 60 });
  assert.ok(clock > 10_000 && clock < 11_000, String(clock));
  assert.deepEqual(pixel(last!, 0, 0), [0, 0, 0]);
  assert.ok(last!.data.some((value, i) => i % 4 !== 3 && value > 200));
});
