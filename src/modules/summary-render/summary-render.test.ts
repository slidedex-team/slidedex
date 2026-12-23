import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import type { RgbaImage } from "../battle-render/image.js";
import {
  SUMMARY_TEXT,
  composeSummaryScreen,
  contestData,
  frlgExpBarFrames,
  frlgHpBarFrames,
  frlgPpColor,
  loadDefaultSummaryAssets,
  renderSummaryScreen,
  type SummaryInput,
  type SummaryMon,
} from "./index.js";

const pixel = (image: RgbaImage, x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3));

function region(image: RgbaImage, x: number, y: number, width: number, height: number): string {
  const rows: string[] = [];
  for (let py = y; py < y + height; py++) rows.push(Buffer.from(image.data.subarray((py * image.width + x) * 4, (py * image.width + x + width) * 4)).toString("hex"));
  return rows.join("|");
}

const bulbasaur: SummaryMon = {
  species: 1,
  speciesName: "BULBASAUR",
  gender: "male",
  level: 5,
  nature: "DOCILE",
  ability: { name: "OVERGROW", description: "Ups GRASS moves in a pinch." },
  heldItem: null,
  ball: "poke-ball",
  otName: "RED",
  otGender: "male",
  otId: 27727,
  metLevel: 5,
  metLocation: "PALLET TOWN",
  types: ["grass", "poison"],
  hp: 21,
  maxHp: 21,
  stats: { attack: 11, defense: 11, spAttack: 13, spDefense: 13, speed: 11 },
  exp: { current: 135, levelStart: 135, nextLevel: 179 },
  moves: [
    { id: "tackle", name: "TACKLE", type: "normal", pp: 35, maxPp: 35, power: 35, accuracy: 95, description: "A physical attack in which the user charges, full body, into the foe." },
    { id: "growl", name: "GROWL", type: "normal", pp: 40, maxPp: 40, power: 0, accuracy: 100, description: "The user growls in a cute way, making the foe lower its ATTACK." },
  ],
};

test("frlgPpColor segue PokeSum_PrintMoveName (cheio, metade, um quarto, zerado e os casos de PP 2 e 3)", () => {
  assert.equal(frlgPpColor(35, 35), 0);
  assert.equal(frlgPpColor(17, 35), 1);
  assert.equal(frlgPpColor(8, 35), 2);
  assert.equal(frlgPpColor(0, 35), 3);
  assert.equal(frlgPpColor(2, 3), 2);
  assert.equal(frlgPpColor(1, 3), 1);
  assert.equal(frlgPpColor(1, 2), 1);
  assert.equal(frlgPpColor(0, 2), 3);
});

test("frlgHpBarFrames reproduz UpdateHpBarObjs (pontas 9/10/11, 6 tiles de 8 pontos e a paleta por GetHPBarLevel)", () => {
  assert.deepEqual(frlgHpBarFrames(21, 21), { frames: [9, 10, 8, 8, 8, 8, 8, 8, 11], color: "green" });
  const half = frlgHpBarFrames(50, 100);
  assert.equal(half.color, "yellow");
  assert.deepEqual(half.frames, [9, 10, 8, 8, 8, 0, 0, 0, 11]);
  assert.equal(frlgHpBarFrames(10, 100).color, "red");
  assert.deepEqual(frlgHpBarFrames(0, 100).frames, [9, 10, 0, 0, 0, 0, 0, 0, 11]);
});

test("frlgExpBarFrames reproduz UpdateExpBarObjs (8 tiles; nível 100 fica vazio)", () => {
  assert.deepEqual(frlgExpBarFrames({ current: 135, levelStart: 135, nextLevel: 179 }, 5), [9, 10, 0, 0, 0, 0, 0, 0, 0, 0, 11]);
  assert.deepEqual(frlgExpBarFrames({ current: 150, levelStart: 100, nextLevel: 200 }, 10), [9, 10, 8, 8, 8, 8, 0, 0, 0, 0, 11]);
  assert.deepEqual(frlgExpBarFrames({ current: 1_000_000, levelStart: 1_000_000, nextLevel: null }, 100), [9, 10, 0, 0, 0, 0, 0, 0, 0, 0, 11]);
});

