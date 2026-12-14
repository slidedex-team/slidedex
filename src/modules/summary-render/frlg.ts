import { measureText } from "../battle-render/font.js";
import { rightAlign } from "../battle-render/healthbox.js";
import type { Rgb, RgbaImage } from "../battle-render/image.js";
import type { SummaryFrlgAssetsRef } from "./assets.js";
import {
  ailment,
  ballImage,
  blitToWindow,
  clampInt,
  genderSymbol,
  image,
  leadingZeros,
  leftAlign,
  memoOrigin,
  monFlipped,
  monIcon,
  monPic,
  print,
  sheetFrame,
  tokens,
  wrapText,
  type SummaryContext,
  type SummaryMove,
} from "./common.js";
import { composeScreen, createWindow, fillMapRect, readTilemap, type Bg, type Obj, type TextWindow } from "./vram.js";

// pokefirered src/pokemon_summary_screen.c. Páginas: PSS_PAGE_INFO, PSS_PAGE_SKILLS, PSS_PAGE_MOVES e
// PSS_PAGE_MOVES_INFO (aqui "move-detail", modo PSS_MODE_NORMAL).
type FrlgPage = "info" | "skills" | "moves" | "move-detail";

// sLevelNickTextColors e sPrintMoveTextColors ({fundo, texto, sombra}).
const LEVEL_NICK_COLORS = [
  [0, 14, 10],
  [0, 1, 2],
  [0, 9, 8],
  [0, 5, 4],
] as const;
const MOVE_TEXT_COLORS = [
  [0, 7, 8],
  [0, 1, 2],
  [0, 3, 4],
  [0, 5, 6],
] as const;

// sWindowTemplates_Permanent_Bg1/Bg2 (paleta 7) e sWindowTemplates_Info/Skills/Moves (BG0, paletas 6 e 8).
const WINDOWS = {
  pageName: [0, 0, 13, 2],
  controls: [19, 0, 11, 2],
  levelNick: [0, 2, 15, 2],
  info: { rightPane: [15, 2, 15, 12], memo: [1, 14, 28, 6] },
  skills: { rightPane: [20, 2, 10, 14], expLabels: [6, 12, 14, 4], ability: [1, 16, 29, 4] },
  moves: { rightPane: [20, 2, 10, 18], bottom: [0, 7, 15, 13], typeIcons: [15, 2, 5, 18], monTypes: [6, 4, 9, 2] },
} as const;

const window = (rect: readonly [number, number, number, number]): TextWindow => createWindow(rect[0], rect[1], rect[2], rect[3]);

// PokeSum_DrawPageProgressTiles: tiles PAGE_PROGRESS_BASE_TILE_NUM (345) + n na BG3, colunas 13-18 das linhas 0-1.
const PAGE_PROGRESS_BASE_TILE_NUM = 345;
const PAGE_PROGRESS: Record<FrlgPage, [number, number][]> = {
  info: [
    [17, 33],
    [16, 32],
    [18, 34],
    [20, 36],
    [18, 34],
    [21, 37],
  ],
  skills: [
    [49, 65],
    [1, 19],
    [17, 33],
    [16, 32],
    [18, 34],
    [21, 37],
  ],
  moves: [
    [49, 65],
    [1, 19],
    [49, 65],
    [1, 19],
    [17, 33],
    [48, 64],
  ],
  "move-detail": [
    [49, 65],
    [1, 19],
    [49, 65],
    [1, 19],
    [50, 66],
    [48, 64],
  ],
};

// PokeSum_UpdateWin1ActiveFlag: nas páginas INFO/SKILLS/MOVES a WIN1 (x 2-240, y 32-135) é a única área com OBJ.
const WIN1 = { x: 2, y: 32, width: 238, height: 103 };

// GetMoveNamePrinterYpos / GetMovePpPrinterYpos.
const moveNameY = (i: number) => i * 28 + 5;
const movePpY = (i: number) => i * 28 + 16;

/** PokeSum_PrintMoveName: cor do PP pelo quanto sobra (0 = cheio, 1 = metade, 2 = um quarto, 3 = zerado). */
export function frlgPpColor(current: number, max: number): number {
  if (current === max) return 0;
  if (current === 0) return 3;
  if (max === 3) return current === 2 ? 2 : current === 1 ? 1 : 0;
  if (max === 2) return current === 1 ? 1 : 0;
  if (current <= Math.floor(max / 4)) return 2;
  if (current <= Math.floor(max / 2)) return 1;
  return 0;
}

