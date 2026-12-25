import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { BattleAssets } from "./assets.js";
import { encodeText, withoutEmoji } from "./font.js";
import { rightAlign } from "./healthbox.js";
import { barFilledPixels, hpBarColor, ppState } from "./layout.js";
import { composeBattleScene, plainBattleText, renderBattleScene, wrapBattleText, type BattleScene } from "./scene.js";

test("caixa de texto da batalha: emojis do Discord, menções e negrito não aparecem na fonte do GBA", () => {
  assert.equal(plainBattleText("<:p_1:1420588382571991100> marijuana subiu para o nível 6!"), "marijuana subiu para o nível 6!");
  assert.equal(plainBattleText("**<@123>** usou <a:x_2:99> **Potion**"), "usou Potion");
});

const assetsPromise = BattleAssets.load();

const charmander = { species: 4, name: "Charmander", level: 5, gender: "male" as const, shiny: false, hp: 20, maxHp: 20, status: null, exp: { current: 175, levelStart: 135, nextLevel: 236 } };
const pidgey = { species: 16, name: "Pidgey", level: 3, gender: "female" as const, shiny: false, hp: 15, maxHp: 15, status: null };

function pixel(image: { width: number; data: Uint8Array }, x: number, y: number): number[] {
  const o = (y * image.width + x) * 4;
  return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!];
}

test("barFilledPixels segue CalcBarFilledPixels (48 px, mínimo de 1 px com HP > 0)", () => {
  assert.deepEqual(barFilledPixels(20, 20, 6), { perTile: [8, 8, 8, 8, 8, 8], total: 48 });
  assert.deepEqual(barFilledPixels(1, 200, 6), { perTile: [1, 0, 0, 0, 0, 0], total: 1 });
  assert.deepEqual(barFilledPixels(10, 20, 6), { perTile: [8, 8, 8, 0, 0, 0], total: 24 });
  assert.deepEqual(barFilledPixels(0, 20, 6).total, 0);
});

test("cor da barra: verde > 24 px, amarela > 9 px, vermelha no resto", () => {
  assert.equal(hpBarColor(25), "green");
  assert.equal(hpBarColor(24), "yellow");
  assert.equal(hpBarColor(10), "yellow");
  assert.equal(hpBarColor(9), "red");
});

test("ppState segue GetCurrentPpToMaxPpState", () => {
  assert.equal(ppState(35, 35), 3);
  assert.equal(ppState(6, 25), 1);
  assert.equal(ppState(12, 25), 0);
  assert.equal(ppState(13, 25), 3);
  assert.equal(ppState(0, 25), 2);
  assert.equal(ppState(1, 5), 1);
});

test("números alinhados à direita: FRLG usa espaço e Emerald CHAR_SPACER", () => {
  assert.equal(rightAlign(7, 3, "firered-leafgreen"), "  7");
  assert.equal(rightAlign(7, 3, "emerald"), "{SPACER}{SPACER}7");
});

test("acentos do português: os do charset vão direto, ã/õ usam a letra com o til do ñ", async () => {
  const { charmap } = await (await assetsPromise).fontSet("firered-leafgreen");
  const ids = (text: string) => encodeText(text, charmap).map((token) => (token.type === "glyph" ? token.id : -1));
  assert.deepEqual(ids("é"), [charmap["é"]]);
  assert.deepEqual(ids("ç"), [charmap["ç"]]);
  assert.deepEqual(ids("ã"), [charmap["a"]]);
  assert.deepEqual(ids("Õ"), [charmap["O"]]);
  assert.deepEqual(ids("{LV_2}5"), [0x105, charmap["5"]]);
  assert.deepEqual(ids("₽"), [0xb7]);
  const [tilde] = encodeText("ã", charmap);
  assert.deepEqual(tilde, { type: "glyph", id: charmap["a"], mark: { glyph: charmap["ñ"], plain: charmap["n"] } });
});

test("emoji do Discord não vira espaço no texto da tela: some com o espaço que o separava, e ♂ e ♀ ficam", async () => {
  for (const group of ["firered-leafgreen", "emerald"] as const) {
    const { charmap } = await (await assetsPromise).fontSet(group);
    const clean = (text: string) => withoutEmoji(text, charmap);
    assert.equal(clean("📋 Missão do dia cumprida: Derrote 6 Pokémon selvagens. Ganhou ₽500."), "Missão do dia cumprida: Derrote 6 Pokémon selvagens. Ganhou ₽500.");
    assert.equal(clean("<:e_1f4cb:123456> Missão"), "Missão");
    assert.equal(clean("⚠️ Oi\n🎉 Parabéns ✨!\nFim 🎁"), "Oi\nParabéns!\nFim");
    assert.equal(clean("Ganhou 🎁 Potion"), "Ganhou Potion");
    assert.equal(clean("🧑‍🔬👍🏽 Bill"), "Bill");
    assert.equal(clean("NIDORAN♂️ e NIDORAN♀"), "NIDORAN♂ e NIDORAN♀");
    assert.equal(clean("  7 <- 5"), "  7 <- 5");
    assert.equal(encodeText("📋 Oi", charmap).length, 2);
  }
});

