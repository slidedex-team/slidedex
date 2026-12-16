import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { encodePng } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { composite, crop, decodeIndexedPng, renderSprite, renderTilemap, sliceTiles, type Palette, type RgbaImage } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";
import { FAME_CHECKER_PERSONS } from "../../../src/modules/campaign/fameChecker.js";

export interface FameCheckerPersonData {
  key: (typeof FAME_CHECKER_PERSONS)[number];
  name: string;
  quote: string;
  /** Os 6 fatos: a pergunta (o título azul), o texto e de onde ele veio (lugar e quem/o quê). */
  facts: { label: string; question: string; text: string; location: string; object: string; icon: string }[];
}

/** data/text/fame_checker.inc: rótulo -> texto (sem as cores, fontes e o $ do fim; \n e \p continuam). */
export function parseFameCheckerTexts(source: string): Record<string, string> {
  const texts: Record<string, string> = {};
  let label: string | undefined;
  for (const line of source.split(/\r?\n/)) {
    const head = /^(\w+)::/.exec(line);
    if (head) {
      label = head[1]!;
      texts[label] = "";
      continue;
    }
    const body = /^\s*\.string "(.*)"\s*$/.exec(line);
    if (body && label) texts[label] += body[1]!;
  }
  for (const key of Object.keys(texts)) texts[key] = texts[key]!.replace(/\{(COLOR|SHADOW|FONT_[A-Z_]+)[^}]*\}/g, "").replace(/\$$/, "");
  return texts;
}

/** Os valores de um array `static const ... nome[] = { ... };` do C, na ordem. */
function cArray(source: string, name: string): string[] {
  const start = source.indexOf(name + "[] = {");
  if (start < 0) throw new Error("Fame Checker: não achei " + name);
  const body = source.slice(start, source.indexOf("};", start));
  return [...body.slice(body.indexOf("{") + 1).replace(/\/\/[^\n]*/g, "").matchAll(/(?:\[\w+\]\s*=\s*)?([A-Z][A-Z0-9_]+)/g)].map((match) => match[1]!).filter((value) => !value.startsWith("FAMECHECKER_"));
}

const DIR = "graphics/fame_checker/";
const OUT = path.join(paths.assets, "fame-checker");

/**
 * As telas do Fame Checker (MainCB2_LoadFameChecker): BG3 (tilemap3) e BG2 (tilemap2) com as paletas de bg.gbapal; a
 * caixa do lugar (UpdateInfoBoxTilemap em 14,10: estado 4 fechada no BG1, estado 1 aberta para ler um fato) e o aparelho
 * do modo "escolher" (tilemap1 com a paleta 1, no BG1 rolado 240 pixels). Mais o "?" dos fatos que faltam, o cursor dos
 * ícones e os retratos: Oak, Daisy, Bill e Mr. Fuji têm desenho próprio; os outros usam a foto de treinador.
 */