/** GetHPBarLevel (com GetScaledHPFraction em 48 pixels): 3 verde, 2 amarelo, 1 vermelho, 0 vazio; HP cheio = 4. */
function hpBarLevel(hp: number, maxHp: number): number {
  if (hp === maxHp) return 4;
  let fill = Math.trunc((hp * 48) / maxHp);
  if (fill === 0 && hp > 0) fill = 1;
  if (fill > 24) return 3;
  if (fill > 9) return 2;
  if (fill > 0) return 1;
  return 0;
}

/** UpdateHpBarObjs: animação (quadro) dos 9 sprites 8x8 da barra de HP e a paleta (verde/amarela/vermelha). */
export function frlgHpBarFrames(hp: number, maxHp: number): { frames: number[]; color: "green" | "yellow" | "red" } {
  const level = hpBarLevel(hp, maxHp);
  const color = level === 2 ? "yellow" : level === 1 ? "red" : "green";
  const frames = new Array<number>(9).fill(8);
  if (hp !== maxHp) {
    const pointsPerTile = Math.trunc((maxHp * 4) / 6);
    let total = hp * 4;
    let whole = 0;
    while (pointsPerTile > 0 && total > pointsPerTile) {
      total -= pointsPerTile;
      whole++;
    }
    whole += 2;
    for (let i = 2; i < whole; i++) frames[i] = 8;
    frames[whole] = pointsPerTile > 0 ? Math.trunc((total * 6) / pointsPerTile) : 0;
    for (let i = whole + 1; i < 8; i++) frames[i] = 0;
  }
  frames[0] = 9;
  frames[1] = 10;
  frames[8] = 11;
  return { frames, color };
}

/** UpdateExpBarObjs: quadros dos 11 sprites 8x8 da barra de EXP (8 de preenchimento, 8 pontos cada). */
export function frlgExpBarFrames(exp: { current: number; levelStart: number; nextLevel: number | null }, level: number): number[] {
  const frames = new Array<number>(11).fill(0);
  if (level < 100 && exp.nextLevel !== null) {
    const totalToNext = exp.nextLevel - exp.levelStart;
    const current = clampInt(exp.current - exp.levelStart, 0, totalToNext);
    const pointsPerTile = Math.trunc((totalToNext * 4) / 8);
    let total = current * 4;
    let whole = 0;
    while (pointsPerTile > 0 && total > pointsPerTile) {
      total -= pointsPerTile;
      whole++;
    }
    whole += 2;
    for (let i = 2; i < whole; i++) frames[i] = 8;
    if (whole >= 10) frames[9] = 7;
    frames[whole] = pointsPerTile > 0 ? Math.trunc((total * 8) / pointsPerTile) : 0;
    for (let i = whole + 1; i < 10; i++) frames[i] = 0;
  }
  frames[0] = 9;
  frames[1] = 10;
  frames[10] = 11;
  return frames;
}

interface FrlgContext {
  ctx: SummaryContext;
  set: SummaryFrlgAssetsRef;
  page: FrlgPage;
  cursor: number;
}

function textPalette(f: FrlgContext, bank: "6" | "7" | "8"): Rgb[] {
  return f.set.textPalettes[bank];
}

/** PokeSum_PrintControlsString: FONT_SMALL alinhado à direita em 0x54, com os ícones do teclado (DrawKeypadIcon). */
async function printControls(f: FrlgContext, target: TextWindow, text: string): Promise<void> {
  const { ctx, set } = f;
  const parts = text.split(/(\{(?:A_BUTTON|DPAD_LEFT|DPAD_RIGHT|DPAD_UPDOWN|DPAD_LEFTRIGHT)\})/).filter(Boolean);
  const icon = (part: string) => {
    const key = { "{A_BUTTON}": "aButton", "{DPAD_LEFT}": "dpadLeft", "{DPAD_RIGHT}": "dpadRight", "{DPAD_UPDOWN}": "dpadUpDown", "{DPAD_LEFTRIGHT}": "dpadLeftRight" }[part];
    return key ? set.keypadIcons[key as keyof SummaryFrlgAssetsRef["keypadIcons"]] : undefined;
  };
  const width = parts.reduce((sum, part) => sum + (icon(part)?.width ?? measureText(tokens(ctx, part), ctx.fonts.faces, "small")), 0);
  let x = 0x54 - width;
  for (const part of parts) {
    const keypad = icon(part);
    if (keypad) {
      blitToWindow(target, await image(ctx, keypad.file), x, 0);
      x += keypad.width;
    } else {
      x += print(target, ctx, part, x, 0, { palette: textPalette(f, "7"), colors: LEVEL_NICK_COLORS[1], font: "small" }).width;
    }
  }
}

