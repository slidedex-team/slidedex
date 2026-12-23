import { fillBackdrop, HoennArea, layer, put, rectMap, renderSprite, rgb, sheet, tilesToImage, type Palette, type Rgb } from "./kit.js";

const CONTEST = "graphics/contest/";
const RESULTS = CONTEST + "results_screen/";
const FRAMES = "graphics/picture_frame/";
const CATEGORIES = ["cool", "beauty", "cute", "smart", "tough"] as const;
const RANKS = ["normal", "super", "hyper", "master"] as const;
const CONTESTANTS = 4;
/** As cores 6 e 7 de cada caixa: o olho do juiz, que brilha até RGB(31, 31, 18) em quem começou uma combinação. */
const EYE = [6, 7];

/** A tela das apresentações (contest.c). */
async function scrapeAppeals(area: HoennArea): Promise<{ audience: Palette; applause: Rgb }> {
  const own = async (file: string) => (await area.pal(file))[0]!;
  const interfaceTiles = await area.tiles(CONTEST + "interface.png");
  const audience = await area.tiles(CONTEST + "audience.png");
  const banks = await area.pal(CONTEST + "interface.png");
  // BG3: a plateia usa os tiles que vêm depois dos da interface; no segundo quadro a metade de baixo da folha vira a de cima
  const seats = await area.bin(CONTEST + "audience.bin");
  const crowd = (tiles: Uint8Array[], palettes: Palette[]) => fillBackdrop(layer([...interfaceTiles, ...tiles], seats, palettes), [0, 0, 0]);
  const cheering = [...audience.slice(128, 256), ...audience.slice(128, 256)];
  await area.write("audience.png", crowd(audience, banks));
  await area.write("audience-cheer.png", crowd(cheering, banks));

  // BG2: a tela de cima e a da escolha do golpe (as 10 primeiras linhas dela são as da tela de cima)
  const map = await area.bin(CONTEST + "interface.bin");
  const top = map.slice(0, 32 * 32 * 2);
  const choose = new Uint8Array(32 * 32 * 2);
  choose.set(map.subarray(0, 32 * 10 * 2));
  choose.set(map.subarray(32 * 30 * 2, 32 * 40 * 2), 32 * 10 * 2);
  // DrawContestantWindows: a caixa da vez leva a paleta 5 + competidor
  for (let who = 0; who < CONTESTANTS; who++) {
    const tinted = banks.map((bank, slot) => (slot >= 5 && slot < 9 ? banks[5 + who]! : bank));
    const seen = tinted.map((bank, slot) => (slot >= 5 && slot < 9 ? bank.map((color, i) => (EYE.includes(i) ? rgb(31, 31, 18) : color)) : bank));
    await area.write("interface-" + who + ".png", layer(interfaceTiles, top, tinted));
    await area.write("interface-" + who + "-eye.png", layer(interfaceTiles, top, seen));
    // GetAppealHeartTileOffset: o coração vermelho e o preto
    await area.write("hearts-" + who + ".png", sheet(interfaceTiles, banks[5 + who]!, [0x12, 0x14], 1, 1));
  }
  await area.write("choose.png", layer(interfaceTiles, choose, banks));
  await area.write("star.png", sheet(interfaceTiles, banks[2]!, [0x34], 1, 1));
  const pair = (first: number) => [first, first + 1, first + 16, first + 17];
  // STAT_SYMBOL_CIRCLE, WAVE, X e SWIRL
  await area.write("status.png", renderSprite(tilesToImage(interfaceTiles, [0x80, 0x84, 0x86, 0x88].flatMap(pair), 2), banks[9]!));
  await area.write("move-hearts.png", sheet(interfaceTiles, banks[5]!, [0x12, 0x35, 0x14, 0x36], 1, 1));
  await area.write("categories.png", renderSprite(tilesToImage(interfaceTiles, [0x40, 0x45, 0x4a, 0x6a, 0x8a].flatMap((first) => [0, 1, 2, 3, 4, 16, 17, 18, 19, 20].map((i) => first + i)), 5), banks[4]!));
  await area.write("cursor.png", renderSprite(tilesToImage(interfaceTiles, [55, 56, 57, 58], 2), banks[0]!));
  await area.write("curtain.png", layer(interfaceTiles, await area.bin(CONTEST + "curtain.bin"), banks));

  await area.write("judge.png", renderSprite(await area.png(CONTEST + "judge.png")));
  await area.write("judge-symbols.png", renderSprite(await area.png(CONTEST + "judge_symbols.png")));
  const symbols = await own(CONTEST + "judge_symbols.png");
  await area.write("slider-heart.png", sheet(await area.tiles(CONTEST + "slider_heart.png"), symbols, [0], 1, 1));
  const pal = await own(CONTEST + "nextturn.png");
  await area.write("next-turn.png", sheet(await area.tiles(CONTEST + "nextturn.png"), pal, [0], 8, 8));
  await area.write("next-turn-numbers.png", sheet(await area.tiles(CONTEST + "nextturn_numbers.png", CONTEST + "nextturn_random.png"), pal, [0, 1, 2, 3, 4], 1, 1));
  await area.write("applause.png", sheet(await area.tiles(CONTEST + "applause.png"), pal, [0], 32, 8));
  // cada marca do medidor é uma coluna de dois tiles: vazia e cheia
  await area.write("applause-meter.png", sheet(await area.tiles(CONTEST + "applause_meter.png"), pal, [0, 2], 2, 1));
  // FldEff_HeartIcon: na paleta 2 dos bonecos do mapa
  await area.write("heart.png", sheet(await area.tiles("graphics/field_effects/pics/emotion_heart.png"), await own("graphics/object_events/palettes/npc_1.pal"), [0], 4, 2));
  // a paleta 1 do fundo (a plateia muda as cores 1 e 10, e os golpes mudam todas) e a cor que pisca no medidor cheio
  return { audience: banks[1]!, applause: pal[8]! };
}

