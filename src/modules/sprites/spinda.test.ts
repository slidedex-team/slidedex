import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import UPNG from "upng-js";
import { paths } from "../../shared/paths.js";
import { composeBattleScene, loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeSummaryScreen, type SummaryMon } from "../summary-render/index.js";
import { decodeIndexed } from "../battle-render/image.js";
import { drawSpindaSpots, parseSpindaPic, spindaPic } from "./spinda.js";

/**
 * Referência: o DRAW_SPINDA_SPOTS do pokefirered (pokemon.c:5276) copiado sem mudança para um programa em C, com os
 * spot_0.bin a spot_3.bin do decomp, rodando sobre o pic em 4bpp (tiles 8x8, como na VRAM) para estas personalidades.
 * `synthetic`: a saída inteira do C (2048 bytes) para uma imagem de teste; `fireredFront`: o sha256 da saída do C para o
 * pic de frente do Spinda do FireRed (os gráficos não ficam no repositório).
 */
const REFERENCE = JSON.parse(readFileSync(path.join(import.meta.dirname, "spinda.reference.json"), "utf8")) as {
  personalities: string[];
  synthetic: Record<string, string>;
  fireredFront: Record<string, string>;
  fireredFrontInput: string;
};

/** O pic 64x64 em tiles 4bpp da GBA: 8x8 tiles de 32 bytes, pixel par no nibble de baixo. */
function tiled(indices: Uint8Array): Buffer {
  const out = Buffer.alloc(2048);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const at = (x >> 3) * 32 + ((x & 7) >> 1) + (y >> 3) * 256 + (y & 7) * 4;
      out[at] = out[at]! | ((x & 1 ? indices[y * 64 + x]! << 4 : indices[y * 64 + x]!) & 0xff);
    }
  }
  return out;
}

const SYNTHETIC = Uint8Array.from({ length: 4096 }, (_, at) => {
  const x = at % 64;
  const y = Math.floor(at / 64);
  return (x * 5 + y * 3 + ((x * y) >> 2)) & 15;
});

const SPINDA_FRONT = path.join(paths.assets, "pokemon", "0327-spinda", "default", "firered-leafgreen", "front.png");
const hasSpinda = existsSync(SPINDA_FRONT);

test("DrawSpindaSpots: byte a byte igual ao DRAW_SPINDA_SPOTS do C (pokemon.c:5276), inclusive a mancha 0 subindo para y 255", () => {
  for (const personality of REFERENCE.personalities) {
    const spotted = drawSpindaSpots(SYNTHETIC, 64, parseInt(personality, 16));
    assert.deepEqual(tiled(spotted), Buffer.from(REFERENCE.synthetic[personality]!, "base64"), personality);
  }
});

test("DrawSpindaSpots no pic de frente do Spinda do FireRed: igual ao C nas 4 personalidades", { skip: !hasSpinda && "sem assets (npm run assets)" }, () => {
  const { indices } = decodeIndexed(new Uint8Array(readFileSync(SPINDA_FRONT)));
  assert.equal(createHash("sha256").update(tiled(indices)).digest("hex"), REFERENCE.fireredFrontInput, "o pic é o do decomp");
  for (const personality of REFERENCE.personalities) {
    const spotted = drawSpindaSpots(indices, 64, parseInt(personality, 16));
    assert.equal(createHash("sha256").update(tiled(spotted)).digest("hex"), REFERENCE.fireredFront[personality], personality);
  }
});

test("só o pic de frente do Spinda com personalidade ganha manchas (DrawSpindaSpots: species == SPECIES_SPINDA && isFrontPic)", () => {
  const file = "assets/pokemon/0327-spinda/default/firered-leafgreen/front.png";
  assert.equal(spindaPic(file, { species: 327, personality: 0x12345678 }, "front"), file + "#spinda=12345678");
  assert.equal(spindaPic(file, { species: 327, personality: 0x12345678 }, "back"), file);
  assert.equal(spindaPic(file, { species: 327 }, "front"), file);
  assert.equal(spindaPic("assets/pokemon/0025-pikachu/default/firered-leafgreen/front.png", { species: 25, personality: 7 }, "front"), "assets/pokemon/0025-pikachu/default/firered-leafgreen/front.png");
  assert.deepEqual(parseSpindaPic(file + "#spinda=0000000a"), { file, personality: 10 });
  assert.equal(parseSpindaPic(file), undefined);
});

