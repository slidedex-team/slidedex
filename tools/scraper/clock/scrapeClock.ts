import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "../battle/assetWriter.js";
import { DECOMP_COMMITS } from "../battle/scrapeBattleAssets.js";
import { crop, decodeIndexedPng, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type Rgb } from "../battle/gba.js";
import { DecompSource } from "../decomp/source.js";

/** Relógio de parede do Emerald (wallclock.c): fundo BG3 + ponteiros (sprites afins) + indicador AM/PM. */
export interface ClockAssetManifest {
  generatedAt: string;
  source: { repo: "pokeemerald"; commit: string };
  /** BG3 com o índice 0 transparente: os indicadores AM/PM (prioridade 3) ficam atrás dele. */
  background: Record<"start" | "view", Record<"male" | "female", string>>;
  /** Cor 0 da paleta 0 (backdrop). */
  backdrop: Record<"male" | "female", Rgb>;
  minuteHand: string;
  hourHand: string;
  am: string;
  pm: string;
  /** sClockHandCoords: deslocamento (x2, y2) do ponteiro por ângulo em graus. */
  handCoords: [number, number][];
  /** gSineDegreeTable (Q4.12) de 0 a 179 graus, usado por Sin2/Cos2. */
  sineDegreeTable: number[];
  /** sTextPrompt_Pal (paleta 12 do rótulo CONFIRM/CANCEL). */
  textPromptPalette: Rgb[];
}

const FILES = {
  tiles: "graphics/wallclock/clock.png",
  start: "graphics/wallclock/clock_start.bin",
  view: "graphics/wallclock/clock_view.bin",
  male: "graphics/wallclock/male.pal",
  female: "graphics/wallclock/female.pal",
  hand: "graphics/wallclock/hand.png",
  textPrompt: "graphics/wallclock/text_prompt.pal",
  source: "src/wallclock.c",
  trig: "src/trig.c",
} as const;

function parseHandCoords(source: string): [number, number][] {
  const block = /sClockHandCoords\[\]\[2\]\s*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1];
  if (!block) throw new Error("sClockHandCoords não encontrado em wallclock.c");
  const number = (text: string) => (text.startsWith("-") ? -1 : 1) * Number.parseInt(text.replace("-", ""));
  const coords = [...block.matchAll(/\{\s*(-?(?:0x[0-9a-fA-F]+|\d+))\s*,\s*(-?(?:0x[0-9a-fA-F]+|\d+))\s*\}/g)].map((match) => [number(match[1]!), number(match[2]!)] as [number, number]);
  if (coords.length !== 360) throw new Error(`sClockHandCoords com ${coords.length} entradas (esperado 360)`);
  return coords;
}

function parseSineTable(source: string): number[] {
  const block = /gSineDegreeTable\[\]\s*=\s*\{([\s\S]*?)\n\};/.exec(source)?.[1];
  if (!block) throw new Error("gSineDegreeTable não encontrado em trig.c");
  const values = [...block.matchAll(/Q_4_12\((-?[\d.]+)\)/g)].map((match) => Math.trunc(Number(match[1]) * 4096));
  if (values.length !== 180) throw new Error(`gSineDegreeTable com ${values.length} entradas (esperado 180)`);
  return values;
}

export async function scrapeClockAssets(): Promise<ClockAssetManifest> {
  const commit = DECOMP_COMMITS.pokeemerald;
  const source = await DecompSource.open("pokeemerald", path.join(paths.cache, "decomp"), commit);
  const writer = new AssetWriter(path.join(paths.root, "assets", "clock"));
  const tiles = sliceTiles(decodeIndexedPng(await source.readBinary(FILES.tiles)));
  const palettes = { male: parseJascPalette(await source.read(FILES.male))[0]!, female: parseJascPalette(await source.read(FILES.female))[0]! };

  const background = { start: {}, view: {} } as ClockAssetManifest["background"];
  for (const screen of ["start", "view"] as const) {
    const tilemap = await source.readBinary(FILES[screen]);
    for (const gender of ["male", "female"] as const) {
      const palette = palettes[gender];
      const image = renderTilemap({ tiles, tilemap, widthTiles: 32, heightTiles: 20, palettes: (slot) => (slot === 0 ? palette : undefined) });
      background[screen][gender] = await writer.write(`background-${screen}-${gender}.png`, crop(image, 0, 0, 240, 160));
    }
  }

  // hand.png 64x144 em 1D: tiles 0-63 = ponteiro dos minutos, 64-127 = horas, 128-131 = AM, 132-135 = PM (16x16 = 2x2 tiles).
  const hand = decodeIndexedPng(await source.readBinary(FILES.hand));
  const handTiles = sliceTiles(hand);
  const range = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);
  const spritePalette = palettes.male;
  const sprite = (indices: number[], columns: number) => renderSprite(tilesToImage(handTiles, indices, columns), spritePalette);
  const manifest: ClockAssetManifest = {
    generatedAt: new Date().toISOString(),
    source: { repo: "pokeemerald", commit: source.commit },
    background,
    backdrop: { male: palettes.male[0]!, female: palettes.female[0]! },
    minuteHand: await writer.write("minute-hand.png", sprite(range(0, 64), 8)),
    hourHand: await writer.write("hour-hand.png", sprite(range(64, 64), 8)),
    am: await writer.write("am.png", sprite(range(128, 4), 2)),
    pm: await writer.write("pm.png", sprite(range(132, 4), 2)),
    handCoords: parseHandCoords(await source.read(FILES.source)),
    sineDegreeTable: parseSineTable(await source.read(FILES.trig)),
    textPromptPalette: parseJascPalette(await source.read(FILES.textPrompt))[0]!,
  };
  await writeFileAtomic(path.join(paths.generatedData, "clock-assets.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Relógio: ${writer.files.length} imagens -> assets/clock, manifesto data/generated/clock-assets.json`);
  return manifest;
}

if (process.argv[1]?.endsWith("scrapeClock.ts")) await scrapeClockAssets();