async function headerWindows(f: FrlgContext): Promise<TextWindow[]> {
  const { ctx, page } = f;
  const { text, mon } = ctx;
  const palette = textPalette(f, "7");
  const pageName = window(WINDOWS.pageName);
  const controls = window(WINDOWS.controls);
  const levelNick = window(WINDOWS.levelNick);

  // PokeSum_PrintPageHeaderText: gText_PokeSum_PageName_* em (4, 1) e os controles da página.
  const names: Record<FrlgPage, string> = { info: text.pageInfo, skills: text.pageSkills, moves: text.pageMoves, "move-detail": text.pageMoves };
  const control: Record<FrlgPage, string> = {
    info: text.controlsPageCancel,
    skills: text.controlsPage,
    moves: text.controlsPageDetail,
    "move-detail": text.controlsPickSwitch,
  };
  print(pageName, ctx, names[page], 4, 1, { palette, colors: LEVEL_NICK_COLORS[1] });

  // PrintMonLevelNickOnWindow2: nível (fora da PSS_PAGE_MOVES_INFO), apelido em 40 e gênero em 105.
  if (page !== "move-detail") print(levelNick, ctx, "{LV_2}" + leftAlign(mon.level, 3), 4, 2, { palette, colors: LEVEL_NICK_COLORS[1] });
  print(levelNick, ctx, mon.nickname ?? mon.speciesName, 40, 2, { palette, colors: LEVEL_NICK_COLORS[1] });
  const symbol = genderSymbol(mon);
  if (symbol) print(levelNick, ctx, symbol, 105, 2, { palette, colors: symbol === "♀" ? LEVEL_NICK_COLORS[3] : LEVEL_NICK_COLORS[2] });

  await printControls(f, controls, control[page]);
  return [pageName, controls, levelNick];
}

async function typeIcon(f: FrlgContext, type: string): Promise<RgbaImage | undefined> {
  const file = f.set.typeIcons[type];
  return file ? image(f.ctx, file) : undefined;
}

/** PokeSum_PrintMonTypeIcons: tipo 1 e, se diferente, tipo 2 (BlitMenuInfoIcon). */
async function blitMonTypes(f: FrlgContext, target: TextWindow, x1: number, x2: number, y: number): Promise<void> {
  const [first, second] = f.ctx.mon.types;
  const a = first ? await typeIcon(f, first) : undefined;
  if (a) blitToWindow(target, a, x1, y);
  const b = second && second !== first ? await typeIcon(f, second) : undefined;
  if (b) blitToWindow(target, b, x2, y);
}

async function infoWindows(f: FrlgContext): Promise<TextWindow[]> {
  const { ctx } = f;
  const { mon, text } = ctx;
  const palette = textPalette(f, "6");
  const colors = LEVEL_NICK_COLORS[0];
  const pane = window(WINDOWS.info.rightPane);
  const memo = window(WINDOWS.info.memo);

  // PrintInfoPage + BufferMonInfo: espécie, nº da Pokédex (3 dígitos), OT, ID (16 bits baixos, 5 dígitos) e item.
  print(pane, ctx, mon.speciesName, 47, 19, { palette, colors });
  print(pane, ctx, mon.species > 0 ? leadingZeros(mon.species, 3) : "???", 47, 5, { palette, colors });
  print(pane, ctx, mon.otName, 47, 49, { palette, colors });
  print(pane, ctx, leadingZeros(mon.otId & 0xffff, 5), 47, 64, { palette, colors });
  print(pane, ctx, mon.heldItem?.name ?? text.noItem, 47, 79, { palette, colors });
  await blitMonTypes(f, pane, 47, 83, 35);

  // PokeSum_PrintTrainerMemo_Mon_HeldByOT: metLevel 0 vira 5.
  const parts = text.memo({ nature: mon.nature, level: mon.metLevel || 5, location: mon.metLocation ?? null, origin: memoOrigin(mon) });
  print(memo, ctx, parts.map((part) => part.text).join(""), 0, 3, { palette, colors });
  return [pane, memo];
}

