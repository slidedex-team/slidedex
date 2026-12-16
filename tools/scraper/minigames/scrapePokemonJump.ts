import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, parseJascPalette, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/**
 * Pokémon Jump (src/pokemon_jump.c, LoadPokeJumpGfx): a paisagem no BG_SCENERY (bg.png + bg.bin, paleta 0), os pares de
 * Venusaur no BG_VENUSAUR (256x512, paleta 3; cada pose ocupa 160 linhas: NEUTRAL, DOWN e UP), as faixas de bônus no
 * BG_BONUSES (512x512, paleta 1) e os sprites: as 4 partes do cipó (vine1..4, 6 quadros cada) com a paleta da descida
 * (pal1) e a da subida (pal2), a estrela do pulo junto e os dígitos dos minijogos (graphics/misc/minigame_digits.png).
 */
const DIR = "graphics/pokemon_jump/";
const OUT = path.join(paths.assets, "pokemon-jump");

/** As faixas do jogo (NICE+50 .. EXCELLENT+500) e o texto em português, montado com as letras das próprias faixas. */
const BONUS_EN = ["NICE+50", "GOOD+100", "GREAT+200", "EXCELLENT+500"];
export const BONUS_PT = ["LEGAL+50", "IRADO+100", "GENIAL+200", "EXCELENTE+500"];
const LETTER = new Set(["255,238,74", "205,189,82", "98,98,82"]);
const YELLOW = "255,238,74";

function pixelKey(image: RgbaImage, x: number, y: number): string {
  const i = (y * image.width + x) * 4;
  return image.data[i + 3] ? image.data[i] + "," + image.data[i + 1] + "," + image.data[i + 2] : "";
}

function copyPixel(from: RgbaImage, fx: number, fy: number, to: RgbaImage, tx: number, ty: number): void {
  if (tx < 0 || ty < 0 || tx >= to.width || ty >= to.height) return;
  const s = (fy * from.width + fx) * 4;
  to.data.set(from.data.subarray(s, s + 4), (ty * to.width + tx) * 4);
}

/**
 * Troca o texto das faixas de bônus: cada letra é recortada pelas colunas amarelas (o contorno vem junto), a faixa
 * perde as letras (a coluna limpa ao lado da primeira letra é repetida, já que o degradê é só vertical) e estica ou
 * encolhe pelo meio para caber a palavra nova, centrada como a original.
 */