test("memo do treinador em pt-BR segue a estrutura do jogo", () => {
  const memo = { nature: "DOCILE", level: 5, location: "PALLET TOWN", origin: "met" as const };
  assert.equal(SUMMARY_TEXT["firered-leafgreen"].memo(memo).map((part) => part.text).join(""), "Natureza DOCILE.\nEncontrado em PALLET TOWN no nv. 5.");
  const emerald = SUMMARY_TEXT.emerald.memo({ ...memo, location: "ROUTE 101" });
  assert.equal(emerald.map((part) => part.text).join(""), "Natureza DOCILE,\nencontrado no nv. 5,\nROUTE 101.");
  assert.deepEqual(emerald.filter((part) => part.highlight).map((part) => part.text), ["DOCILE", "5", "ROUTE 101"]);
});

test("contestData usa gContestMoves/gContestEffects do manifesto e aceita sobrescrever", async () => {
  const assets = await loadDefaultSummaryAssets();
  const move = { id: "earthquake", name: "EARTHQUAKE", type: "ground" as const, pp: 10, maxPp: 10, power: 100, accuracy: 100, description: "" };
  const data = contestData(assets.emerald(), move);
  assert.equal(data.category, "tough");
  assert.equal(data.appeal, 10);
  assert.equal(data.jam, 30);
  assert.match(data.description, /Assusta/);
  assert.equal(contestData(assets.emerald(), { ...move, contest: { description: "Assusta muito." } }).description, "Assusta muito.");
});

test("renderSummaryScreen gera 240x160 em todas as páginas dos dois jogos (e escala)", async () => {
  const pages = {
    "firered-leafgreen": ["info", "skills", "moves", "move-detail"],
    emerald: ["info", "skills", "moves", "move-detail", "contest-moves", "contest-detail"],
  } as const;
  for (const [versionGroup, list] of Object.entries(pages) as [SummaryInput["versionGroup"], readonly SummaryInput["page"][]][]) {
    for (const page of list) {
      const meta = await sharp(await renderSummaryScreen({ versionGroup, page, mon: bulbasaur })).metadata();
      assert.equal(meta.width, 240, `${versionGroup} ${page}`);
      assert.equal(meta.height, 160);
    }
  }
  const scaled = await sharp(await renderSummaryScreen({ versionGroup: "emerald", page: "info", mon: bulbasaur }, { scale: 2 })).metadata();
  assert.equal(scaled.width, 480);
  await assert.rejects(composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "contest-moves", mon: bulbasaur }));
});

test("FRLG: Pokémon shiny troca os bancos 0/1 do fundo e mostra a estrela; sem marcações o sprite some", async () => {
  const normal = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "info", mon: bulbasaur });
  const shiny = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "info", mon: { ...bulbasaur, shiny: true } });
  // Faixa do nível/apelido (BG3, banco 1): a cor muda com gSummaryScreen_Bg_Pal[16 * 5].
  assert.notDeepEqual(pixel(normal, 60, 18), pixel(shiny, 60, 18));
  // HideShowShinyStar: estrela 8x8 em (106, 40).
  assert.notEqual(region(normal, 102, 36, 8, 8), region(shiny, 102, 36, 8, 8));
  const marked = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "info", mon: { ...bulbasaur, markings: 1 } });
  assert.notEqual(region(normal, 4, 87, 32, 8), region(marked, 4, 87, 32, 8));
});

test("FRLG: PP baixo muda a cor da linha de PP e o cursor de golpe só aparece no detalhe", async () => {
  const full = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "moves", mon: bulbasaur });
  const low = await composeSummaryScreen({
    versionGroup: "firered-leafgreen",
    page: "moves",
    mon: { ...bulbasaur, moves: [{ ...bulbasaur.moves[0]!, pp: 1 }, bulbasaur.moves[1]] },
  });
  // Linha de PP do 1º golpe: janela 3 em (160, 16), texto em y = 16.
  assert.notEqual(region(full, 196, 32, 40, 12), region(low, 196, 32, 40, 12));
  const cursor0 = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "move-detail", moveCursor: 0, mon: bulbasaur });
  const cursor1 = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "move-detail", moveCursor: 1, mon: bulbasaur });
  assert.notEqual(region(cursor0, 120, 18, 120, 2), region(cursor1, 120, 18, 120, 2));
});

