import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import { loadBattleAnimPacks } from "./assets.js";
import sharp from "sharp";
import { encodeGif, encodeGifFrames, frameDelays, gifContainer, mergeRepeatedFrames } from "./gif.js";
import { hpBarFrames, renderAnimationSequence, renderGeneralAnimation, renderMoveAnimation, type GeneralAnimation } from "./index.js";
import { BattleAnimMachine, picToTiles, type MachineScene } from "./runtime/machine.js";

const generated =
  existsSync(path.join(paths.assets, "battle-anim", "firered-leafgreen", "graphics.bin")) &&
  existsSync(path.join(paths.generatedData, "battle-anims.json")) &&
  existsSync(path.join(paths.root, "src", "modules", "battle-anim", "generated", "firered-leafgreen.ts"));
const skip = generated ? false : "rode npm run scrape:battle-anim (assets/battle-anim ausente)";
/** O módulo do Emerald gerado antes de pokemon_animation.c entrar não tem a animação de entrada. */
const oldEmerald = generated && !readFileSync(path.join(paths.root, "src", "modules", "battle-anim", "generated", "emerald.ts"), "utf8").includes("BattleAnimateFrontSprite") ? "rode npm run scrape:battle-anim (módulo do Emerald antigo)" : skip;

const blank = { width: 240, height: 160, data: new Uint8Array(240 * 160 * 4).fill(255) };
const square = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(255) };
const machineScene = (double = false): MachineScene => ({
  double,
  background: blank,
  textboxY: 112,
  battlers: [
    { battler: 0, species: 4, pic: square, healthbox: null },
    { battler: 1, species: 16, pic: square, healthbox: null },
  ],
});

const charmander = { species: 4, name: "Charmander", level: 12, gender: "male" as const, hp: 30, maxHp: 35, status: null, shiny: false };
const pidgey = { species: 16, name: "Pidgey", level: 10, gender: "female" as const, hp: 28, maxHp: 28, status: null, shiny: false };

test("delays do GIF acumulam o arredondamento em centésimos", () => {
  assert.deepEqual(frameDelays(3, [2, 2, 2]), [30, 40, 30]);
});

test("quadros repetidos viram um só com a duração somada", () => {
  const a = { width: 240, height: 160, data: new Uint8Array(240 * 160 * 4) };
  const b = { width: 240, height: 160, data: new Uint8Array(240 * 160 * 4).fill(7) };
  const merged = mergeRepeatedFrames([a, { ...a, data: a.data.slice() }, b, a], [2, 2, 2, 1]);
  assert.equal(merged.frames.length, 3);
  assert.deepEqual(merged.durations, [4, 2, 1]);
});

/** Quadros sintéticos: fundo com muitas cores, um quadrado que anda e, no último, mais de 256 cores. */
function syntheticFrames(): { width: number; height: number; data: Uint8Array }[] {
  const frames = [];
  for (let n = 0; n < 5; n++) {
    const data = new Uint8Array(240 * 160 * 4);
    for (let y = 0; y < 160; y++)
      for (let x = 0; x < 240; x++) {
        const k = (y * 240 + x) * 4;
        const noisy = n === 4 && y < 40;
        data.set([noisy ? (x * 8) & 255 : (x >> 4) * 16, noisy ? (y * 8 + x) & 255 : (y >> 4) * 24, noisy ? (x ^ y) & 255 : 80, 255], k);
      }
    for (let y = 60; y < 80; y++) for (let x = 20 + n * 30; x < 40 + n * 30; x++) data.set([248, 8, 8, 255], (y * 240 + x) * 4);
    frames.push({ width: 240, height: 160, data });
  }
  return frames;
}

