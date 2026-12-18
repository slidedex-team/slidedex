import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { BattleAssets } from "../battle-render/assets.js";
import type { RgbaImage } from "../battle-render/image.js";
import { barFilledPixels } from "../battle-render/layout.js";
import { PartyAssets } from "./assets.js";
import { PARTY_LAYOUT, iconOffset } from "./layout.js";
import { composePartyScreen, partySlotState, renderPartyScreen, type PartyScreen, type PartyScreenMon } from "./screen.js";

const assetsPromise = BattleAssets.load().then((battle) => PartyAssets.load(undefined, battle));

function pixel(image: RgbaImage, x: number, y: number): number[] {
  const o = (y * image.width + x) * 4;
  return [image.data[o]!, image.data[o + 1]!, image.data[o + 2]!];
}

function countColor(image: RgbaImage, color: readonly number[], x: number, y: number, width: number, height: number): number {
  let count = 0;
  for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(image, px, py).every((value, i) => value === color[i])) count++;
  return count;
}

function sameRegion(a: RgbaImage, b: RgbaImage, x: number, y: number, width: number, height: number): boolean {
  for (let py = y; py < y + height; py++) for (let px = x; px < x + width; px++) if (pixel(a, px, py).join() !== pixel(b, px, py).join()) return false;
  return true;
}

const mon = (extra: Partial<PartyScreenMon> = {}): PartyScreenMon => ({ species: 6, name: "Charizard", level: 36, gender: "male", hp: 100, maxHp: 100, status: null, ...extra });

test("partySlotState e iconOffset seguem GetPartyBoxPaletteFlags e AnimateSelectedPartyIcon", () => {
  assert.equal(partySlotState({ hp: 10 }, false), "default");
  assert.equal(partySlotState({ hp: 10 }, true), "selected");
  assert.equal(partySlotState({ hp: 0 }, false), "fainted");
  assert.equal(partySlotState({ hp: 0 }, true), "fainted-selected");
  assert.deepEqual(iconOffset(0, false), { x: 0, y: -4 });
  assert.deepEqual(iconOffset(3, false), { x: -4, y: 0 });
  assert.deepEqual(iconOffset(3, true), { x: 0, y: -3 });
});

test("Equipe FRLG: 240x160, slot do cursor com a paleta de seleção e barra de HP cheia em verde", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const layout = PARTY_LAYOUT["firered-leafgreen"];
  const image = await composePartyScreen({ versionGroup: "firered-leafgreen", party: [mon(), mon({ name: "Pidgey", species: 16 })], cursor: 1 }, { assets });
  assert.equal(image.width, 240);
  assert.equal(image.height, 160);
  const slot1 = layout.slots[1]!;
  const selected = set.slotPalettes.selected;
  // cor 4 (fundo da caixa) da paleta selecionada aparece no slot 1 e não no slot 0
  assert.ok(countColor(image, selected[4]!, slot1.x, slot1.y, slot1.width, slot1.height) > 100);
  const slot0 = layout.slots[0]!;
  assert.equal(countColor(image, selected[4]!, slot0.x, slot0.y, slot0.width, slot0.height), 0);
  // barra cheia: linha de cima na cor 10 e duas linhas na cor 9 em 48 px
  const bar = layout.infoRects.left.hpBar;
  const [main, light] = set.hpBar.green;
  assert.equal(countColor(image, light, slot0.x + bar.x, slot0.y + bar.y, 48, 1), 48);
  assert.equal(countColor(image, main, slot0.x + bar.x, slot0.y + bar.y + 1, 48, 2), 96);
});

test("Barra de HP vermelha proporcional, desmaiado com FNT e slots vazios transparentes", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const layout = PARTY_LAYOUT["firered-leafgreen"];
  const party = [mon(), mon({ hp: 7, maxHp: 100 }), mon({ hp: 0, maxHp: 40 })];
  const image = await composePartyScreen({ versionGroup: "firered-leafgreen", party, cursor: 0 }, { assets });
  const background = await assets.battle.image(set.background);
  const rects = layout.infoRects.right;
  const slot1 = layout.slots[1]!;
  const filled = barFilledPixels(7, 100, 6).total;
  assert.equal(countColor(image, set.hpBar.red[1], slot1.x + rects.hpBar.x, slot1.y + rects.hpBar.y, 48, 1), filled);
  // slot desmaiado usa a paleta FAINTED e mostra o ícone FNT (quadro 6) no lugar do nível
  const slot2 = layout.slots[2]!;
  assert.ok(countColor(image, set.slotPalettes.fainted[4]!, slot2.x, slot2.y, slot2.width, slot2.height) > 100);
  const statusSheet = await assets.battle.image(set.statusIcons.file);
  const fntColor = pixel(statusSheet, 16, 6 * 8 + 4);
  const status = layout.sprites[2]!.status;
  assert.ok(countColor(image, fntColor, status.x - 16, status.y - 4, 32, 8) > 0);
  // o interior do slot vazio deixa ver o fundo
  const empty = layout.slots[4]!;
  assert.ok(sameRegion(image, background, empty.x + 16, empty.y + 8, 100, 8));
});

test("Gênero com as cores dinâmicas; Nidoran sem apelido não mostra símbolo", async () => {
  const assets = await assetsPromise;
  const set = assets.set("emerald");
  const layout = PARTY_LAYOUT.emerald;
  const slot = layout.slots[1]!;
  const gender = layout.infoRects.right.gender;
  const base: PartyScreen = { versionGroup: "emerald", party: [mon(), mon({ gender: "female" })], cursor: 0 };
  const female = await composePartyScreen(base, { assets });
  assert.ok(countColor(female, set.gender.female[0], slot.x + gender.x, slot.y + gender.y, 8, 12) > 0);
  const nidoran = await composePartyScreen({ ...base, party: [mon(), mon({ species: 29, name: "Nidoran♀", gender: "female" })] }, { assets });
  assert.equal(countColor(nidoran, set.gender.female[0], slot.x + gender.x, slot.y + gender.y, 8, 12), 0);
});

