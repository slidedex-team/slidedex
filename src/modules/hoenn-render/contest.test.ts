import assert from "node:assert/strict";
import { test } from "node:test";
import { seededRng } from "../../domain/pokemon/rng.js";
import { createImage, setPixel, type RgbaImage } from "../battle-render/image.js";
import { PLAYER, playRound, pickOpponents, startContest, type Contest } from "../campaign/emerald/contestRules.js";
import { composeContestChoice } from "./contest.js";
import { composeContestResults, contestResultData, contestResultsChunks, type ContestResultsScene } from "./contestResults.js";
import { composePainting, paintMon } from "./painting.js";

const pixel = (image: RgbaImage, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
const same = (a: RgbaImage, b: RgbaImage) => Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

function contest(): Contest {
  const rng = seededRng(7);
  const mon = { species: 282, name: "ZIGGY", trainer: "MAY", gfx: "", moves: ["calm-mind", "psychic", "dream-eater", "hypnosis"], condition: [120, 200, 100, 90, 80], sheen: 150 };
  return startContest(1, 1, [...pickOpponents(1, 1, false, rng), mon], rng);
}

const results = (standings: number[], round1: number[], appeals: number[]): Contest => {
  const start = contest();
  return { ...start, round1, standings, status: start.status.map((status, who) => ({ ...status, total: appeals[who]! })) };
};
const texts = { announcing: "Um", preliminary: "Dois", round2: "Três", winner: "ZIGGY venceu!" };

test("resultado: as estrelas, os corações e as barras de CalculateContestantsResultData", () => {
  const data = contestResultData(results([1, 2, 3, 0], [127, 0, 64, 400], [100, 100, -50, 100]));
  // 1 estrela a cada 63 pontos e 1 coração a cada 80, sempre arredondando para cima
  assert.deepEqual(data.map(({ stars, hearts, lost }) => [stars, hearts, lost]), [[3, 3, false], [0, 3, false], [2, 2, true], [7, 3, false]]);
  assert.equal(data[PLAYER]!.preliminary + data[PLAYER]!.round2, 88);
  // empate no total: só a barra de quem venceu enche
  const tie = contestResultData(results([1, 2, 3, 0], [400, 10, 10, 400], [100, 0, 0, 100]));
  assert.equal(tie[0]!.preliminary + tie[0]!.round2, 87);
  assert.equal(tie[PLAYER]!.preliminary + tie[PLAYER]!.round2, 88);
});

test("resultado: os pedaços do GIF continuam um no outro e acabam com quem venceu aceso", async () => {
  const scene: ContestResultsScene = { contest: results([1, 2, 3, 0], [127, 30, 64, 200], [40, 40, -50, 60]), texts, seed: 3 };
  const marks = await contestResultsChunks(scene);
  const cut = marks[2]!;
  const [whole, second] = [await composeContestResults(scene, 0, marks[3]!), await composeContestResults(scene, cut, marks[3]!)];
  assert.ok(second.frames.every((frame, i) => same(frame, whole.frames[whole.frames.length - second.frames.length + i]!)));
  const ending = await composeContestResults(scene, marks.at(-2)!, marks.at(-1)!);
  const last = ending.frames.at(-1)!;
  assert.equal(ending.durations.at(-1), 180);
  // RGB(13, 28, 27) na caixa do vencedor e branco na dos outros
  assert.deepEqual(pixel(last, 148, 32 + PLAYER * 24 + 18), [107, 231, 222, 255]);
  assert.deepEqual(pixel(last, 148, 32 + 18), [255, 255, 255, 255]);
});

test("escolha do golpe: o cursor, a combinação e o aviso de quem não pode se apresentar mudam a tela", async () => {
  const start = contest();
  const info = { category: 1, appeal: 40, jam: 0, text: "Um golpe." };
  const moves = ["A", "B", "C", "D"].map((name) => ({ name }));
  const first = await composeContestChoice({ contest: start, moves, cursor: 0, info });
  assert.ok(!same(first, await composeContestChoice({ contest: start, moves, cursor: 1, info })));
  assert.ok(!same(first, await composeContestChoice({ contest: start, moves: [{ name: "A", hint: "combo" }, ...moves.slice(1)], cursor: 0, info })));
  assert.ok(!same(first, await composeContestChoice({ contest: start, moves, cursor: 0, info, message: "Não pode." })));
  playRound(start, 0, seededRng(1));
  assert.ok(!same(first, await composeContestChoice({ contest: start, moves, cursor: 0, info })));
});

test("quadros: cada categoria pinta de um jeito, e o contorno do Estilo sai da personalidade", () => {
  const pic = createImage(64, 64);
  for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) setPixel(pic, x, y, [200, 120, 80]);
  const painted = [0, 1, 2, 3, 4].map((category) => paintMon(pic, category, 0));
  painted.forEach((image, i) => {
    assert.deepEqual(pixel(image, 5, 5), [0, 0, 0, 0]);
    for (const other of painted.slice(i + 1)) assert.ok(!same(image, other));
  });
  assert.deepEqual(pixel(painted[0]!, 20, 30), [49, 198, 198, 255]);
  assert.deepEqual(pixel(paintMon(pic, 0, 3), 20, 30), [198, 49, 49, 255]);
  const [r, g, b] = pixel(painted[4]!, 30, 30);
  assert.ok(r === g && g === b);
});

test("quadros: o salão, o museu e o artista têm cada um a sua moldura", async () => {
  const winner = { species: 350, category: 1 };
  const [hall, museum, artist] = await Promise.all((["hall", "museum", "artist"] as const).map((place) => composePainting({ place, winner })));
  assert.ok(!same(hall!, museum!) && !same(museum!, artist!));
  assert.ok(!same(museum!, await composePainting({ place: "museum", winner, caption: "A última Vênus\\nMilotic" })));
});
