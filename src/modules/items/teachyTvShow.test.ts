import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { Container } from "../../core/container.js";
import { messageBoxes } from "../battle-render/dialogue.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { GameData } from "../gamedata/GameData.js";
import { TEACHY_TV_PROGRAMS } from "./teachyTv.js";
import { programBeats, programFrame } from "./teachyTvShow.js";

const container = { gameData: await GameData.load() } as unknown as Container;

test("Teachy TV: caixas de 2 linhas; a última linha sozinha sobe junto com a anterior, como quando a janela rola", async () => {
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  assert.deepEqual(messageBoxes(fonts, ["Ei, todos os Treinadores aí fora!\nOLÁ, TREINADORES!"]), ["Ei, todos os Treinadores aí fora!\nOLÁ, TREINADORES!"]);
  const boxes = messageBoxes(fonts, ["Vamos lá, quero ouvir vocês!\nOLÁ, TREINADORES!\nSou eu, o Poké Dude!"]);
  assert.deepEqual(boxes, ["Vamos lá, quero ouvir vocês!\nOLÁ, TREINADORES!", "OLÁ, TREINADORES!\nSou eu, o Poké Dude!"]);
});

test("Teachy TV: o programa abre com o chiado e o logo, mostra a batalha de exemplo e termina no THE END", async () => {
  for (const program of TEACHY_TV_PROGRAMS) {
    const beats = await programBeats(container, program);
    assert.equal(beats[0]!.kind, "tv-animation", program.id);
    assert.equal(beats.at(-1)!.kind, "tv-animation", program.id);
    const battles = beats.filter((beat) => beat.kind === "battle");
    assert.equal(battles.length > 0, !!program.demo, program.id);
    const voices = battles.filter((beat) => beat.kind === "battle" && beat.still.voiceover).length;
    if (program.demo) assert.ok(voices >= program.demo.narration.length, program.id);
  }
});

test("Teachy TV: a narração aparece por cima da batalha escurecida e a TV vira GIF na abertura", async () => {
  const program = TEACHY_TV_PROGRAMS.find((entry) => entry.id === "battle")!;
  const beats = await programBeats(container, program);
  const voice = beats.findIndex((beat) => beat.kind === "battle" && !!beat.still.voiceover && !beat.steps.length);
  const frame = (await programFrame(container, program, voice))!;
  const { width, height } = await sharp(frame.png).metadata();
  assert.deepEqual([width, height], [720, 480]);
  const opening = (await programFrame(container, program, 0))!;
  assert.ok(opening.gif && opening.swapAfterMs! > 0);
  assert.equal(await programFrame(container, program, beats.length), null);
});
