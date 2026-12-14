import assert from "node:assert/strict";
import { test } from "node:test";
import { BattleAssets, type BattleRenderVersionGroup } from "./assets.js";
import { composeDoubleBattleScene } from "./double.js";
import type { RgbaImage } from "./image.js";
import { PARTY_SUMMARY, partySummaryBallCorner, partySummaryBarRect, trainerFrontCenterY } from "./layout.js";
import { composeBattleScene, type BattleScene } from "./scene.js";
import { PARTY_BALL_TILE, partyBallStatus, partySummaryTiles, placeFoeTrainers, trainerFrontCorner } from "./trainer.js";

const assetsPromise = BattleAssets.load();

const charmander = { species: 4, name: "Charmander", level: 12, gender: "male" as const, shiny: false, hp: 31, maxHp: 35, status: null };
const blaziken = { species: 257, name: "Blaziken", level: 45, gender: "male" as const, shiny: false, hp: 140, maxHp: 140, status: null };

function pixel(image: RgbaImage, x: number, y: number): number[] {
  const o = (y * image.width + x) * 4;
  return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!, image.data[o + 3]!];
}

function opaquePixels(image: RgbaImage): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) if (pixel(image, x, y)[3] === 255) out.push([x, y]);
  return out;
}

// Pixels da tela que diferem entre duas cenas.
function changedPixels(a: RgbaImage, b: RgbaImage): [number, number][] {
  const out: [number, number][] = [];
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) if (pixel(a, x, y).join() !== pixel(b, x, y).join()) out.push([x, y]);
  return out;
}

// Todos os pixels opacos do tile 8x8 `tile` da tira aparecem na tela com canto em `at`.
function assertTileAt(screen: RgbaImage, strip: RgbaImage, tile: number, at: { x: number; y: number }, message?: string): void {
  let opaque = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const source = pixel(strip, tile * 8 + x, y);
      if (source[3] !== 255) continue;
      opaque++;
      assert.deepEqual(pixel(screen, at.x + x, at.y + y), source, message);
    }
  }
  assert.ok(opaque > 0);
}

function inRect([x, y]: [number, number], rect: { x: number; y: number; width: number; height: number }): boolean {
  return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

test("pic do treinador: centro (176, (8 - size) * 4 + 40), canto (144, 8); derrotado em x 208", async () => {
  const assets = await assetsPromise;
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const set = assets.set(versionGroup);
    assert.equal(set.trainerFrontCoords["leader-" + (versionGroup === "emerald" ? "roxanne" : "brock")]?.size, 8);
    // gTrainerFrontPicCoords: SR_AND_JR tem y_offset 2 nos dois jogos (o y_offset não entra na posição da batalha)
    assert.deepEqual(set.trainerFrontCoords["sr-and-jr"], { size: 8, yOffset: 2 });
  }
  assert.equal(trainerFrontCenterY(8), 40);
  assert.equal(trainerFrontCenterY(7), 44);
  const ctx = { set: assets.set("firered-leafgreen") };
  assert.deepEqual(trainerFrontCorner(ctx, "leader-brock", 176, { width: 64, height: 64 }), { x: 144, y: 8 });
  assert.deepEqual(trainerFrontCorner(ctx, "leader-brock", 208, { width: 64, height: 64 }), { x: 176, y: 8 });
});

test("placeFoeTrainers: um no centro, dois em 200/152 (TWO_OPPONENTS) e derrotado sozinho em 208", () => {
  const brock = { pic: "leader-brock" };
  assert.deepEqual(placeFoeTrainers([brock]).map(({ x, subpriority }) => [x, subpriority]), [[176, 40]]);
  assert.deepEqual(placeFoeTrainers([{ pic: "a" }, { pic: "b" }]).map(({ trainer, x, subpriority }) => [trainer.pic, x, subpriority]), [["a", 200, 40], ["b", 152, 50]]);
  assert.deepEqual(placeFoeTrainers([{ ...brock, defeated: true }]).map(({ x, subpriority }) => [x, subpriority]), [[208, 0x1e]]);
  assert.deepEqual(placeFoeTrainers([]), []);
  assert.throws(() => placeFoeTrainers([{ pic: "a", defeated: true }, { pic: "b" }]));
  assert.throws(() => placeFoeTrainers([{ pic: "a" }, { pic: "b" }, { pic: "c" }]));
});

