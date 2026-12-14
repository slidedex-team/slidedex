import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { evolutionAnimation } from "./evolution.js";

const ready = existsSync(path.join(paths.assets, "evolution", "scene.json")) && existsSync(path.join(paths.generatedData, "battle-assets.json"));
const skip = ready ? false : "rode npx tsx tools/scraper/cli.ts evolution (assets/evolution ausente)";

const pixel = (image: { width: number; data: Uint8Array }, x: number, y: number) => {
  const i = (y * image.width + x) * 4;
  return [image.data[i]!, image.data[i + 1]!, image.data[i + 2]!];
};

test("tela de evolução: entra do preto, fica branca no meio e termina com o cenário e a evolução colorida", { skip }, async () => {
  const result = await evolutionAnimation(
    {
      kind: "evolution",
      versionGroup: "firered-leafgreen",
      from: { species: 4, shiny: false, gender: "male" },
      to: { species: 5, shiny: false, gender: "male" },
      messages: { start: "O quê?\nCHARMANDER está evoluindo!", end: "Parabéns! Seu CHARMANDER\nevoluiu para CHARMELEON!" },
      seed: 1,
    },
    { frameStep: 4 },
  );
  // Task_EvolutionScene inteiro com as esperas fixas no lugar dos sons fica perto de 1650 quadros (27 s)
  assert.ok(result.gameFrames > 1400 && result.gameFrames < 1900, "quadros: " + result.gameFrames);
  assert.equal(result.frames.length, result.durations.length);
  assert.deepEqual(pixel(result.frames[0]!, 120, 64), [0, 0, 0]);
  const flashed = result.frames.some((frame) => [10, 120, 230].every((x) => pixel(frame, x, 20).every((c) => c === 255)));
  assert.ok(flashed, "o spray deixa a tela toda branca");
  const last = result.frames.at(-1)!;
  assert.notDeepEqual(pixel(last, 10, 60), [0, 0, 0], "o cenário volta no fim");
  const center = [] as number[][];
  for (let y = 40; y < 90; y++) for (let x = 100; x < 140; x++) center.push(pixel(last, x, y));
  assert.ok(center.some(([r, g, b]) => r! > 150 && g! < 140 && b! < 120), "Charmeleon colorido no meio");
});
