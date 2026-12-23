import { banks, fillBackdrop, HoennArea, layer, put, renderSprite, sheet, sprite, type Palette, type RgbaImage } from "./kit.js";

/** LoadCreditsSceneGraphics: os fundos, a paleta deles, a da grama, os sprites que passam no meio e as cores que piscam (CycleSceneryPalette). */
const DIR = "graphics/intro/scene_2/";
const SCENES: Record<string, { art: string; palette: string; grass: string; passing: string; passingPalette: string; glitter?: [number, number]; lights?: true }> = {
  "ocean-morning": { art: "clouds_bg", palette: "clouds_bg.pal", grass: "grass.png", passing: "clouds", passingPalette: "clouds.png", glitter: [9, 10] },
  "ocean-sunset": { art: "clouds_bg", palette: "clouds_bg_sunset.pal", grass: "grass_sunset.pal", passing: "clouds", passingPalette: "clouds_sunset.pal", glitter: [9, 10] },
  forest: { art: "trees", palette: "trees_sunset.pal", grass: "grass_sunset.pal", passing: "trees_small", passingPalette: "trees_sunset.pal" },
  city: { art: "houses", palette: "houses.pal", grass: "grass_night.pal", passing: "house_silhouette", passingPalette: "house_silhouette.png", lights: true },
};
/** Os quadros de cada folha: [primeiro tile, tiles, tiles por linha]. */
const PASSING: Record<string, [number, number, number][]> = {
  clouds: [[0, 16, 4], [16, 4, 2], [20, 2, 2], [22, 2, 2]],
  trees_small: [[0, 16, 4], [16, 8, 2], [24, 8, 2]],
  house_silhouette: [[0, 16, 4]],
};
const FULL = { width: 256, height: 256 };
const THE_END = { T: [3, 7], H: [7, 7], E: [11, 7], E2: [16, 7], N: [20, 7], D: [24, 7] } as const;