test("barra da equipe nas coordenadas de CreatePartyStatusSummarySprites", () => {
  assert.deepEqual(partySummaryBarRect("player", 96), { x: 136, y: 96, flip: false });
  assert.deepEqual(partySummaryBarRect("foe", 40), { x: -24, y: 40, flip: true });
  // centro da bola i do jogador: (136 + 10i + 24, 96 - 4); do oponente: (104 - (10(5 - i) + 24), 40 - 4)
  assert.deepEqual(partySummaryBallCorner("player", 0, 96), { x: 156, y: 88 });
  assert.deepEqual(partySummaryBallCorner("player", 5, 96), { x: 206, y: 88 });
  assert.deepEqual(partySummaryBallCorner("foe", 0, 40), { x: 26, y: 32 });
  assert.deepEqual(partySummaryBallCorner("foe", 5, 40), { x: 76, y: 32 });
  assert.deepEqual(partySummaryBallCorner("foe", 5, PARTY_SUMMARY.foeSwitchingLeftY), { x: 76, y: 8 });
});

test("estado das bolas: cheia, vazia (+1), status (+2), desmaiada (+3)", () => {
  assert.deepEqual(PARTY_BALL_TILE, { healthy: 0, empty: 1, status: 2, fainted: 3 });
  assert.equal(partyBallStatus(null), "empty");
  assert.equal(partyBallStatus({ hp: 10, status: null, egg: true }), "empty");
  assert.equal(partyBallStatus({ hp: 0, status: "burn" }), "fainted");
  assert.equal(partyBallStatus({ hp: 5, status: "sleep" }), "status");
  assert.equal(partyBallStatus({ hp: 5, status: null }), "healthy");
});

test("ordem das bolas segue cada jogo (compactação do Emerald, nValidMons do FRLG, multi sem compactar)", () => {
  const party = ["healthy", "empty", "status", "fainted"] as const;
  // Emerald: membros a partir da esquerda e os vazios na outra ponta
  assert.deepEqual(partySummaryTiles(party, "player", "emerald"), [0, 2, 3, 1, 1, 1]);
  // FRLG: os 3 primeiros usam partyInfo[0..2] (o ovo/vazio do meio sai como bola cheia), o resto vazio
  assert.deepEqual(partySummaryTiles(party, "player", "firered-leafgreen"), [0, 0, 2, 1, 1, 1]);
  // oponente: primeiro membro no sprite 5 (o mais perto do centro), vazios à esquerda
  for (const versionGroup of ["emerald", "firered-leafgreen"] as BattleRenderVersionGroup[]) {
    assert.deepEqual(partySummaryTiles(["healthy", "fainted"], "foe", versionGroup), [1, 1, 1, 1, 3, 0]);
  }
  // dois treinadores: seis espaços fixos, sprite 5 - i = membro i
  assert.deepEqual(partySummaryTiles(["healthy", "healthy", "empty", "status", "empty", "empty"], "foe", "emerald", true), [1, 1, 2, 1, 0, 0]);
  assert.deepEqual(partySummaryTiles(["healthy", "empty", "fainted"], "player", "emerald", true), [0, 1, 3, 1, 1, 1]);
});

for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
  test(`${versionGroup}: pic do treinador e bolas desenhados onde o jogo põe, sem mexer no resto da cena`, async () => {
    const assets = await assetsPromise;
    const set = assets.set(versionGroup);
    const pic = versionGroup === "emerald" ? "leader-roxanne" : "leader-brock";
    const base: BattleScene = { versionGroup, environment: "leader", playerTrainer: versionGroup === "emerald" ? "brendan" : "red", textbox: { mode: "message", text: "" } };
    const plain = await composeBattleScene(base, { assets });

    const withTrainer = await composeBattleScene({ ...base, foeTrainer: { pic } }, { assets });
    const picImage = await assets.image(set.trainerFronts[pic]!);
    const picRect = { x: 144, y: 8, width: 64, height: 64 };
    for (const [x, y] of opaquePixels(picImage).filter((_, i) => i % 97 === 0)) assert.deepEqual(pixel(withTrainer, 144 + x, 8 + y), pixel(picImage, x, y));
    assert.ok(changedPixels(plain, withTrainer).every((p) => inRect(p, picRect)));

    const defeated = await composeBattleScene({ ...base, foeTrainer: { pic, defeated: true } }, { assets });
    const [ox, oy] = opaquePixels(picImage)[0]!;
    assert.deepEqual(pixel(defeated, 176 + ox, 8 + oy), pixel(picImage, ox, oy));

    const party = await composeBattleScene({ ...base, partyStatus: { player: ["healthy", "status", "fainted"], foe: ["healthy"] } }, { assets });
    const strip = await assets.image(set.partySummary.balls.file);
    // bola i do jogador usa o tile i (cheia, status, desmaiada); a 3a (sprite 3) já é vazia
    for (const [slot, tile] of [[0, 0], [1, 2], [2, 3], [3, 1]] as const) {
      const at = partySummaryBallCorner("player", slot, 96);
      assertTileAt(party, strip, tile, at, `bola ${slot}`);
    }
    // oponente: o único membro no sprite 5 (x 76), os outros vazios
    const foe5 = partySummaryBallCorner("foe", 5, 40);
    assertTileAt(party, strip, 0, foe5);
    const foe0 = partySummaryBallCorner("foe", 0, 40);
    assertTileAt(party, strip, 1, foe0);
    // barra do oponente espelhada: a coluna c da tira vai para x = -24 + 127 - c
    const bar = await assets.image(set.partySummary.bar);
    const [bx, by] = opaquePixels(bar).find(([x]) => -24 + 127 - x >= 0 && -24 + 127 - x < 240 && x < 64)!;
    assert.deepEqual(pixel(party, -24 + 127 - bx, 40 + by), pixel(bar, bx, by));
    const [px, py] = opaquePixels(bar).find(([x]) => 136 + x < 240)!;
    assert.deepEqual(pixel(party, 136 + px, 96 + py), pixel(bar, px, py));
    const trays = [{ x: 136, y: 88, width: 104, height: 16 }, { x: 0, y: 32, width: 104, height: 16 }];
    assert.ok(changedPixels(plain, party).every((p) => trays.some((rect) => inRect(p, rect))));
  });
}