// GetNumberRightAlign63/27: alinhamento por 6 px por caractere (StringLength), não pela largura real.
const alignRight = (width: number, value: string) => width - value.length * 6;

function skillsWindows(f: FrlgContext): TextWindow[] {
  const { ctx } = f;
  const { mon, text } = ctx;
  const palette = textPalette(f, "6");
  const colors = LEVEL_NICK_COLORS[0];
  const pane = window(WINDOWS.skills.rightPane);
  const expLabels = window(WINDOWS.skills.expLabels);
  const ability = window(WINDOWS.skills.ability);

  // BufferMonSkills + PrintSkillsPage.
  const hp = leftAlign(mon.hp, 3) + "/" + leftAlign(mon.maxHp, 3);
  print(pane, ctx, hp, 14 + alignRight(63, hp), 4, { palette, colors });
  const stats = [mon.stats.attack, mon.stats.defense, mon.stats.spAttack, mon.stats.spDefense, mon.stats.speed];
  stats.forEach((value, i) => {
    const str = leftAlign(value, 3);
    print(pane, ctx, str, 50 + alignRight(27, str), 22 + i * 13, { palette, colors });
  });
  const exp = leftAlign(mon.exp.current, 7);
  const toNext = leftAlign(mon.level < 100 && mon.exp.nextLevel !== null ? mon.exp.nextLevel - mon.exp.current : 0, 7);
  print(pane, ctx, exp, 15 + alignRight(63, exp), 87, { palette, colors });
  print(pane, ctx, toNext, 15 + alignRight(63, toNext), 100, { palette, colors });

  // PokeSum_PrintExpPoints_NextLv e PokeSum_PrintAbilityNameAndDesc.
  print(expLabels, ctx, text.expPoints, 26, 7, { palette, colors });
  print(expLabels, ctx, text.nextLv, 26, 20, { palette, colors });
  print(ability, ctx, mon.ability.name, 66, 1, { palette, colors });
  print(ability, ctx, wrapText(ctx, mon.ability.description, ability.width * 8 - 2, 1), 2, 15, { palette, colors });
  return [pane, expLabels, ability];
}

function moveSlots(f: FrlgContext): (SummaryMove | null)[] {
  return [0, 1, 2, 3].map((i) => f.ctx.mon.moves[i] ?? null);
}