/** BLDALPHA_BLEND(16, 7): a camada de cima inteira mais 7/16 da de baixo. */
function addBlend(top: RgbaImage, bottom: RgbaImage): RgbaImage {
  const out = { ...bottom, data: Uint8Array.from(bottom.data) } as unknown as RgbaImage;
  for (let i = 0; i < out.data.length; i += 4) {
    if (!top.data[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const value = Math.min(31, (top.data[i + c]! >> 3) + (((bottom.data[i + c]! >> 3) * 7) >> 4));
      out.data[i + c] = (value << 3) | (value >> 2);
    }
  }
  return out;
}

const with5 = (palette: Palette, changes: Record<number, [number, number, number]>): Palette =>
  palette.map((color, i) => (changes[i] ? (changes[i].map((c) => (c << 3) | (c >> 2)) as [number, number, number]) : color));

/**
 * O fim do jogo do Emerald: o Hall da Fama (hall_of_fame.c), o diploma (diploma.c) e os créditos (credits.c e
 * intro_credits_graphics.c).
 */
export async function scrapeHoennEnding(): Promise<void> {
  const area = await HoennArea.open("ending");

  // LoadHofBgs: BG1 com o tile 1 nas linhas 0-1 e 14-19 e BG3 todo com o tile 2
  const hof = await area.tiles("graphics/misc/japanese_hof.png");
  const hofPalette = await area.pal("graphics/misc/japanese_hof.png");
  const [bands, back] = [new Uint8Array(32 * 32 * 2), new Uint8Array(32 * 32 * 2)];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      put(back, x, y, 2);
      if (y < 2 || (y >= 14 && y < 20)) put(bands, x, y, 1);
    }
  }
  const plain = fillBackdrop(layer(hof, back, hofPalette), hofPalette[0]![0]!);
  await area.write("hof-plain.png", plain);
  await area.write("hof.png", addBlend(layer(hof, bands, hofPalette), plain));
  await area.write("confetti.png", renderSprite(await area.png("graphics/misc/confetti.png"), (await area.pal("graphics/misc/confetti.png"))[0]!));

  const diploma = [(await area.pal("graphics/diploma/national.pal"))[0]!, (await area.pal("graphics/diploma/hoenn.pal"))[0]!];
  const diplomaTiles = await area.tiles("graphics/diploma/tiles.png");
  const diplomaMap = await area.bin("graphics/diploma/tilemap.bin");
  for (const [name, x] of [["hoenn", 0], ["national", 256]] as const) {
    await area.write("diploma-" + name + ".png", fillBackdrop(layer(diplomaTiles, diplomaMap, diploma, { widthTiles: 64, heightTiles: 32, view: { x, width: 240 } }), diploma[0]![0]!));
  }

  const grassTiles = await area.tiles(DIR + "grass.png");
  const grassMap = await area.bin(DIR + "grass_map.bin");
  for (const [name, scene] of Object.entries(SCENES)) {
    const tiles = await area.tiles(DIR + scene.art + ".png");
    const map = await area.bin(DIR + scene.art + "_map.bin");
    const palettes = await area.pal(DIR + scene.palette);
    const first = palettes[0]!;
    const variants = scene.glitter
      ? [first, first.map((color, i) => (i === scene.glitter![0] ? first[scene.glitter![1]]! : i === scene.glitter![1] ? first[scene.glitter![0]]! : color))]
      : scene.lights
        ? [with5(first, { 12: [28, 24, 0], 13: [7, 9, 15] }), with5(first, { 12: [7, 9, 15], 13: [21, 20, 0] })]
        : [first, first];
    for (const [index, variant] of variants.entries()) {
      const slots = [variant, ...palettes.slice(1)];
      await area.write(name + "-far-" + index + ".png", fillBackdrop(layer(tiles, map.subarray(0, 2048), slots, { view: FULL }), first[0]!));
      await area.write(name + "-near-" + index + ".png", layer(tiles, map.subarray(2048), slots, { view: FULL }));
    }
    const grass = (await area.pal(DIR + scene.grass))[0]!;
    await area.write(name + "-grass.png", layer(grassTiles, grassMap, (slot) => (slot === 15 ? grass : undefined), { view: FULL }));
    const passing = await area.tiles(DIR + scene.passing + ".png");
    const passingPalette = (await area.pal(DIR + scene.passingPalette))[0]!;
    for (const [index, [at, count, columns]] of PASSING[scene.passing]!.entries()) await area.write(name + "-passing-" + index + ".png", sprite(passing, passingPalette, at, count, columns));
  }
  const bicycle = await area.tiles(DIR + "bicycle.png");
  for (const who of ["brendan", "may"]) {
    const palette = (await area.pal(DIR + who + "_credits.png"))[0]!;
    const rider = await area.tiles(DIR + who + "_credits.png");
    await area.write(who + ".png", sheet(rider, palette, [0, 64, 128, 192, 256, 320, 384], 64, 8));
    await area.write(who + "-bicycle.png", sheet(bicycle, palette, [0, 32, 64, 96], 32, 8));
  }

  // Task_LoadShowMons: a grama da tela do inicial, 32 pixels mais acima
  const field = banks((await area.png("graphics/starter_choose/tiles.png")).palette);
  await area.write("mons.png", layer(await area.tiles("graphics/starter_choose/tiles.png"), await area.bin("graphics/starter_choose/birch_grass.bin"), field, { view: { y: 32, height: 160 } }));

  // DrawTheEnd: cada letra tem 3x5 tiles
  const source = await area.text("src/credits.c");
  const end = await area.tiles("graphics/credits/the_end_copyright.png");
  const letters = new Uint8Array(32 * 32 * 2);
  for (let i = 0; i < 32 * 32; i++) put(letters, i % 32, i >> 5, 1);
  for (const [letter, [left, top]] of Object.entries(THE_END)) {
    const body = new RegExp("sTheEnd_LetterMap_" + letter[0] + "\\[\\] =\\s*\\{([^}]*)\\}").exec(source)?.[1];
    if (!body) throw new Error("credits.c sem a letra " + letter);
    body
      .split(",")
      .map((cell) => cell.trim())
      .filter(Boolean)
      .map(Number)
      .forEach((cell, i) => put(letters, left + (i % 3), top + Math.floor(i / 3), cell === 0xff ? 1 : ((cell & 0x3f) + 80) | (cell & 0x80 ? 1 << 11 : 0) | (cell & 0x40 ? 1 << 10 : 0)));
  }
  const endPalette = await area.pal("graphics/intro/copyright.png");
  await area.write("the-end.png", fillBackdrop(layer(end, letters, endPalette), endPalette[0]![0]!));

  const topBar = (await area.pal("graphics/interface/hof_pc_topbar.pal"))[0]!;
  const credits = (await area.pal("graphics/credits/credits.pal"))[0]!;
  await area.manifest({
    topBar: { bg: topBar[15], fg: topBar[1], shadow: topBar[2] },
    credits: { title: { fg: credits[3], shadow: credits[4] }, name: { fg: credits[1], shadow: credits[2] } },
    pages: creditsPages(await area.text("src/data/credits.h")),
  });
}

/** sCreditsEntryPointerTable: as 5 linhas de cada página, com os títulos marcados. */
function creditsPages(source: string): { text: string; title?: true }[][] {
  const texts = new Map([...source.matchAll(/sCreditsText_(\w+)\[\]\s*=\s*_\("([^"]*)"\)/g)].map((m) => [m[1]!, m[2]!]));
  const entries = new Map([...source.matchAll(/sCreditsEntry_(\w+)\s*=\s*\{\s*\d+,\s*(TRUE|FALSE),\s*sCreditsText_(\w+)\s*\}/g)].map((m) => [m[1]!, { text: texts.get(m[3]!)!, ...(m[2] === "TRUE" ? { title: true as const } : {}) }]));
  const table = source.slice(source.indexOf("sCreditsEntryPointerTable"));
  return [...table.matchAll(/\[PAGE_\w+\]\s*=\s*\{([^}]*)\}/g)].map((page) =>
    page[1]!
      .split(",")
      .map((cell) => cell.trim())
      .filter(Boolean)
      .map((cell) => (cell === "_" ? { text: "" } : entries.get(cell.replace("&sCreditsEntry_", ""))!)),
  );
}
