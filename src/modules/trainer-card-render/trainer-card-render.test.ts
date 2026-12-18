import assert from "node:assert/strict";
import { test } from "node:test";
import { BattleAssets } from "../battle-render/assets.js";
import type { RgbaImage } from "../battle-render/image.js";
import {
  TRAINER_CARD_LAYOUT,
  TrainerCardAssets,
  composeTrainerCard,
  hasAllHoennMons,
  hasAllKantoMons,
  hasAllMons,
  renderTrainerCard,
  tintColor,
  trainerCardStars,
  trainerCardStickerLevel,
  type TrainerCardInput,
} from "./index.js";

const assetsPromise = BattleAssets.load().then((battle) => TrainerCardAssets.load(undefined, battle));

function region(image: RgbaImage, x: number, y: number, width: number, height: number): string {
  const rows: string[] = [];
  for (let py = y; py < y + height; py++) rows.push(Buffer.from(image.data.subarray((py * image.width + x) * 4, (py * image.width + x + width) * 4)).toString("hex"));
  return rows.join("|");
}

const pixel = (image: RgbaImage, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

const frlg: TrainerCardInput = {
  versionGroup: "firered-leafgreen",
  side: "front",
  gender: "male",
  name: "RED",
  trainerId: 45550,
  money: 3000,
  pokedex: null,
  playTime: { hours: 0, minutes: 0 },
  stars: 0,
  badges: Array<boolean>(8).fill(false),
};

const emerald: TrainerCardInput = { ...frlg, versionGroup: "emerald", name: "BRENDAN" };

test("estrelas do FRLG: Hall da Fama, Kanto, Nacional e minigames (TrainerCard_GenerateCardForLinkPlayer)", () => {
  const base = { versionGroup: "firered-leafgreen", hallOfFame: false, pokedexComplete: false, nationalDexComplete: false } as const;
  assert.equal(trainerCardStars(base), 0);
  assert.equal(trainerCardStars({ ...base, hallOfFame: true }), 1);
  assert.equal(trainerCardStars({ ...base, hallOfFame: true, pokedexComplete: true, nationalDexComplete: true }), 3);
  assert.equal(trainerCardStars({ ...base, berriesPicked: 200, jumpsInRow: 199 }), 0);
  assert.equal(trainerCardStars({ ...base, hallOfFame: true, pokedexComplete: true, nationalDexComplete: true, berriesPicked: 200, jumpsInRow: 200 }), 4);
});

test("estrelas do Emerald: Hall da Fama, Hoenn, 5 pinturas e Símbolos de Ouro", () => {
  const base = { versionGroup: "emerald", hallOfFame: false, pokedexComplete: false } as const;
  assert.equal(trainerCardStars(base), 0);
  assert.equal(trainerCardStars({ ...base, museumPaintings: 4 }), 0);
  assert.equal(trainerCardStars({ ...base, museumPaintings: 5 }), 1);
  assert.equal(trainerCardStars({ ...base, hallOfFame: true, pokedexComplete: true, museumPaintings: 5, frontierGoldSymbols: true }), 4);
});

test("Pokédex completa como HasAllKantoMons / HasAllMons / HasAllHoennMons (sem os míticos)", () => {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const kanto = new Set(range(1, 150));
  assert.ok(hasAllKantoMons(kanto));
  kanto.delete(150);
  assert.ok(!hasAllKantoMons(kanto));
  const national = new Set([...range(1, 150), ...range(152, 248), ...range(252, 384)]);
  assert.ok(hasAllMons(national));
  national.delete(384);
  assert.ok(!hasAllMons(national));
  assert.ok(hasAllHoennMons(new Set(range(1, 200))));
  assert.ok(!hasAllHoennMons(new Set(range(2, 202))));
});

test("níveis dos adesivos do Sticker Man (data/scripts/trainer_card.inc)", () => {
  assert.equal(trainerCardStickerLevel("hall-of-fame", 0), 0);
  assert.equal(trainerCardStickerLevel("hall-of-fame", 39), 1);
  assert.equal(trainerCardStickerLevel("hall-of-fame", 40), 2);
  assert.equal(trainerCardStickerLevel("hall-of-fame", 200), 4);
  assert.equal(trainerCardStickerLevel("eggs", 299), 3);
  assert.equal(trainerCardStickerLevel("link-wins", 19), 1);
  assert.equal(trainerCardStickerLevel("link-wins", 100), 4);
});

test("tom dos ícones como TintPalette_CustomTone / TintPalette_SepiaTone", () => {
  assert.deepEqual(tintColor([255, 255, 255], "black"), [0, 0, 0]);
  assert.deepEqual(tintColor([10, 20, 30], "normal"), [10, 20, 30]);
  // branco (31,31,31): gray = (31 * 76 + 31 * 151 + 31 * 29) >> 8 = 31; sépia = (37 -> 31, 31, 29)
  assert.deepEqual(tintColor([255, 255, 255], "sepia"), [255, 255, 239]);
});

test("frente do FRLG: 240x160, linha da Pokédex some sem Pokédex", async () => {
  const assets = await assetsPromise;
  const window = TRAINER_CARD_LAYOUT["firered-leafgreen"].textWindow;
  const without = await composeTrainerCard(frlg, assets);
  const withDex = await composeTrainerCard({ ...frlg, pokedex: 0 }, assets);
  assert.equal(without.width, 240);
  assert.equal(without.height, 160);
  // PrintPokedexOnCard: rótulo em (20, 72) e número terminando em ~136 (janela de texto)
  const dexRow = (image: RgbaImage) => region(image, window.x + 20, window.y + 72, 120, 14);
  assert.notEqual(dexRow(without), dexRow(withDex));
  // o resto (nome, dinheiro, tempo) não muda
  assert.equal(region(without, 0, 0, 240, window.y + 70), region(withDex, 0, 0, 240, window.y + 70));
});

test("estrelas trocam a cor do cartão e o gênero troca o fundo (female_bg.pal na paleta 1)", async () => {
  const assets = await assetsPromise;
  const zero = await composeTrainerCard(frlg, assets);
  const four = await composeTrainerCard({ ...frlg, stars: 4 }, assets);
  const female = await composeTrainerCard({ ...frlg, gender: "female" }, assets);
  const { stars } = TRAINER_CARD_LAYOUT["firered-leafgreen"];
  assert.notEqual(region(zero, stars.x, stars.y, 32, 8), region(four, stars.x, stars.y, 32, 8));
  assert.notDeepEqual(pixel(zero, 20, 30), pixel(four, 20, 30));
  // o fundo (BG2) aparece na borda da tela
  assert.notDeepEqual(pixel(zero, 0, 80), pixel(female, 0, 80));
  assert.deepEqual(pixel(zero, 20, 30), pixel(female, 20, 30));
});

test("insígnias aparecem só quando conquistadas e somem no cartão de link", async () => {
  const assets = await assetsPromise;
  const { badges } = TRAINER_CARD_LAYOUT["firered-leafgreen"];
  const none = await composeTrainerCard(frlg, assets);
  const first = await composeTrainerCard({ ...frlg, badges: [true] }, assets);
  assert.notEqual(region(none, badges.x, badges.y, 16, 16), region(first, badges.x, badges.y, 16, 16));
  assert.equal(region(none, badges.x + badges.step, badges.y, 16, 16), region(first, badges.x + badges.step, badges.y, 16, 16));
  const link = await composeTrainerCard({ ...frlg, badges: Array<boolean>(8).fill(true), link: { profile: ["I AM A", "", "POKéMON", "FRIEND"] } }, assets);
  const linkNoBadges = await composeTrainerCard({ ...frlg, link: { profile: ["I AM A", "", "POKéMON", "FRIEND"] } }, assets);
  assert.equal(region(link, 0, 0, 240, 160), region(linkNoBadges, 0, 0, 240, 160));
});

test("o \":\" do tempo pisca (BlinkTimeColon)", async () => {
  const assets = await assetsPromise;
  const window = TRAINER_CARD_LAYOUT["firered-leafgreen"].textWindow;
  const on = await composeTrainerCard(frlg, assets);
  const off = await composeTrainerCard({ ...frlg, timeColonVisible: false }, assets);
  assert.notEqual(region(on, window.x + 0x77, window.y + 0x58, 5, 14), region(off, window.x + 0x77, window.y + 0x58, 5, 14));
  assert.equal(region(on, 0, 0, window.x + 0x77, 160), region(off, 0, 0, window.x + 0x77, 160));
});

test("verso do FRLG: linhas com 0 somem; ícones e adesivos no BG3", async () => {
  const assets = await assetsPromise;
  const back: TrainerCardInput = { ...frlg, side: "back" };
  const window = TRAINER_CARD_LAYOUT["firered-leafgreen"].textWindow;
  const empty = await composeTrainerCard(back, assets);
  const zeros = await composeTrainerCard({ ...back, back: { hallOfFameDebut: { hours: 0, minutes: 0, seconds: 0 }, linkBattles: { wins: 0, losses: 0 }, trades: 0, unionRoom: 0, berryCrush: 0, stickers: [0, 0, 0] } }, assets);
  assert.equal(region(empty, 0, 0, 240, 160), region(zeros, 0, 0, 240, 160));
  const trades = await composeTrainerCard({ ...back, back: { trades: 5 } }, assets);
  assert.notEqual(region(empty, window.x, window.y + 67, 216, 14), region(trades, window.x, window.y + 67, 216, 14));
  assert.equal(region(empty, 0, 0, 240, window.y + 66), region(trades, 0, 0, 240, window.y + 66));
  const sticker = await composeTrainerCard({ ...back, back: { stickers: [1] } }, assets);
  const { stickers } = TRAINER_CARD_LAYOUT["firered-leafgreen"];
  assert.notEqual(region(empty, stickers!.x, stickers!.y, 16, 16), region(sticker, stickers!.x, stickers!.y, 16, 16));
});

test("Emerald: frente e verso com cabeçalho, BP e linhas que somem", async () => {
  const assets = await assetsPromise;
  const front = await composeTrainerCard(emerald, assets);
  assert.equal(front.width, 240);
  const back = await composeTrainerCard({ ...emerald, side: "back" }, assets);
  const full = await composeTrainerCard({ ...emerald, side: "back", back: { battlePoints: 10, contests: 2, pokeblocks: 3, unionRoom: 50, berryCrush: 50 } }, assets);
  const onlyEmerald = await composeTrainerCard({ ...emerald, side: "back", back: { battlePoints: 10, contests: 2, pokeblocks: 3 } }, assets);
  // Union Room e Berry Crush são só do cartão do FRLG
  assert.equal(region(full, 0, 0, 240, 160), region(onlyEmerald, 0, 0, 240, 160));
  const window = TRAINER_CARD_LAYOUT.emerald.textWindow;
  // PrintStatOnBackOfCard(5, ...): y = 5 * 16 + 33
  assert.notEqual(region(back, window.x, window.y + 113, 224, 14), region(full, window.x, window.y + 113, 224, 14));
});

test("renderTrainerCard gera PNG com escala", async () => {
  const assets = await assetsPromise;
  const png = await renderTrainerCard(frlg, { scale: 2, assets });
  assert.equal(png.subarray(1, 4).toString("ascii"), "PNG");
  assert.equal(png.readUInt32BE(16), 480);
  assert.equal(png.readUInt32BE(20), 320);
});

test("cartão de link (Union Room): o rótulo INSÍGNIAS não é escrito em cima da frase do perfil", async () => {
  const assets = await assetsPromise;
  const blank = await composeTrainerCard({ ...frlg, link: { profile: ["", "", "", ""] } }, assets);
  // a faixa do perfil no front_link.bin é lisa onde o cartão normal tem "BADGES": uma cor só
  const colors = new Set<string>();
  for (let y = 121; y < 130; y++) for (let x = 17; x < 52; x++) colors.add(pixel(blank, x, y).join());
  assert.equal(colors.size, 1, [...colors].join(" "));
});