async function movesWindows(f: FrlgContext): Promise<TextWindow[]> {
  const { ctx, page, cursor } = f;
  const { text } = ctx;
  const palette = textPalette(f, "8");
  const pane = window(WINDOWS.moves.rightPane);
  const typeIcons = window(WINDOWS.moves.typeIcons);
  const windows = [pane, typeIcons];

  // PokeSum_PrintMoveName: nome em (3, y), "{PP}" em 36, PP atual alinhado em 46, "/" em 58 e o máximo em 64.
  const moves = moveSlots(f);
  for (const [i, move] of moves.entries()) {
    if (!move) {
      print(pane, ctx, "-", 3, moveNameY(i), { palette, colors: MOVE_TEXT_COLORS[0] });
      print(pane, ctx, "{PP}", 36, movePpY(i), { palette, colors: MOVE_TEXT_COLORS[0] });
      // curPp = 0xff: x = (46 + 0xff) & 0xff (u8) = 45.
      print(pane, ctx, "--", (46 + 0xff) & 0xff, movePpY(i), { palette, colors: MOVE_TEXT_COLORS[0] });
      continue;
    }
    const colors = MOVE_TEXT_COLORS[frlgPpColor(move.pp, move.maxPp)]!;
    const current = leftAlign(move.pp, 3);
    const max = leftAlign(move.maxPp, 3);
    print(pane, ctx, move.name, 3, moveNameY(i), { palette, colors: MOVE_TEXT_COLORS[0] });
    print(pane, ctx, "{PP}", 36, movePpY(i), { palette, colors });
    print(pane, ctx, current, 46 + alignRight(12, current), movePpY(i), { palette, colors });
    print(pane, ctx, "/", 58, movePpY(i), { palette, colors });
    print(pane, ctx, max, 64 + alignRight(12, max), movePpY(i), { palette, colors });

    // PokeSum_DrawMoveTypeIcons: BlitMenuInfoIcon(type + 1) em (3, y do nome).
    const icon = await typeIcon(f, move.type);
    if (icon) blitToWindow(typeIcons, icon, 3, moveNameY(i));
  }

  if (page === "move-detail") {
    // PrintMovesPage: fora do PSS_MODE_SELECT_MOVE o 5º item é gFameCheckerText_Cancel.
    print(pane, ctx, text.cancel, 3, moveNameY(4), { palette, colors: MOVE_TEXT_COLORS[0] });

    // PokeSum_PrintSelectedMoveStats: poder e precisão (RIGHT_ALIGN 3, "---") e descrição do golpe do cursor.
    const bottom = window(WINDOWS.moves.bottom);
    const monTypes = window(WINDOWS.moves.monTypes);
    const move = cursor < 4 ? moves[cursor] : null;
    const pane6 = textPalette(f, "6");
    if (move) {
      const power = move.power === null || move.power <= 1 ? "---" : rightAlign(move.power, 3, "firered-leafgreen");
      const accuracy = !move.accuracy ? "---" : rightAlign(move.accuracy, 3, "firered-leafgreen");
      print(bottom, ctx, power, 57, 1, { palette: pane6, colors: LEVEL_NICK_COLORS[0] });
      print(bottom, ctx, accuracy, 57, 15, { palette: pane6, colors: LEVEL_NICK_COLORS[0] });
      print(bottom, ctx, wrapText(ctx, move.description, bottom.width * 8 - 7, 4), 7, 42, { palette: pane6, colors: LEVEL_NICK_COLORS[0] });
    } else if (cursor < 4) {
      print(bottom, ctx, "---", 57, 1, { palette: pane6, colors: LEVEL_NICK_COLORS[0] });
      print(bottom, ctx, "---", 57, 15, { palette: pane6, colors: LEVEL_NICK_COLORS[0] });
    }
    await blitMonTypes(f, monTypes, 0, 36, 3);
    windows.push(bottom, monTypes);
  }
  return windows;
}

async function sprites(f: FrlgContext): Promise<Obj[]> {
  const { ctx, set, page, cursor } = f;
  const { mon } = ctx;
  const objs: Obj[] = [];
  const detail = page === "move-detail";
  const clip = detail ? undefined : WIN1;
  const flipped = monFlipped(ctx);

  if (detail) {
    // PokeSum_CreateMonIconSprite: CreateMonIcon em (24, 32), espelhado como a foto.
    const icon = await monIcon(ctx);
    if (icon) objs.push({ image: icon, x: 8, y: 16, priority: 1, hFlip: flipped });
    // CreateMoveSelectionCursorObjs: metades vermelhas 64x32 em x = 64 * (i % 2) + 152, y = cursor * 28 + 34.
    const y = cursor * 28 + 34 - 16;
    objs.push({ image: await image(ctx, set.moveCursor.left.red), x: 152 - 32, y, priority: 0 });
    objs.push({ image: await image(ctx, set.moveCursor.right.red), x: 216 - 32, y, priority: 0 });
  } else {
    // PokeSum_CreateMonPicSprite: CreateMonPicSprite em (60, 65), 64x64.
    const pic = await monPic(ctx);
    if (pic) objs.push({ image: pic, x: 60 - 32, y: 65 - 32, priority: 0, hFlip: flipped, clip });
    // CreateBallIconObj (106, 88) e PokeSum_CreateMonMarkingsSprite (20, 91), escondido sem marcações.
    objs.push({ image: await ballImage(ctx), x: 106 - 8, y: 88 - 8, priority: 0, clip });
    const markings = clampInt(mon.markings ?? 0, 0, 15);
    if (markings) objs.push({ image: await sheetFrame(ctx, set.markings, markings), x: 20 - 16, y: 91 - 4, priority: 0, clip });
    // ShowPokerusIconObjIfHasOrHadPokerus: rostinho de curado em (114, 92).
    if (mon.pokerus === "cured") objs.push({ image: await image(ctx, set.pokerusCured), x: 114 - 4, y: 92 - 4, priority: 0, clip });
  }

  // ShowOrHideStatusIcon: (16, 38), ou (16, 45) na PSS_PAGE_MOVES_INFO.
  const status = ailment(mon, true);
  if (status) objs.push({ image: await sheetFrame(ctx, set.statusIcons, status - 1), x: 0, y: (detail ? 45 : 38) - 4, priority: 0, clip });

  // HideShowShinyStar: (106, 40), ou (8, 24) na PSS_PAGE_MOVES_INFO.
  if (mon.shiny) objs.push({ image: await image(ctx, set.shinyStar), x: (detail ? 8 : 106) - 4, y: (detail ? 24 : 40) - 4, priority: 0, clip });

  if (page === "skills") {
    // CreateHpBarObjs (x = 172 + 8i, y = 36) e CreateExpBarObjs (x = 156 + 8i, y = 132), sprites 8x8.
    const hp = frlgHpBarFrames(mon.hp, mon.maxHp);
    for (const [i, frame] of hp.frames.entries()) objs.push({ image: await sheetFrame(ctx, set.hpBar[hp.color], frame), x: 172 + 8 * i - 4, y: 32, priority: 0, clip });
    for (const [i, frame] of frlgExpBarFrames(mon.exp, mon.level).entries()) {
      objs.push({ image: await sheetFrame(ctx, set.expBar, frame), x: 156 + 8 * i - 4, y: 128, priority: 0, clip });
    }
  }
  return objs;
}