test("wrapBattleText quebra em até duas linhas", () => {
  const fits = (line: string) => line.length <= 10;
  assert.equal(wrapBattleText("um dois tres quatro", fits), "um dois\ntres…");
  assert.equal(wrapBattleText("curto", fits), "curto");
});

test("cena FRLG: 240x160, caixa de mensagem, healthbox e barra de HP nas posições do jogo", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const scene: BattleScene = { versionGroup: "firered-leafgreen", player: charmander, foe: pidgey, textbox: { mode: "message", text: "" } };
  const image = await composeBattleScene(scene, { assets });
  assert.equal(image.width, 240);
  assert.equal(image.height, 160);
  // B_WIN_MSG preenchida com a cor 15 do banco 0 da caixa de texto
  assert.deepEqual(pixel(image, 20, 140), [...set.palettes.textbox[0]![15]!]);
  // barra cheia: tile de 8 px da tira verde em (126 + 48, 72 + 16)
  const green = await assets.image(set.hpBar.green.file);
  const row = 3;
  assert.deepEqual(pixel(image, 126 + 48 + 2, 72 + 16 + row), pixel(green, 8 * 8 + 2, row));
  const red = await composeBattleScene({ ...scene, player: { ...charmander, hp: 1 } }, { assets });
  const redStrip = await assets.image(set.hpBar.red.file);
  assert.deepEqual(pixel(red, 126 + 48, 72 + 16 + row), pixel(redStrip, 1 * 8, row));
});

test("Pidgey no Emerald fica 16 px mais alto (gEnemyMonElevation) e no FRLG não", async () => {
  const assets = await assetsPromise;
  assert.equal(assets.set("emerald").picCoords.elevation["16"], 16);
  assert.equal(assets.set("firered-leafgreen").picCoords.elevation["16"], undefined);
  assert.equal(assets.set("firered-leafgreen").picCoords.front["16"], 13);
});

test("renderBattleScene amplia com vizinho mais próximo (3x = 720x480)", async () => {
  const assets = await assetsPromise;
  const png = await renderBattleScene({ versionGroup: "emerald", player: charmander, foe: pidgey, textbox: { mode: "action", cursor: 1 } }, { assets, scale: 3 });
  const meta = await sharp(png).metadata();
  assert.equal(meta.width, 720);
  assert.equal(meta.height, 480);
  const { data } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => Array.from(data.subarray((y * 720 + x) * meta.channels!, (y * 720 + x) * meta.channels! + 3));
  assert.deepEqual(at(300, 420), at(302, 422));
});

test("Fantasma da Pokémon Tower: o pic do Fantasma na coordenada do batalhador, sem o deslocamento do Gastly", async () => {
  const assets = await assetsPromise;
  const ghostFile = assets.set("firered-leafgreen").ghost;
  assert.ok(ghostFile, "o FRLG tem o gGhostFrontPic");
  const gastly = { species: 92, name: "Fantasma", level: 18, gender: "genderless" as const, shiny: false, hp: 40, maxHp: 40, status: null };
  const scene: BattleScene = { versionGroup: "firered-leafgreen", environment: "building", foe: { ...gastly, ghost: true }, healthboxes: { foe: false } };
  const withGhost = await composeBattleScene(scene, { assets });
  const plain = await composeBattleScene({ ...scene, foe: gastly }, { assets });
  assert.notDeepEqual(Buffer.from(withGhost.data), Buffer.from(plain.data));
  // a pic (64x64) centrada em (176, 40): o primeiro pixel opaco do Fantasma aparece igual na cena
  const pic = await assets.image(ghostFile);
  const at = pic.data.findIndex((_, i) => i % 4 === 3 && pic.data[i]! > 0);
  const x = ((at - 3) / 4) % 64;
  const y = Math.floor((at - 3) / 4 / 64);
  assert.deepEqual(pixel(withGhost, 176 - 32 + x, 40 - 32 + y), [pic.data[at - 3]!, pic.data[at - 2]!, pic.data[at - 1]!]);
});