async function scrapeFameCheckerAssets(source: DecompSource, picIds: string[]): Promise<number> {
  const bg = decodeIndexedPng(await source.readBinary(DIR + "bg.png"));
  const tiles = sliceTiles(bg);
  const banks: Palette[] = [];
  for (let i = 0; i < bg.palette.length; i += 16) banks.push(bg.palette.slice(i, i + 16));
  const layer = (map: Uint8Array, palette?: number) => renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[palette ?? slot] });
  const tilemap = async (n: number) => new Uint8Array(await source.readBinary(DIR + "tilemap" + n + ".bin"));
  /** FillBgTilemapBufferRect(bg, tile, x, y, w, h, paleta 1) dos estados de UpdateInfoBoxTilemap. */
  const box = (map: Uint8Array, rects: [number, number, number, number][]) => {
    const out = new Uint8Array(map);
    for (const [tile, x, y, w] of rects) {
      for (let dx = 0; dx < w; dx++) {
        const at = (y * 32 + x + dx) * 2;
        const entry = tile | (1 << 12);
        out[at] = entry & 0xff;
        out[at + 1] = entry >> 8;
      }
    }
    return out;
  };
  const STATE_1: [number, number, number, number][] = [[0x9b, 14, 10, 1], [0x9c, 15, 10, 11], [0x96, 26, 10, 1], [0x9d, 14, 11, 1], [0x00, 15, 11, 11], [0x90, 26, 11, 1], [0x9e, 14, 12, 1], [0x9f, 15, 12, 11], [0x99, 26, 12, 1]];
  const STATE_4: [number, number, number, number][] = [[0x83, 14, 10, 1], [0xa0, 15, 10, 10], [0x84, 25, 10, 1], [0x85, 26, 10, 1], [0x86, 14, 11, 1], [0xa2, 15, 11, 10], [0x87, 25, 11, 1], [0x88, 26, 11, 1], [0x83, 14, 12, 1], [0xa0, 15, 12, 10], [0x84, 25, 12, 1], [0x85, 26, 12, 1]];
  const empty = new Uint8Array(32 * 32 * 2);
  const base = composite(layer(await tilemap(3)), layer(await tilemap(2)));
  const screen = (top: RgbaImage) => crop(composite(base, top), 0, 0, 240, 160);
  let written = 0;
  const write = async (name: string, image: RgbaImage | Buffer) => {
    await writeFileAtomic(path.join(OUT, name), Buffer.isBuffer(image) ? image : await encodePng(image));
    written++;
  };
  await write("main.png", screen(layer(box(empty, STATE_4))));
  await write("reading.png", screen(layer(box(empty, STATE_1))));
  await write("pick.png", crop(composite(composite(layer(await tilemap(3)), layer(box(await tilemap(2), STATE_4))), layer(await tilemap(1), 1)), 0, 0, 240, 160));
  const sprite = async (file: string, region?: { x: number; y: number; width: number; height: number }) => renderSprite(decodeIndexedPng(await source.readBinary(DIR + file)), undefined, region);
  await write("question.png", await sprite("question_mark.png"));
  await write("cursor.png", await sprite("cursor.png", { x: 0, y: 0, width: 32, height: 32 }));
  await write("pokeball.png", await sprite("spinning_pokeball.png", { x: 0, y: 0, width: 32, height: 32 }));
  const own: Record<string, string> = { ProfOak: "prof_oak.png", Daisy: "daisy.png", Bill: "bill.png", MrFuji: "mr_fuji.png" };
  for (const [index, key] of FAME_CHECKER_PERSONS.entries()) {
    if (own[key]) {
      await write("persons/" + key + ".png", await sprite(own[key]));
      continue;
    }
    const front = picIds[index]!.replace(/^TRAINER_PIC_/, "").toLowerCase().replace(/_/g, "-");
    await write("persons/" + key + ".png", await readFile(path.join(paths.assets, "battle", "firered-leafgreen", "trainers", "front", front + ".png")));
  }
  return written;
}

/** O Fame Checker do FireRed (src/fame_checker.c): nomes, as falas de cada um, os 6 fatos com a origem e os gráficos. */
export async function scrapeFameChecker(): Promise<FameCheckerPersonData[]> {
  const source = await DecompSource.open("pokefirered", path.join(paths.cache, "decomp"), DECOMP_COMMITS.pokefirered);
  const texts = parseFameCheckerTexts(await source.read("data/text/fame_checker.inc"));
  const code = await source.read("src/fame_checker.c");
  const icons = cArray(code, "sFameCheckerArrayNpcGraphicsIds");
  const pics = cArray(code, "sFameCheckerTrainerPicIdxs");
  if (icons.length !== FAME_CHECKER_PERSONS.length * 6 || pics.length !== FAME_CHECKER_PERSONS.length) throw new Error("Fame Checker: " + icons.length + " ícones e " + pics.length + " fotos");
  const persons = FAME_CHECKER_PERSONS.map((key, person) => ({
    key,
    name: texts["gFameCheckerPersonName_" + key] ?? key,
    quote: texts["gFameCheckerPersonQuote_" + key] ?? "",
    facts: [0, 1, 2, 3, 4, 5].map((index) => {
      const label = "gFameCheckerFlavorText_" + key + index;
      const [question = "", ...rest] = (texts[label] ?? "").split("\\p");
      return { label, question, text: rest.join("\\p"), location: texts["gFameCheckerFlavorTextOriginLocation_" + key + index] ?? "", object: texts["gFameCheckerFlavorTextOriginObjectName_" + key + index] ?? "", icon: icons[person * 6 + index]! };
    }),
  }));
  await writeFileAtomic(path.join(paths.generatedData, "fame-checker.json"), JSON.stringify(persons, null, 2) + "\n");
  const images = await scrapeFameCheckerAssets(source, pics);
  console.log("Fame Checker: " + persons.length + " pessoas, " + persons.reduce((sum, person) => sum + person.facts.length, 0) + " fatos -> data/generated/fame-checker.json; " + images + " imagens -> assets/fame-checker");
  return persons;
}