/** A tela de resultado (contest_util.c). */
async function scrapeResults(area: HoennArea): Promise<{ results: Palette; window: Palette }> {
  const tiles = await area.tiles(RESULTS + "tiles.png");
  const banks = await area.pal(RESULTS + "tiles.png");
  const board = await area.bin(RESULTS + "interface.bin");
  const words = async (name: string) => area.bin(RESULTS + "title_" + name + ".bin");
  await area.write("results-bg.png", fillBackdrop(layer(tiles, await area.bin(RESULTS + "bg.bin"), banks, { view: { width: 256, height: 256 } }), [0, 0, 0]));
  for (const [category, name] of CATEGORIES.entries()) {
    // a faixa de cima na paleta da categoria
    const tint = (map: Uint8Array): Uint8Array => {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 32; x++) put(map, x, y, ((map[(y * 32 + x) * 2]! | (map[(y * 32 + x) * 2 + 1]! << 8)) & 0xfff) | (category << 12));
      return map;
    };
    await area.write("results-" + name + ".png", layer(tiles, tint(new Uint8Array(board)), banks));
    for (const rank of RANKS) {
      const title = new Uint8Array(board);
      rectMap(await words(rank), 10, 2, 5, 1, title);
      rectMap(await words(name), 5, 2, 15, 1, title);
      rectMap(await area.bin(RESULTS + "title.bin"), 6, 2, 20, 1, title);
      await area.write("results-title-" + name + "-" + rank + ".png", layer(tiles, tint(title), banks, { view: { height: 32 } }));
    }
    const link = new Uint8Array(board);
    rectMap(await words("link"), 5, 2, 5, 1, link);
    rectMap(await words(name), 5, 2, 10, 1, link);
    rectMap(await area.bin(RESULTS + "title.bin"), 6, 2, 15, 1, link);
    await area.write("results-title-" + name + "-link.png", layer(tiles, tint(link), banks, { view: { height: 32 } }));
  }
  // Task_StartHighlightWinnersBox: as três linhas do vencedor na paleta 9, com a cor 1 no fim do brilho
  const glow = banks[9]!.map((color, i) => (i === 1 ? rgb(13, 28, 27) : color));
  const lit = new Uint8Array(board);
  for (let y = 4; y < 16; y++) for (let x = 0; x < 32; x++) put(lit, x, y, ((lit[(y * 32 + x) * 2]! | (lit[(y * 32 + x) * 2 + 1]! << 8)) & 0xfff) | (9 << 12));
  await area.write("results-lit.png", layer(tiles, lit, banks.map((bank, slot) => (slot === 9 ? glow : bank))));
  // estrela vazia, cheia e já contada; coração vazio, cheio, já contado, preto e preto já contado
  const marks = (palette: Palette) => sheet(tiles, palette, [0xb2, 0xb4, 0xb3, 0xa2, 0xa4, 0xa3, 0xa6, 0xa5], 1, 1);
  await area.write("results-marks.png", marks(banks[6]!));
  // Task_FlashStarsAndHearts: as cores 8, 11 e 14 no fim do brilho
  const flash = new Map([[8, rgb(31, 31, 31)], [11, rgb(30, 22, 11)], [14, rgb(30, 29, 29)]]);
  await area.write("results-marks-lit.png", marks(banks[6]!.map((color, i) => flash.get(i) ?? color)));
  for (const [suffix, palette] of [["", banks[5]!], ["-lit", glow]] as const) {
    await area.write("results-bar" + suffix + ".png", sheet(tiles, palette, [0x4c, 0x4d, 0x4e, 0x4f, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f], 1, 1));
    await area.write("results-places" + suffix + ".png", renderSprite(tilesToImage(tiles, [0, 1, 2, 3].flatMap((place) => [0x43, 0x44, 0x53, 0x54].map((tile) => tile + place * 2)), 2), palette));
  }
  await area.write("results-banner.png", layer(tiles, await area.bin(RESULTS + "winner_banner.bin"), banks));
  // a caixa que desliza é de sprites, com a paleta de sMiscBlank_Pal
  const window = (await area.pal("graphics/interface/blank.pal"))[0]!;
  await area.write("results-window.png", sheet(await area.tiles(RESULTS + "text_window.png"), window, [0, 1, 2, 3, 4, 5, 6, 7], 1, 1));
  await area.write("confetti.png", renderSprite(await area.png("graphics/misc/confetti.png")));
  return { results: (await area.pal(RESULTS + "text_window.pal"))[0]!, window };
}

