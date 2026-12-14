import assert from "node:assert/strict";
import { test } from "node:test";
import type { PositionView, TrainerBattleView } from "../../domain/battle/trainer.js";
import type { BattlerId } from "../../domain/battle/types.js";
import { BattleAssets } from "./assets.js";
import { composeDoubleBattleScene, type DoubleBattleScene } from "./double.js";
import type { RgbaImage } from "./image.js";
import { DOUBLE_BATTLER_COORDS, DOUBLE_SPRITE_SUBPRIORITY } from "./layout.js";
import type { SceneMon } from "./scene.js";
import { doubleSceneFromTrainerView } from "./view.js";

const assetsPromise = BattleAssets.load();

const mon = (species: number, name: string, extra: Partial<SceneMon> = {}): SceneMon => ({
  species,
  name,
  level: 40,
  gender: "male" as const,
  shiny: false,
  hp: 100,
  maxHp: 100,
  status: null,
  ...extra,
});

const venusaur = mon(3, "Venusaur");
const pikachu = mon(25, "Pikachu", { gender: "female", hp: 40, maxHp: 81, status: "paralysis" });
const onix = mon(95, "Onix");
const pidgeot = mon(18, "Pidgeot", { hp: 18, maxHp: 120, status: "poison" });

function pixel(image: RgbaImage, x: number, y: number): number[] {
  const o = (y * image.width + x) * 4;
  return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!, image.data[o + 3]!];
}

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(a, px, py).join() !== pixel(b, px, py).join()) return false;
  return true;
}

test("healthboxes de dupla nas coordenadas de InitBattlerHealthboxCoords (centro - (32, 16))", async () => {
  const assets = await assetsPromise;
  const corners = (vg: "firered-leafgreen" | "emerald") => Object.fromEntries(Object.entries(assets.set(vg).doubles.healthbox).map(([k, v]) => [k, [v.x, v.y]]));
  assert.deepEqual(corners("emerald"), { player: [127, 60], player2: [139, 85], opponent: [12, 3], opponent2: [0, 28] });
  assert.deepEqual(corners("firered-leafgreen"), { player: [127, 59], player2: [139, 84], opponent: [12, 3], opponent2: [0, 28] });
});

test("sBattlerCoords[1] e GetBattlerSpriteSubpriority da dupla", () => {
  assert.deepEqual(DOUBLE_BATTLER_COORDS, { player: { x: 32, y: 80 }, foe: { x: 200, y: 40 }, player2: { x: 90, y: 88 }, foe2: { x: 152, y: 32 } });
  const order = (Object.keys(DOUBLE_SPRITE_SUBPRIORITY) as (keyof typeof DOUBLE_SPRITE_SUBPRIORITY)[]).sort((a, b) => DOUBLE_SPRITE_SUBPRIORITY[b] - DOUBLE_SPRITE_SUBPRIORITY[a]);
  assert.deepEqual(order, ["foe2", "foe", "player", "player2"]);
});

for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
  test(`dupla ${versionGroup}: healthbox, status da posição 2/3 e barra de HP onde o jogo desenha`, async () => {
    const assets = await assetsPromise;
    const set = assets.set(versionGroup);
    const scene: DoubleBattleScene = { versionGroup, mons: { player: venusaur, player2: pikachu, foe: onix, foe2: pidgeot }, textbox: { mode: "message", text: "" } };
    const image = await composeDoubleBattleScene(scene, { assets });
    assert.equal(image.width, 240);
    assert.equal(image.height, 160);
    // UpdateStatusIconInHealthbox: tile 0x12 (16, 16) no jogador da dupla, com os tiles/cor do BATTLER2
    const p2 = set.doubles.healthbox.player2;
    const par = await assets.image(set.doubles.status.player2.par);
    for (const [x, y] of [[2, 2], [12, 4], [20, 3]] as const) assert.deepEqual(pixel(image, p2.x + 16 + x, p2.y + 16 + y), pixel(par, x, y));
    // oponente da direita (BATTLER3): tile 0x11 (8, 16)
    const o2 = set.doubles.healthbox.opponent2;
    const psn = await assets.image(set.doubles.status.opponent2.psn);
    assert.deepEqual(pixel(image, o2.x + 8 + 4, o2.y + 16 + 3), pixel(psn, 4, 3));
    // barra cheia do Venusaur (verde, 8 px por tile) começando em x + 48, y + 16 (SpriteCB_HealthBar: x + 16)
    const p1 = set.doubles.healthbox.player;
    const green = await assets.image(set.hpBar.green.file);
    assert.deepEqual(pixel(image, p1.x + 48 + 3, p1.y + 16 + 3), pixel(green, 8 * 8 + 3, 3));
    // com status o "HP" vira borda esquerda em x + 40 (HP_BAR_LEFT_BORDER no tile 1 da barra)
    const border = await assets.image(set.hpBar.leftBorder);
    const opaque = [...Array(64).keys()].map((i) => [i % 8, Math.floor(i / 8)] as const).find(([x, y]) => pixel(border, x, y)[3] === 255)!;
    assert.deepEqual(pixel(image, p2.x + 40 + opaque[0], p2.y + 16 + opaque[1]), pixel(border, opaque[0], opaque[1]));
  });
}