test("cena sem os campos novos é igual à cena com eles nulos/vazios", async () => {
  const assets = await assetsPromise;
  const scene: BattleScene = { versionGroup: "firered-leafgreen", player: charmander, foe: { ...charmander, name: "Geodude", species: 74 }, textbox: { mode: "action" } };
  const a = await composeBattleScene(scene, { assets });
  const b = await composeBattleScene({ ...scene, foeTrainer: null, partyStatus: { player: null, foe: null } }, { assets });
  assert.equal(changedPixels(a, b).length, 0);
  const d1 = await composeDoubleBattleScene({ versionGroup: "emerald", mons: { player: blaziken } }, { assets });
  const d2 = await composeDoubleBattleScene({ versionGroup: "emerald", mons: { player: blaziken }, foeTrainers: [], playerTrainer: null, partyStatus: null }, { assets });
  assert.equal(changedPixels(d1, d2).length, 0);
});

test("dupla: dois treinadores lado a lado (A na frente), treinador do jogador esconde os Pokémon dele, barra em y 16", async () => {
  const assets = await assetsPromise;
  const set = assets.set("emerald");
  const empty = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {} }, { assets });
  const a = await assets.image(set.trainerFronts["magma-grunt-m"]!);
  const b = await assets.image(set.trainerFronts["magma-grunt-f"]!);
  const both = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {}, foeTrainers: [{ pic: "magma-grunt-m" }, { pic: "magma-grunt-f" }] }, { assets });
  // A (flanco esquerdo do oponente) em x 200 - 32 = 168, por cima de B em 152 - 32 = 120
  for (const [x, y] of opaquePixels(a).filter((_, i) => i % 53 === 0)) assert.deepEqual(pixel(both, 168 + x, 8 + y), pixel(a, x, y));
  const onlyB = opaquePixels(b).find(([x, y]) => 120 + x < 168 && pixel(both, 120 + x, 8 + y).join() !== pixel(empty, 120 + x, 8 + y).join())!;
  assert.deepEqual(pixel(both, 120 + onlyB[0], 8 + onlyB[1]), pixel(b, onlyB[0], onlyB[1]));

  const single = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {}, foeTrainers: [{ pic: "leader-tate-and-liza" }] }, { assets });
  const tl = await assets.image(set.trainerFronts["leader-tate-and-liza"]!);
  const [tx, ty] = opaquePixels(tl)[0]!;
  assert.deepEqual(pixel(single, 144 + tx, 8 + ty), pixel(tl, tx, ty));

  const trainerOnly = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {}, playerTrainer: "may" }, { assets });
  const hidden = await composeDoubleBattleScene({ versionGroup: "emerald", mons: { player: blaziken, player2: blaziken }, playerTrainer: "may" }, { assets });
  assert.equal(changedPixels(trainerOnly, hidden).length, 0);

  const strip = await assets.image(set.partySummary.balls.file);
  const switching = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {}, partyStatus: { foe: ["fainted", "healthy"], foeSwitchIn: "foe" } }, { assets });
  const ball = partySummaryBallCorner("foe", 5, 16);
  assert.deepEqual(ball, { x: 76, y: 8 });
  assertTileAt(switching, strip, 3, ball);
  // dois treinadores: sem compactar, sprite 5 - i = membro i
  const multi = await composeDoubleBattleScene({ versionGroup: "emerald", mons: {}, foeTrainers: [{ pic: "magma-grunt-m" }, { pic: "magma-grunt-f" }], partyStatus: { foe: ["healthy", "empty", "empty", "status"] } }, { assets });
  const slot2 = partySummaryBallCorner("foe", 2, 40);
  assertTileAt(multi, strip, 2, slot2);
  assertTileAt(multi, strip, 0, partySummaryBallCorner("foe", 5, 40));
  assertTileAt(multi, strip, 1, partySummaryBallCorner("foe", 4, 40));
});