/** As molduras dos quadros (contest_painting.c). */
async function scrapeFrames(area: HoennArea): Promise<void> {
  const banks = await area.pal(FRAMES + "bg.pal");
  const black: Rgb = [0, 0, 0];
  const lobby = await area.tiles(FRAMES + "lobby.png");
  await area.write("frame-hall.png", fillBackdrop(layer(lobby, await area.bin(FRAMES + "lobby_map.bin"), banks), black));
  for (const name of CATEGORIES) {
    const tiles = await area.tiles(FRAMES + name + ".png");
    const map = await area.bin(FRAMES + name + "_map.bin");
    await area.write("frame-" + name + ".png", fillBackdrop(layer(tiles, map, banks), black));
    // LoadContestPaintingFrame para o artista: só a moldura, num fundo liso
    const plain = new Uint8Array(32 * 32 * 2);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 32; x++) put(plain, x, y, 0x1015);
    for (let y = 2; y < 12; y++) for (let x = 6; x < 24; x++) put(plain, x, y, map[(y * 32 + x) * 2]! | (map[(y * 32 + x) * 2 + 1]! << 8));
    for (let x = 7; x < 23; x++) put(plain, x, 2, map[(2 * 32 + 7) * 2]! | (map[(2 * 32 + 7) * 2 + 1]! << 8));
    await area.write("artist-" + name + ".png", fillBackdrop(layer(tiles, plain, banks), black));
  }
}

export async function scrapeContestArt(area: HoennArea): Promise<void> {
  const colors = await scrapeAppeals(area);
  const results = await scrapeResults(area);
  await scrapeFrames(area);
  const text = (await area.pal(CONTEST + "text.pal"))[0]!;
  // sPointillismPoints: coluna, linha, delta, tipo da cor e se desce para a esquerda
  const points = [...(await area.text("src/data/pointillism_points.h")).matchAll(/^\s*PT\(\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(TRUE|FALSE)\)/gm)].map(([, x, y, delta, color, left]) => [Number(x), Number(y), Number(delta), Number(color), left === "TRUE" ? 1 : 0]);
  await area.manifest({ ...colors, text, ...results, points });
}