async function decodeGif(gif: Buffer): Promise<{ pages: Buffer[]; delays: number[]; width: number }> {
  const { data, info } = await sharp(gif, { pages: -1 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const meta = await sharp(gif, { pages: -1 }).metadata();
  const pageHeight = meta.pageHeight!;
  const size = info.width * pageHeight * 4;
  return { pages: Array.from({ length: meta.pages! }, (_, i) => data.subarray(i * size, (i + 1) * size)), delays: meta.delay ?? [], width: info.width };
}

test("GIF próprio: cada quadro decodificado é igual ao original ampliado (paleta exata até 255 cores)", async () => {
  const frames = syntheticFrames();
  const gif = await encodeGif(frames, [2, 2, 2, 2, 2], 2, 1);
  assert.equal(gif.indexOf("NETSCAPE2.0"), -1);
  const { pages, delays, width } = await decodeGif(gif);
  assert.equal(width, 480);
  assert.equal(pages.length, 5);
  assert.deepEqual(delays, frameDelays(5, [2, 2, 2, 2, 2]));
  for (let n = 0; n < 4; n++) {
    const page = pages[n]!;
    let differences = 0;
    for (let y = 0; y < 320; y++)
      for (let x = 0; x < 480; x++) {
        const source = frames[n]!.data.subarray((((y >> 1) * 240 + (x >> 1)) * 4), (((y >> 1) * 240 + (x >> 1)) * 4) + 3);
        const k = (y * 480 + x) * 4;
        if (page[k] !== source[0] || page[k + 1] !== source[1] || page[k + 2] !== source[2]) differences++;
      }
    assert.equal(differences, 0, "quadro " + n);
  }
});

test("GIF próprio: pedaços codificados separados se juntam num GIF válido", async () => {
  const frames = syntheticFrames();
  const gif = gifContainer([encodeGifFrames(frames.slice(0, 2), [2, 2], 1), encodeGifFrames(frames.slice(2, 4), [2, 2], 1)], 1, 0);
  const { pages } = await decodeGif(gif);
  assert.equal(pages.length, 4);
  for (let n = 0; n < 4; n++) assert.equal(Buffer.compare(pages[n]!, Buffer.from(frames[n]!.data)), 0, "quadro " + n);
});

test("barra de HP: 1 de HP por quadro com 48 ou mais de HP máximo, 1 pixel por quadro abaixo disso", () => {
  const big = hpBarFrames(90, 80, 20);
  assert.equal(big.length, 60);
  assert.deepEqual(big.slice(0, 3), [79, 78, 77]);
  assert.equal(big.at(-1), 20);
  const small = hpBarFrames(30, 30, 0);
  assert.equal(small.length, 48);
  assert.equal(small.at(-1), 0);
  assert.deepEqual(hpBarFrames(30, 10, 30).at(-1), 30);
  assert.deepEqual(hpBarFrames(30, 12, 12), []);
});

test("picToTiles: índice 0 transparente e tiles 4bpp em ordem 1D", () => {
  const pic = { width: 64, height: 64, data: new Uint8Array(64 * 64 * 4) };
  pic.data.set([248, 0, 0, 255], (8 * 64 + 9) * 4);
  const { tiles, palette } = picToTiles(pic);
  assert.equal(palette[1], 31);
  // pixel (9, 8): tile 9 (linha 1, coluna 1), primeira linha do tile, x ímpar no nibble alto
  assert.equal(tiles[9 * 32] , 1 << 4);
});

test("bytecode montado: tabelas completas e ponteiros dentro do script", { skip }, async () => {
  for (const vg of ["firered-leafgreen", "emerald"] as const) {
    const { data, scripts } = await loadBattleAnimPacks(vg);
    assert.equal(data.tables.gBattleAnims_Moves!.length, 356);
    assert.equal(data.tableNames.gBattleAnims_StatusConditions!.length, 9);
    for (const offset of data.tables.gBattleAnims_Moves!) assert.ok(offset >= 0 && offset < scripts.script.length);
    assert.ok(data.tableNames.gBattleAnims_General!.includes("General_StatsChange"));
  }
});

test("cena da máquina: sprites nas coordenadas de sBattlerCoords e Tackle completo", { skip }, async () => {
  const packs = await loadBattleAnimPacks("firered-leafgreen");
  const m = new BattleAnimMachine(packs, machineScene());
  const player = m.G.gSprites[m.R.gBattlerSpriteIds[0]];
  const foe = m.G.gSprites[m.R.gBattlerSpriteIds[1]];
  assert.equal(player.x, 72);
  assert.equal(foe.x, 176);
  m.launchMove(33, 0, 1, { power: 35 });
  let maxLunge = 0;
  let foeHidden = false;
  let frames = 0;
  while (m.animActive && frames < 200) {
    m.frame();
    frames++;
    maxLunge = Math.max(maxLunge, player.x2);
    foeHidden ||= foe.invisible === 1;
  }
  assert.equal(m.animActive, false);
  // gHorizontalLungeSpriteTemplate (args 4, 4): avança 4 px por quadro até 16 e volta
  assert.equal(maxLunge, 16);
  assert.equal(player.x2, 0);
  // monbg ANIM_DEF_PARTNER: o alvo vira cópia no BG1 e volta a ser sprite no clearmonbg
  assert.equal(foeHidden, true);
  assert.equal(foe.invisible, 0);
  assert.ok(frames > 15 && frames < 60, "Tackle em " + frames + " quadros");
});

test("quadro fora do GIF sem desenhar: os guardados e o último pulado saem iguais (Acid Armor, scanline por HBlank)", { skip }, async () => {
  const packs = await loadBattleAnimPacks("firered-leafgreen");
  const drawn = new BattleAnimMachine(packs, machineScene());
  const skipping = new BattleAnimMachine(packs, machineScene());
  drawn.launchMove(151, 0, 1, { power: 0 });
  skipping.launchMove(151, 0, 1, { power: 0 });
  let frames = 0;
  let last: Buffer | null = null;
  // para no meio do efeito (como no limite de quadros): o último quadro, pulado, ainda tem a DMA de HBlank ligada
  while (drawn.animActive && frames < 600) {
    const image = Buffer.from(drawn.frame().data);
    frames++;
    if (frames % 2 === 0) assert.ok(Buffer.from(skipping.frame().data).equals(image), "quadro " + frames);
    else assert.equal(skipping.skipFrame(), null);
    last = image;
    if (frames % 2 === 1 && frames > 20 && drawn.dma.hblank.some(Boolean)) break;
  }
  assert.ok(skipping.dma.hblank.some(Boolean), "o Acid Armor usa DMA de HBlank");
  assert.equal(frames % 2, 1, "termina num quadro pulado");
  assert.ok(Buffer.from(skipping.drawSkipped().data).equals(last!), "o último quadro, pulado");
  assert.ok(Buffer.from(skipping.frame().data).equals(Buffer.from(drawn.frame().data)), "o quadro seguinte");
});

test("renderMoveAnimation: GIF válido, sem fallback, para golpes comuns nas duas versões", { skip }, async () => {
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const scene = { versionGroup, environment: "grass", player: charmander, foe: pidgey, textbox: { mode: "message" as const, text: "Charmander used Ember!" } };
    const result = await renderMoveAnimation({ scene, move: "ember", attacker: "player", target: "foe" });
    assert.equal(result.fallback, null);
    assert.equal(result.gif.subarray(0, 6).toString("latin1"), "GIF89a");
    assert.ok(result.gif.length < 2 * 1024 * 1024);
    assert.ok(result.frames > 10);
  }
});

test("dupla: atacante e alvo por posição", { skip }, async () => {
  const scene = { versionGroup: "emerald" as const, mons: { player: charmander, player2: { ...charmander, species: 7, name: "Squirtle" }, foe: pidgey, foe2: { ...pidgey, species: 19, name: "Rattata" } } };
  const result = await renderMoveAnimation({ scene, move: "tackle", attacker: "player2", target: "foe2" });
  assert.equal(result.fallback, null);
});

test("animações gerais: atributo e status", { skip }, async () => {
  const scene = { versionGroup: "firered-leafgreen" as const, player: charmander, foe: pidgey };
  const up = await renderGeneralAnimation({ scene, animation: { kind: "stat", stat: "attack", stages: 1 }, attacker: "player" });
  assert.equal(up.fallback, null);
  assert.ok(up.gameFrames > 30);
  const poison = await renderGeneralAnimation({ scene, animation: { kind: "status", status: "poison" }, attacker: "foe" });
  assert.equal(poison.fallback, null);
});

test("fallback: golpe sem script vira o piscar de dano do alvo (32 quadros)", { skip }, async () => {
  const scene = { versionGroup: "firered-leafgreen" as const, player: charmander, foe: pidgey };
  const result = await renderMoveAnimation({ scene, move: 999, attacker: "player", target: "foe" }, { frameStep: 4 });
  assert.match(result.fallback ?? "", /sem script/);
  assert.equal(result.gameFrames, 33);
});

test("Safari do Emerald: o treinador joga o Pokéblock e a bola sem sair do lugar e volta ao quadro parado", { skip }, async () => {
  const throws: GeneralAnimation[] = [
    { kind: "general", name: "PokeblockThrow" },
    { kind: "special", name: "BallThrowWithTrainer", ball: 5, ballCase: 4 },
  ];
  for (const playerTrainer of ["brendan", "may"]) {
    const scene = { versionGroup: "emerald" as const, player: null, foe: pidgey, playerTrainer };
    for (const animation of throws) {
      const result = await renderGeneralAnimation({ scene, attacker: "player", target: "foe", animation }, { scale: 1 });
      assert.equal(result.fallback, null);
      const { pages } = await decodeGif(result.gif);
      const trainer = (page: Buffer) => {
        const rows: Buffer[] = [];
        for (let y = 64; y < 112; y++) rows.push(page.subarray((y * 240 + 40) * 4, (y * 240 + 120) * 4));
        return createHash("sha1").update(Buffer.concat(rows)).digest("hex");
      };
      const looks = pages.map(trainer);
      assert.equal(looks.at(-1), looks[0], playerTrainer + " " + animation.kind + ": termina parado");
      assert.ok(new Set(looks).size >= 4, playerTrainer + " " + animation.kind + ": os quadros do arremesso aparecem");
    }
  }
});

test("Entrada do Emerald: cada espécie se mexe ao entrar, e a natureza muda a de costas (DoMonFrontSpriteAnimation, sBackAnimNatureModTable)", { skip: oldEmerald }, async () => {
  const mudkip = { ...charmander, species: 258, name: "Mudkip" };
  const enter = async (versionGroup: "emerald" | "firered-leafgreen", side: "player" | "foe", nature?: "hardy" | "timid") => {
    const scene = { versionGroup, player: { ...mudkip, ...(nature ? { nature } : {}) }, foe: pidgey, textbox: { mode: "empty" as const } };
    return renderAnimationSequence([{ kind: "send-out", scene, side }], { scale: 1, loop: 1 });
  };
  const hash = (gif: Buffer) => createHash("sha1").update(gif).digest("hex");
  const [hardy, timid, fireRed, foe, foeFireRed] = [await enter("emerald", "player", "hardy"), await enter("emerald", "player", "timid"), await enter("firered-leafgreen", "player", "hardy"), await enter("emerald", "foe"), await enter("firered-leafgreen", "foe")];
  assert.ok(hardy.gameFrames > fireRed.gameFrames);
  assert.ok(foe.gameFrames > foeFireRed.gameFrames);
  assert.notEqual(hash(hardy.gif), hash(timid.gif));
});