test("posição vazia não desenha Pokémon nem healthbox", async () => {
  const assets = await assetsPromise;
  const full = await composeDoubleBattleScene({ versionGroup: "emerald", mons: { player: venusaur, foe: onix } }, { assets });
  const withNull = await composeDoubleBattleScene({ versionGroup: "emerald", mons: { player: venusaur, player2: null, foe: onix, foe2: null } }, { assets });
  assert.ok(sameRegion(full, withNull, 0, 0, 240, 160));
  const background = await assets.image(assets.set("emerald").backgrounds.grass!);
  const box = assets.set("emerald").doubles.healthbox.player2;
  assert.ok(sameRegion(full, background, box.x + 8, box.y + 4, 80, 20));
});

test("player2 fica na frente do player (subprioridade 20 < 30)", async () => {
  const assets = await assetsPromise;
  const both = await composeDoubleBattleScene({ versionGroup: "firered-leafgreen", mons: { player: venusaur, player2: pikachu } }, { assets });
  const onlyRight = await composeDoubleBattleScene({ versionGroup: "firered-leafgreen", mons: { player2: pikachu } }, { assets });
  const empty = await composeDoubleBattleScene({ versionGroup: "firered-leafgreen", mons: {} }, { assets });
  let checked = 0;
  for (let y = 48; y < 112; y++) {
    for (let x = 58; x < 64; x++) {
      if (pixel(onlyRight, x, y).join() === pixel(empty, x, y).join()) continue;
      assert.deepEqual(pixel(both, x, y), pixel(onlyRight, x, y));
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test("batalhador ativo: healthbox no quadro inicial do DoBounceEffect (1 px abaixo)", async () => {
  const assets = await assetsPromise;
  const base: DoubleBattleScene = { versionGroup: "emerald", mons: { player: venusaur, player2: pikachu } };
  const empty = await composeDoubleBattleScene({ ...base, mons: {} }, { assets });
  const idle = await composeDoubleBattleScene(base, { assets });
  const active = await composeDoubleBattleScene({ ...base, active: "player" }, { assets });
  const box = assets.set("emerald").doubles.healthbox.player;
  const column = box.x + 40;
  const top = (image: RgbaImage) => [...Array(32).keys()].find((dy) => pixel(image, column, box.y + dy).join() !== pixel(empty, column, box.y + dy).join());
  assert.notEqual(top(idle), undefined);
  assert.equal(top(active), top(idle)! + 1);
  // o Pokémon começa em y2 = Sin(192, 1) + 1 = 0
  assert.ok(sameRegion(idle, active, 0, 48, 64, 64));
});

function position(side: BattlerId, species: number, name: string, moves: PositionView["moves"] = []): PositionView {
  return {
    side,
    partyIndex: 0,
    species,
    form: "default",
    name,
    level: 30,
    gender: "male",
    shiny: false,
    types: ["normal"],
    hp: 50,
    maxHp: 60,
    status: null,
    statStages: { attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0, accuracy: 0, evasion: 0 },
    confused: false,
    experience: 0,
    moves,
    trainer: side.startsWith("player") ? "red" : "rival",
  };
}

test("doubleSceneFromTrainerView: perspectiva do foe troca os lados e monta o menu de golpes", () => {
  const view = {
    positions: {
      player: position("player", 3, "Venusaur"),
      player2: null,
      foe: position("foe", 95, "Onix", [{ move: "tackle", pp: 30, maxPp: 35, disabled: false }]),
      foe2: position("foe2", 18, "Pidgeot"),
    },
  } as unknown as TrainerBattleView;
  const data = { move: (id: string) => (id === "tackle" ? { displayName: "Tackle", type: "normal" as const } : undefined) };
  const mine = doubleSceneFromTrainerView(view, { versionGroup: "emerald", data, active: "player" });
  assert.equal(mine.mons.player?.name, "Venusaur");
  assert.equal(mine.mons.player2, null);
  assert.equal(mine.active, "player");
  const theirs = doubleSceneFromTrainerView(view, { versionGroup: "firered-leafgreen", data, perspectiveSide: "foe", textbox: { mode: "moves", position: "foe", cursor: 0 } });
  assert.equal(theirs.versionGroup, "firered-leafgreen");
  assert.equal(theirs.mons.player?.name, "Onix");
  assert.equal(theirs.mons.player2?.name, "Pidgeot");
  assert.equal(theirs.mons.foe?.name, "Venusaur");
  assert.equal(theirs.mons.foe2, null);
  assert.equal(theirs.active, "player");
  assert.deepEqual(theirs.textbox, { mode: "moves", cursor: 0, moves: [{ name: "Tackle", type: "normal", pp: 30, maxPp: 35 }] });
  // ativo do outro lado não balança nada
  assert.equal(doubleSceneFromTrainerView(view, { versionGroup: "emerald", data, active: "foe" }).active, null);
});