function localizeBonuses(bands: RgbaImage[]): RgbaImage[] {
  const glyphs = new Map<string, { image: RgbaImage; x: number; width: number }>();
  const layout = bands.map((band, id) => {
    let top = band.height;
    let bottom = 0;
    let left = band.width;
    let right = 0;
    for (let y = 0; y < band.height; y++) {
      for (let x = 0; x < band.width; x++) {
        if (!pixelKey(band, x, y)) continue;
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
    const spans: [number, number][] = [];
    for (let x = left; x <= right; x++) {
      let yellow = false;
      for (let y = top; y <= bottom; y++) if (pixelKey(band, x, y) === YELLOW) yellow = true;
      if (!yellow) continue;
      const last = spans.at(-1);
      if (last && last[1] === x - 1) last[1] = x;
      else spans.push([x, x]);
    }
    const word = BONUS_EN[id]!;
    if (spans.length !== word.length) throw new Error("Pokémon Jump: a faixa " + word + " tem " + spans.length + " letras");
    spans.forEach(([a, b], i) => {
      if (glyphs.has(word[i]!)) return;
      const image: RgbaImage = { width: b - a + 3, height: band.height, data: new Uint8Array((b - a + 3) * band.height * 4) };
      for (let y = 0; y < band.height; y++) for (let x = a - 1; x <= b + 1; x++) if (LETTER.has(pixelKey(band, x, y))) copyPixel(band, x, y, image, x - a + 1, y);
      glyphs.set(word[i]!, { image, x: 1, width: b - a + 1 });
    });
    return { band, left, right, first: spans[0]![0], last: spans.at(-1)![1] };
  });
  return layout.map(({ band, left, right, first, last }, id) => {
    const word = BONUS_PT[id]!;
    const letters = [...word].map((char) => {
      const glyph = glyphs.get(char);
      if (!glyph) throw new Error("Pokémon Jump: falta a letra " + char + " nas faixas");
      return glyph;
    });
    const textWidth = letters.reduce((sum, glyph) => sum + glyph.width, 0) + 3 * (letters.length - 1);
    const leftCap = first - 3 - left;
    const rightCap = right - (last + 3);
    const width = leftCap + (textWidth + 6) + rightCap + 1;
    const start = Math.round(120 - width / 2);
    const out: RgbaImage = { width: band.width, height: band.height, data: new Uint8Array(band.data.length) };
    const clean = first - 3;
    for (let y = 0; y < band.height; y++) {
      for (let x = 0; x < leftCap; x++) copyPixel(band, left + x, y, out, start + x, y);
      for (let x = 0; x < textWidth + 6; x++) copyPixel(band, clean, y, out, start + leftCap + x, y);
      for (let x = 0; x <= rightCap; x++) copyPixel(band, last + 3 + x, y, out, start + leftCap + textWidth + 6 + x, y);
    }
    let pen = start + leftCap + 3;
    for (const glyph of letters) {
      for (let y = 0; y < glyph.image.height; y++) for (let x = 0; x < glyph.image.width; x++) if (glyph.image.data[(y * glyph.image.width + x) * 4 + 3]) copyPixel(glyph.image, x, y, out, pen - glyph.x + x, y);
      pen += glyph.width + 3;
    }
    return out;
  });
}

export async function scrapePokemonJumpAssets(): Promise<number> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  let written = 0;
  const write = async (name: string, image: RgbaImage) => {
    await writeFileAtomic(path.join(OUT, name), await encodePng(image));
    written++;
  };
  const palette = async (file: string) => parseJascPalette(await source.read(DIR + file));
  /** Um BG: tiles do png, o tilemap .bin e a paleta carregada a partir do slot. */
  const layer = async (name: string, slot: number, widthTiles: number, heightTiles: number) => {
    const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(DIR + name + ".png")));
    const banks = await palette(name + ".pal");
    const tilemap = new Uint8Array(await source.readBinary(DIR + name + ".bin"));
    return renderTilemap({ tiles, tilemap, widthTiles, heightTiles, palettes: (bank) => banks[bank - slot] ?? banks[0] });
  };

  await write("scenery.png", crop(await layer("bg", 0, 32, 32), 0, 0, 240, 160));
  const venusaurs = await layer("venusaur", 3, 32, 64);
  for (const [state, name] of ["neutral", "down", "up"].entries()) await write("venusaur-" + name + ".png", crop(venusaurs, 0, state * 160, 240, 160));
  const bonuses = await layer("bonuses", 1, 64, 64);
  // ShowBonus: X = (id / 2) * 256, Y = (id % 2) * 256 - 40 (o BG dá a volta): a faixa fica 40 linhas abaixo do topo
  const bands = [0, 1, 2, 3].map((id) => crop(bonuses, Math.floor(id / 2) * 256, (id % 2) * 256, 240, 40));
  for (const [id, band] of localizeBonuses(bands).entries()) await write("bonus-" + id + ".png", band);

  const [down] = await palette("pal1.pal");
  const [up] = await palette("pal2.pal");
  for (let vine = 1; vine <= 4; vine++) {
    const sheet = decodeIndexedPng(await source.readBinary(DIR + "vine" + vine + ".png"));
    await write("vine" + vine + "-down.png", renderSprite(sheet, down as Palette));
    await write("vine" + vine + "-up.png", renderSprite(sheet, up as Palette));
  }
  await write("star.png", renderSprite(decodeIndexedPng(await source.readBinary(DIR + "star.png")), down as Palette));
  await write("digits.png", renderSprite(decodeIndexedPng(await source.readBinary("graphics/misc/minigame_digits.png"))));
  console.log("Pokémon Jump: " + written + " imagens -> assets/pokemon-jump");
  return written;
}