export async function composeFrlg(ctx: SummaryContext): Promise<RgbaImage> {
  const set = ctx.assets.frlg();
  const requested = ctx.input.page;
  const page: FrlgPage = requested === "contest-moves" ? "moves" : requested === "contest-detail" ? "move-detail" : requested;
  const f: FrlgContext = { ctx, set, page, cursor: clampInt(ctx.input.moveCursor ?? 0, 0, 4) };

  // PokeSum_HandleLoadBgGfx: bancos 0-4 do gSummaryScreen_Bg_Pal (shiny: 6 e 5 nos slots 0 e 1) e 6-8 de texto.
  const palettes: Rgb[][] = set.bgPalettes.slice(0, 5).map((bank) => [...bank]);
  if (ctx.mon.shiny) {
    palettes[0] = set.bgPalettes[6]!;
    palettes[1] = set.bgPalettes[5]!;
  }
  palettes[6] = set.textPalettes["6"];
  palettes[7] = set.textPalettes["7"];
  palettes[8] = set.textPalettes["8"];

  const map = async (file: string) => readTilemap(await ctx.assets.binary(file));
  const empty = () => new Uint16Array(32 * 32);

  // BG3 (prioridade 3): sBgTilemap_MovesInfoPage + PokeSum_DrawPageProgressTiles.
  const bg3 = await map(set.tilemaps.bgMovesInfoPage);
  PAGE_PROGRESS[page].forEach(([top, bottom], i) => {
    fillMapRect(bg3, PAGE_PROGRESS_BASE_TILE_NUM + top, 13 + i, 0, 1, 1);
    fillMapRect(bg3, PAGE_PROGRESS_BASE_TILE_NUM + bottom, 13 + i, 1, 1, 1);
  });

  // BG2 (prioridade 1, skillsPageBgNum) e BG1 (prioridade 2, infoAndMovesPageBgNum) como ficam ao fim da troca de página.
  const tilemaps = set.tilemaps;
  const bg2Map = page === "info" ? await map(tilemaps.pageInfo) : page === "skills" ? empty() : await map(tilemaps.pageMoves);
  const bg1Map = page === "info" || page === "skills" ? await map(tilemaps.pageSkills) : page === "move-detail" ? await map(tilemaps.pageMovesInfo) : empty();

  const bg0Windows = page === "info" ? await infoWindows(f) : page === "skills" ? skillsWindows(f) : await movesWindows(f);
  const bgs: Bg[] = [
    { map: null, priority: 0, palettes, windows: bg0Windows },
    { map: bg1Map, priority: 2, palettes, windows: [] },
    { map: bg2Map, priority: 1, palettes, windows: await headerWindows(f) },
    { map: bg3, priority: 3, palettes, windows: [] },
  ];
  const tiles = await ctx.assets.tileset(set.tiles);
  return composeScreen(tiles, palettes[0]![0]!, bgs, await sprites(f));
}