test("o carregador de imagens desenha as manchas: só as cores 1 a 3 do corpo viram 5 a 7 da paleta, sem mexer no pic guardado", { skip: !hasSpinda && "sem assets (npm run assets)" }, async () => {
  const assets = await loadDefaultBattleAssets();
  const png = new Uint8Array(readFileSync(SPINDA_FRONT));
  const { indices } = decodeIndexed(png);
  const palette = UPNG.decode(png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer).tabs.PLTE as number[];
  const plain = await assets.image(SPINDA_FRONT);
  const before = Buffer.from(plain.data);
  for (const personality of [0x12345678, 0x8f0a7c31]) {
    const image = await assets.image(spindaPic(SPINDA_FRONT, { species: 327, personality }, "front"));
    const spotted = drawSpindaSpots(indices, 64, personality);
    let changed = 0;
    for (let at = 0; at < spotted.length; at++) {
      const pixel = [...image.data.subarray(at * 4, at * 4 + 4)];
      if (spotted[at] === indices[at]) assert.deepEqual(pixel, [...plain.data.subarray(at * 4, at * 4 + 4)]);
      else {
        changed++;
        assert.ok(indices[at]! >= 1 && indices[at]! <= 3);
        assert.deepEqual(pixel, [...palette.slice(spotted[at]! * 3, spotted[at]! * 3 + 3), 255]);
      }
    }
    assert.ok(changed > 0, "alguma mancha caiu no corpo");
  }
  assert.ok(Buffer.from(plain.data).equals(before), "o pic sem manchas do cache continua igual");
});

const spindaSummary: SummaryMon = {
  species: 327,
  speciesName: "SPINDA",
  gender: "female",
  level: 20,
  nature: "DOCILE",
  ability: { name: "OWN TEMPO", description: "" },
  heldItem: null,
  ball: "poke-ball",
  otName: "RED",
  otGender: "male",
  otId: 27727,
  metLevel: 20,
  metLocation: "ROUTE 1",
  types: ["normal"],
  hp: 50,
  maxHp: 50,
  stats: { attack: 30, defense: 30, spAttack: 30, spDefense: 30, speed: 30 },
  exp: { current: 8000, levelStart: 8000, nextLevel: 9261 },
  moves: [],
};

const differs = (a: { data: Uint8Array }, b: { data: Uint8Array }) => !Buffer.from(a.data).equals(Buffer.from(b.data));

test("resumo (FRLG e Emerald) e batalha mostram as manchas do Spinda pela personalidade; as costas não mudam", { skip: !hasSpinda && "sem assets (npm run assets)" }, async () => {
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const plain = await composeSummaryScreen({ versionGroup, page: "info", mon: spindaSummary });
    const spotted = await composeSummaryScreen({ versionGroup, page: "info", mon: { ...spindaSummary, personality: 0x12345678 } });
    const other = await composeSummaryScreen({ versionGroup, page: "info", mon: { ...spindaSummary, personality: 0x8f0a7c31 } });
    assert.ok(differs(plain, spotted) && differs(spotted, other), versionGroup);
  }
  const assets = await loadDefaultBattleAssets();
  const mon = { species: 327, name: "Spinda", level: 20, gender: "female" as const, shiny: false, hp: 50, maxHp: 50, status: null };
  const pidgey = { species: 16, name: "Pidgey", level: 3, gender: "female" as const, shiny: false, hp: 15, maxHp: 15, status: null };
  const scene = (foe: typeof mon & { personality?: number }, player: typeof mon & { personality?: number }) => composeBattleScene({ versionGroup: "firered-leafgreen", player, foe, textbox: { mode: "message", text: "" } }, { assets });
  assert.ok(differs(await scene(mon, pidgey), await scene({ ...mon, personality: 0x12345678 }, pidgey)), "o Spinda do oponente (de frente)");
  assert.ok(!differs(await scene(pidgey, mon), await scene(pidgey, { ...mon, personality: 0x12345678 })), "o Spinda do jogador (de costas) não tem manchas");
});