test("CANCEL selecionado troca a paleta do botão; a mensagem some com message: null", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const base: PartyScreen = { versionGroup: "firered-leafgreen", party: [mon(), mon()], cursor: 0, cancel: true };
  const normal = await composePartyScreen(base, { assets });
  const cancel = await composePartyScreen({ ...base, cursor: "cancel" }, { assets });
  const { x, y, file } = set.cancelSelected;
  const button = await assets.battle.image(file);
  assert.ok(!sameRegion(normal, cancel, x, y, button.width, button.height));
  // sem cursor nos slots: o slot 0 volta à paleta normal
  const slot0 = PARTY_LAYOUT["firered-leafgreen"].slots[0]!;
  assert.equal(countColor(cancel, set.slotPalettes.selected[4]!, slot0.x, slot0.y, slot0.width, slot0.height), 0);
  const { window } = PARTY_LAYOUT["firered-leafgreen"].message;
  const palette = set.messageBox.palette;
  assert.ok(countColor(normal, palette[2]!, window.x, window.y, window.width, window.height) > 0);
  const silent = await composePartyScreen({ ...base, message: null }, { assets });
  assert.equal(countColor(silent, palette[1]!, window.x, window.y, window.width, window.height), 0);
});

test("Troca obrigatória (cancel: false): sem o botão CANCELAR, só o fundo listrado no lugar", async () => {
  const assets = await assetsPromise;
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const set = assets.set(versionGroup);
    const base: PartyScreen = { versionGroup, party: [mon(), mon()], cursor: 0, message: null };
    const normal = await composePartyScreen({ ...base, cancel: true }, { assets });
    const forced = await composePartyScreen({ ...base, cancel: false, cursor: "cancel" }, { assets });
    const { x, y } = set.cancelSelected;
    const width = forced.width - x;
    assert.ok(!sameRegion(normal, forced, x, y, width, 16));
    const background = await assets.battle.image(set.background);
    for (let row = y; row < y + 16; row++) {
      for (let column = x; column < forced.width; column++) assert.deepEqual(pixel(forced, column, row), pixel(background, column, row - 16), `${versionGroup} ${column},${row}`);
    }
    // cursor "cancel" sem o botão fica no primeiro slot
    const slot0 = PARTY_LAYOUT[versionGroup].slots[0]!;
    assert.ok(countColor(forced, set.slotPalettes.selected[4]!, slot0.x, slot0.y, slot0.width, slot0.height) > 0);
  }
});

test("Padrão sem o botão CANCELAR (1 e 6 Pokémon): fundo listrado como na troca obrigatória e nunca \"ou CANCELAR\"", async () => {
  const assets = await assetsPromise;
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    for (const party of [[mon()], Array.from({ length: 6 }, () => mon())]) {
      const base: PartyScreen = { versionGroup, party, cursor: party.length - 1 };
      const plain = await composePartyScreen(base, { assets });
      const forced = await composePartyScreen({ ...base, cancel: false }, { assets });
      const withButton = await composePartyScreen({ ...base, cancel: true }, { assets });
      const chooseMon = await composePartyScreen({ ...base, cancel: false, message: "Escolha um POKéMON." }, { assets });
      const label = `${versionGroup} com ${party.length}`;
      assert.ok(sameRegion(plain, forced, 0, 0, plain.width, plain.height), label);
      assert.ok(sameRegion(plain, chooseMon, 0, 0, plain.width, plain.height), label + ": mensagem padrão sem CANCELAR");
      assert.ok(!sameRegion(plain, withButton, 0, 0, plain.width, plain.height), label + ": cancel: true desenha o botão");
    }
  }
});

test("Tutor e pedras: a descrição (APTO!, Sem uso.) troca o HP e a barra, na caixa sem HP como a do ovo", async () => {
  const assets = await assetsPromise;
  const set = assets.set("firered-leafgreen");
  const base: PartyScreen = { versionGroup: "firered-leafgreen", party: [mon(), mon()], cursor: 0, message: null };
  const normal = await composePartyScreen(base, { assets });
  const able = await composePartyScreen({ ...base, party: [mon({ description: "APTO!" }), mon({ description: "NÃO APTO!" })] }, { assets });
  const layout = PARTY_LAYOUT["firered-leafgreen"];
  for (const [slot, rects] of [[0, layout.infoRects.left], [1, layout.infoRects.right]] as const) {
    const window = layout.slots[slot]!;
    const bar = rects.hpBar;
    // sem a barra de HP (nem verde nem a parte vazia) e com o texto no lugar
    const green = set.hpBar.green[0]!;
    assert.ok(countColor(normal, green, window.x + bar.x, window.y + bar.y, bar.width, 3) > 0);
    assert.equal(countColor(able, green, window.x + bar.x, window.y + bar.y, bar.width, 3), 0);
    assert.ok(!sameRegion(normal, able, window.x + rects.description.x, window.y + rects.description.y, 40, 12));
  }
});

test("renderPartyScreen gera PNG 720x480 (escala 3) para FRLG e Emerald", async () => {
  const assets = await assetsPromise;
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const png = await renderPartyScreen({ versionGroup, party: [mon({ heldItem: "orange-mail", status: "burn" })], cursor: 0 }, { assets });
    const meta = await sharp(png).metadata();
    assert.equal(meta.width, 720);
    assert.equal(meta.height, 480);
  }
});