test("resumo sem as dicas do GBA: sem o CANCELAR como 5º golpe nos detalhes e sem os textos dos controles", async () => {
  for (const text of Object.values(SUMMARY_TEXT)) {
    assert.ok(!("cancel" in text) && !("controlsPage" in text) && !("promptCancel" in text));
    assert.doesNotMatch(JSON.stringify(text), /\{(A_BUTTON|B_BUTTON|DPAD_[A-Z]+|START_BUTTON|SELECT_BUTTON)\}/);
  }
  // FRLG (PrintMovesPage): a 5ª linha da lista (x 150-240, y 132-150) fica só no fundo, sem a letra escura
  const frlg = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "move-detail", moveCursor: 0, mon: bulbasaur });
  for (let y = 132; y < 150; y++) for (let x = 150; x < 240; x++) assert.notDeepEqual(pixel(frlg, x, y), [32, 32, 32], "CANCELAR em " + x + "," + y);
  // Emerald: sem TilemapFiveMovesDisplay a faixa do 5º item (tiles 10-29, linhas 11-13) é a mesma da página de golpes
  for (const [list, detail] of [["moves", "move-detail"], ["contest-moves", "contest-detail"]] as const) {
    const plain = await composeSummaryScreen({ versionGroup: "emerald", page: list, mon: bulbasaur });
    const open = await composeSummaryScreen({ versionGroup: "emerald", page: detail, moveCursor: 0, mon: bulbasaur });
    assert.equal(region(open, 84, 88, 156, 24), region(plain, 84, 88, 156, 24), detail);
  }
});

test("manifesto noFlip: Unown fica sem espelhar, Bulbasaur espelha, e a lista é a mesma nos dois jogos", async () => {
  const assets = await loadDefaultSummaryAssets();
  assert.ok(assets.manifest.noFlip.emerald.includes(201));
  assert.ok(!assets.manifest.noFlip.emerald.includes(1));
  assert.deepEqual(assets.manifest.noFlip.emerald, assets.manifest.noFlip["firered-leafgreen"]);
});

test("Emerald: status pinta a faixa STATUS; sem status ela vira o tile 1", async () => {
  const healthy = await composeSummaryScreen({ versionGroup: "emerald", page: "info", mon: bulbasaur });
  const burned = await composeSummaryScreen({ versionGroup: "emerald", page: "info", mon: { ...bulbasaur, status: "burn" } });
  assert.notEqual(region(healthy, 0, 144, 80, 16), region(burned, 0, 144, 80, 16));
});

test("Emerald: o número é o de Hoenn sem a National Dex, e quem não está nela fica sem número (SpeciesToPokedexNum)", async () => {
  const number = async (dexNumber?: number | null) => region(await composeSummaryScreen({ versionGroup: "emerald", page: "info", mon: { ...bulbasaur, ...(dexNumber === undefined ? {} : { dexNumber }) } }), 8, 16, 32, 16);
  const [national, same, hoenn, none] = [await number(), await number(bulbasaur.species), await number(203), await number(null)];
  assert.equal(national, same);
  assert.notEqual(national, hoenn);
  assert.notEqual(none, hoenn);
  assert.notEqual(none, national);
});

test("resumo em português: rótulos do fundo e ícones de tipo redesenhados, naturezas com nome oficial", async () => {
  const { NATURES, NATURE_NAMES } = await import("../../domain/stats.js");
  assert.ok(NATURES.every((nature) => NATURE_NAMES[nature]), "todas as 25 naturezas têm nome em português");
  const plain = await composeSummaryScreen({ versionGroup: "firered-leafgreen", page: "skills", mon: bulbasaur });
  // a pílula "ATTACK" (x 130-160, y 40-46) não tem mais as letras do inglês no mesmo lugar: "ATAQUE" é centralizado
  const white = (x: number, y: number) => pixel(plain, x, y).every((value) => value === 255);
  let changed = 0;
  for (let x = 124; x <= 166; x++) for (let y = 40; y <= 46; y++) if (white(x, y)) changed++;
  assert.ok(changed > 20, "a pílula tem texto");
  const { translateTypeIcon } = await import("./ptLabels.js");
  const assets = await loadDefaultSummaryAssets();
  const original = await assets.battle.image(assets.frlg().typeIcons.fire!);
  const fonts = await assets.battle.fontSet("firered-leafgreen");
  const translated = translateTypeIcon({ fonts } as never, "fire", original);
  assert.equal(translated.width, original.width);
  assert.notDeepEqual(translated.data, original.data, "FIRE vira FOGO");
});
