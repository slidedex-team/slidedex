import { rightAlign } from "../battle-render/healthbox.js";
import type { Rgb, RgbaImage } from "../battle-render/image.js";
import { ppState } from "../battle-render/layout.js";
import type { SummaryEmeraldAssetsRef } from "./assets.js";
import {
  ailment,
  ballImage,
  blitToWindow,
  centerAlignX,
  clampInt,
  EGG_PIC,
  genderSymbol,
  image,
  leadingZeros,
  leftAlign,
  memoOrigin,
  monFlipped,
  monPic,
  print,
  rightAlignX,
  sheetFrame,
  textWidth,
  wrapText,
  type SummaryContestCategory,
  type SummaryContext,
  type SummaryMove,
} from "./common.js";
import { CONTEST_EFFECT_TEXT, type SummaryMemoPart } from "./labels.js";
import { relabelEmerald, translateTypeIcon } from "./ptLabels.js";
import { composeScreen, copyToMap, createWindow, fillMapRect, readTilemap, setMapPalette, type Bg, type Obj, type TextWindow } from "./vram.js";

// pokeemerald src/pokemon_summary_screen.c. Páginas PSS_PAGE_INFO, SKILLS, BATTLE_MOVES e CONTEST_MOVES; os
// detalhes ("move-detail" / "contest-detail") são o estado depois do A (SwitchToMoveSelection, sem golpe novo).
type EmeraldPage = "info" | "skills" | "moves" | "move-detail" | "contest-moves" | "contest-detail";

// sTextColors ({fundo, texto, sombra}), índice = colorId de PrintTextOnWindow.
const TEXT_COLORS = [
  [0, 1, 2],
  [0, 3, 4],
  [0, 5, 6],
  [0, 7, 8],
  [0, 9, 10],
  [0, 11, 12],
  [0, 13, 14],
  [0, 7, 8],
  [13, 15, 14],
  [0, 1, 2],
  [0, 3, 4],
  [0, 5, 6],
  [0, 7, 8],
] as const;

// sMemoNatureTextColor = {COLOR LIGHT_RED}{SHADOW GREEN}; o resto volta a {COLOR WHITE}{SHADOW DARK_GRAY}.
const MEMO_HIGHLIGHT = [0, 5, 6] as const;

// sSummaryTemplate (rótulos), sPageInfoTemplate, sPageSkillsTemplate e sPageMovesTemplate: [left, top, width, height, paleta].
const W = {
  title: [0, 0, 11, 2, 6],
  prompt: [22, 0, 8, 2, 7],
  infoType: [11, 6, 18, 2, 6],
  statsLeftLabels: [10, 7, 6, 6, 6],
  statsRightLabels: [22, 7, 5, 6, 6],
  expLabels: [10, 14, 11, 4, 6],
  statusLabel: [0, 18, 6, 2, 6],
  powerAcc: [1, 15, 9, 4, 6],
  appealJam: [1, 15, 5, 4, 6],
  dexNumber: [1, 2, 4, 2, 7],
  nickname: [1, 12, 9, 2, 6],
  species: [1, 14, 9, 4, 6],
  originalTrainer: [11, 4, 11, 2, 6],
  id: [22, 4, 7, 2, 6],
  ability: [11, 9, 18, 4, 6],
  memo: [11, 14, 18, 6, 6],
  heldItem: [10, 4, 10, 2, 6],
  ribbons: [20, 4, 10, 2, 6],
  statsLeft: [16, 7, 6, 6, 6],
  statsRight: [27, 7, 3, 6, 6],
  exp: [24, 14, 6, 4, 6],
  moveNames: [15, 4, 9, 10, 6],
  movePp: [24, 4, 6, 10, 8],
  moveDescription: [10, 15, 20, 4, 6],
} as const satisfies Record<string, readonly [number, number, number, number, number]>;

type WindowKey = keyof typeof W;

// DrawContestMoveHearts: TILE_FILLED_APPEAL_HEART, TILE_EMPTY_APPEAL_HEART, TILE_FILLED_JAM_HEART, TILE_EMPTY_JAM_HEART.
const HEARTS = { appealFilled: 0x103a, appealEmpty: 0x1039, jamFilled: 0x103c, jamEmpty: 0x103d };
const MAX_CONTEST_MOVE_HEARTS = 8;

const PAGE_INDEX: Record<EmeraldPage, number> = { info: 0, skills: 1, moves: 2, "move-detail": 2, "contest-moves": 3, "contest-detail": 3 };
const PSS_PAGE_COUNT = 4;

interface EmeraldContext {
  ctx: SummaryContext;
  set: SummaryEmeraldAssetsRef;
  page: EmeraldPage;
  detail: boolean;
  contest: boolean;
  cursor: number;
  palettes: Rgb[][];
  windows: TextWindow[];
}

function open(e: EmeraldContext, key: WindowKey): { window: TextWindow; palette: Rgb[] } {
  const [left, top, width, height, palette] = W[key];
  const window = createWindow(left, top, width, height);
  e.windows.push(window);
  return { window, palette: e.palettes[palette]! };
}

/** PrintTextOnWindow: FONT_NORMAL, cores sTextColors[colorId]. */
function text(e: EmeraldContext, key: WindowKey, str: string, x: number, y: number, colorId: number): void {
  const existing = e.windows.find((window) => window.left === W[key][0] && window.top === W[key][1] && window.width === W[key][2]);
  const target = existing ?? open(e, key).window;
  print(target, e.ctx, str, x, y, { palette: e.palettes[W[key][4]]!, colors: TEXT_COLORS[colorId]! });
}

/** Memo com trechos coloridos ({DYNAMIC 0}/{DYNAMIC 1} de BufferMonTrainerMemo), quebra de linha a cada 16 px. */
function printMemo(e: EmeraldContext, parts: SummaryMemoPart[]): void {
  const { window, palette } = open(e, "memo");
  let x = 0;
  let y = 1;
  for (const part of parts) {
    part.text.split("\n").forEach((line, i) => {
      if (i > 0) {
        x = 0;
        y += e.ctx.fonts.faces.normal!.maxLetterHeight;
      }
      if (line) x += print(window, e.ctx, line, x, y, { palette, colors: part.highlight ? MEMO_HIGHLIGHT : TEXT_COLORS[0] }).width;
    });
  }
}

function moveSlots(e: EmeraldContext): (SummaryMove | null)[] {
  return [0, 1, 2, 3].map((i) => e.ctx.mon.moves[i] ?? null);
}

/** gContestMoves/gContestEffects do manifesto, com o que vier em move.contest por cima. */
export function contestData(set: SummaryEmeraldAssetsRef, move: SummaryMove): { category: SummaryContestCategory | null; appeal: number; jam: number; description: string } {
  const base = move.id ? set.contestMoves[move.id] : undefined;
  const effect = base ? set.contestEffects[base.effect] : undefined;
  return {
    category: move.contest?.category ?? ((base?.category as SummaryContestCategory | undefined) ?? null),
    appeal: move.contest?.appeal ?? effect?.appeal ?? 0,
    jam: move.contest?.jam ?? effect?.jam ?? 0,
    description: move.contest?.description ?? (base ? CONTEST_EFFECT_TEXT[base.effect] : undefined) ?? effect?.description ?? "",
  };
}

function headerAndPortrait(e: EmeraldContext): Promise<void> {
  const { ctx, page, detail } = e;
  const { mon } = ctx;
  const labels = ctx.text;

  // PrintPageNamesAndStats / PutPageWindowTilemaps: título da página em (2, 1).
  const titles: Record<EmeraldPage, string> = {
    info: labels.pageInfo,
    skills: labels.pageSkills,
    moves: labels.pageMoves,
    "move-detail": labels.pageMoves,
    "contest-moves": labels.pageContestMoves,
    "contest-detail": labels.pageContestMoves,
  };
  text(e, "title", titles[page], 2, 1, 1);

  // PrintEggInfo: só o apelido, sem número, espécie, nível nem gênero.
  if (mon.egg) {
    text(e, "nickname", mon.nickname ?? mon.speciesName, 0, 1, 1);
    return Promise.resolve();
  }

  // PrintNotEggInfo: "{NO}{CLEAR 1}" + nº com 3 dígitos (cor 7 se shiny), apelido, "/" + espécie, nível e gênero.
  const dexNumber = mon.dexNumber === undefined ? mon.species : mon.dexNumber;
  if (dexNumber) text(e, "dexNumber", "{NO}{CLEAR 1}" + leadingZeros(dexNumber, 3), 0, 1, mon.shiny ? 7 : 1);
  text(e, "nickname", mon.nickname ?? mon.speciesName, 0, 1, 1);
  if (!detail) {
    // SwitchToMoveSelection: ClearWindowTilemap(PSS_LABEL_WINDOW_PORTRAIT_SPECIES).
    text(e, "species", "/" + mon.speciesName, 0, 1, 1);
    text(e, "species", "{LV}" + leftAlign(mon.level, 3), 24, 17, 1);
    const symbol = genderSymbol(mon);
    if (symbol) text(e, "species", symbol, 57, 17, symbol === "♀" ? 4 : 3);
    if (ailment(mon, true)) text(e, "statusLabel", labels.status, 2, 1, 1);
  }

  // sem a janela do botão A do GBA: no Discord são os botões da mensagem
  return Promise.resolve();
}

/** PrintEggOTName, PrintEggOTID, PrintEggState e PrintEggMemo: quem é o treinador fica em segredo ("?????"). */
function eggPage(e: EmeraldContext, egg: NonNullable<SummaryContext["mon"]["egg"]>): void {
  const { ctx } = e;
  const labels = ctx.text;
  const marks = "?????";
  text(e, "infoType", labels.typeSlash, 0, 1, 0);
  text(e, "originalTrainer", labels.otSlash + marks, 0, 1, 1);
  const id = "{ID}{NO}" + marks;
  text(e, "id", id, rightAlignX(ctx, id, 56), 1, 1);
  const hatch = egg.cycles <= 5 ? 3 : egg.cycles <= 10 ? 2 : egg.cycles <= 40 ? 1 : 0;
  text(e, "ability", wrapText(ctx, labels.eggHatch[hatch]!.replace(/\n/g, " "), W.ability[2] * 8, 2), 0, 1, 0);
  text(e, "memo", wrapText(ctx, labels.eggOrigin[egg.origin].replace(/\n/g, " "), W.memo[2] * 8, 3), 0, 1, 0);
}

function infoPage(e: EmeraldContext): void {
  const { ctx } = e;
  const { mon } = ctx;
  const labels = ctx.text;
  if (mon.egg) return eggPage(e, mon.egg);
  text(e, "infoType", labels.typeSlash, 0, 1, 0);

  // PrintMonOTName: cor 5 (OT menino) ou 6 (menina) depois de "OT/".
  text(e, "originalTrainer", labels.otSlash, 0, 1, 1);
  text(e, "originalTrainer", mon.otName, textWidth(ctx, labels.otSlash), 1, mon.otGender === "female" ? 6 : 5);

  // PrintMonOTID: "{ID}{NO}" + 5 dígitos alinhado à direita em 56.
  const id = "{ID}{NO}" + leadingZeros(mon.otId & 0xffff, 5);
  text(e, "id", id, rightAlignX(ctx, id, 56), 1, 1);

  text(e, "ability", mon.ability.name, 0, 1, 1);
  text(e, "ability", wrapText(ctx, mon.ability.description, W.ability[2] * 8, 1), 0, 17, 0);

  // BufferMonTrainerMemo: metLevel 0 vira EGG_HATCH_LEVEL (5).
  printMemo(e, ctx.text.memo({ nature: mon.nature, level: mon.metLevel || 5, location: mon.metLocation ?? null, origin: memoOrigin(mon) }));
}

function skillsPage(e: EmeraldContext): void {
  const { ctx } = e;
  const { mon } = ctx;
  const labels = ctx.text;

  // PrintPageNamesAndStats: rótulos centralizados (6 + centro em 42 / 2 + centro em 36), linhas em 1, 17 e 33.
  for (const [i, label] of [labels.hp, labels.attack, labels.defense].entries()) text(e, "statsLeftLabels", label, 6 + centerAlignX(ctx, label, 42), 1 + 16 * i, 1);
  for (const [i, label] of [labels.spAtk, labels.spDef, labels.speed].entries()) text(e, "statsRightLabels", label, 2 + centerAlignX(ctx, label, 36), 1 + 16 * i, 1);
  text(e, "expLabels", labels.expPoints, 6, 1, 1);
  text(e, "expLabels", labels.nextLv, 6, 17, 1);

  // PrintHeldItemName / PrintRibbonCount: centralizados em 72 e 70, +6.
  const item = mon.heldItem?.name ?? labels.noItem;
  text(e, "heldItem", item, centerAlignX(ctx, item, 72) + 6, 1, 0);
  const ribbons = mon.ribbons ? labels.ribbons(rightAlign(clampInt(mon.ribbons, 0, 99), 2, "emerald")) : labels.noRibbons;
  text(e, "ribbons", ribbons, centerAlignX(ctx, ribbons, 70) + 6, 1, 0);

  // BufferLeftColumnStats (sStatsLeftColumnLayout: HP RIGHT_ALIGN 3, ataque e defesa RIGHT_ALIGN 7) e a coluna direita.
  const r = (value: number, digits: number) => rightAlign(clampInt(value, 0, 10 ** digits - 1), digits, "emerald");
  text(e, "statsLeft", r(mon.hp, 3) + "/" + r(mon.maxHp, 3) + "\n" + r(mon.stats.attack, 7) + "\n" + r(mon.stats.defense, 7), 4, 1, 0);
  text(e, "statsRight", r(mon.stats.spAttack, 3) + "\n" + r(mon.stats.spDefense, 3) + "\n" + r(mon.stats.speed, 3), 2, 1, 0);

  // PrintExpPointsNextLevel: RIGHT_ALIGN 7 e 6, alinhados à direita em 42 (+2).
  const exp = r(mon.exp.current, 7);
  const toNext = r(mon.level < 100 && mon.exp.nextLevel !== null ? mon.exp.nextLevel - mon.exp.current : 0, 6);
  text(e, "exp", exp, rightAlignX(ctx, exp, 42) + 2, 1, 0);
  text(e, "exp", toNext, rightAlignX(ctx, toNext, 42) + 2, 17, 0);
}

function movesPage(e: EmeraldContext): void {
  const { ctx, detail, contest, cursor, set } = e;
  const labels = ctx.text;
  const moves = moveSlots(e);

  // PrintMoveNameAndPP: nome em (0, 16i + 1) e "{PP}cur/max" (RIGHT_ALIGN 2) alinhado em 44 na janela de PP.
  for (const [i, move] of moves.entries()) {
    if (!move) {
      text(e, "moveNames", "-", 0, i * 16 + 1, 1);
      text(e, "movePp", "--", centerAlignX(ctx, "--", 44), i * 16 + 1, 12);
      continue;
    }
    text(e, "moveNames", move.name, 0, i * 16 + 1, 1);
    const pp = "{PP}" + rightAlign(clampInt(move.pp, 0, 99), 2, "emerald") + "/" + rightAlign(clampInt(move.maxPp, 0, 99), 2, "emerald");
    text(e, "movePp", pp, rightAlignX(ctx, pp, 44), i * 16 + 1, ppState(move.pp, move.maxPp) + 9);
  }
  if (!detail) return;

  // PrintMoveDetails do golpe sob o cursor; o CANCEL de PrintNewMoveDetailsOrCancelText fica de fora (é o botão Voltar).
  const move = cursor < 4 ? moves[cursor] : null;
  if (contest) {
    text(e, "appealJam", labels.appeal, 0, 1, 1);
    text(e, "appealJam", labels.jam, 0, 17, 1);
    if (move) text(e, "moveDescription", wrapText(ctx, contestData(set, move).description, W.moveDescription[2] * 8 - 6, 2), 6, 1, 0);
  } else {
    text(e, "powerAcc", labels.power, 0, 1, 1);
    text(e, "powerAcc", labels.accuracy, 0, 17, 1);
    if (move) {
      // PrintMovePowerAndAccuracy: RIGHT_ALIGN 3 em x = 53, "---" para poder < 2 ou precisão 0.
      const power = move.power === null || move.power < 2 ? "---" : rightAlign(move.power, 3, "emerald");
      const accuracy = !move.accuracy ? "---" : rightAlign(move.accuracy, 3, "emerald");
      text(e, "powerAcc", power, 53, 1, 0);
      text(e, "powerAcc", accuracy, 53, 17, 0);
      text(e, "moveDescription", wrapText(ctx, move.description, W.moveDescription[2] * 8 - 6, 2), 6, 1, 0);
    }
  }
}

async function buildBgs(e: EmeraldContext): Promise<Bg[]> {
  const { ctx, set, page, detail, contest, cursor } = e;
  const { mon } = ctx;
  const map = async (file: string) => readTilemap(await ctx.assets.binary(file));

  // LimitEggSummaryPageDisplay: com o ovo o BG3 anda 256 pixels e mostra o gSummaryPage_InfoEgg_Tilemap.
  if (mon.egg) {
    return [
      { map: null, priority: 0, palettes: e.palettes, windows: e.windows },
      { map: null, priority: 1, palettes: e.palettes, windows: [] },
      { map: null, priority: 2, palettes: e.palettes, windows: [] },
      { map: await map(set.tilemaps.pageInfoEgg), priority: 3, palettes: e.palettes, windows: [] },
    ];
  }

  // BG3 = bgTilemapBuffers[PSS_PAGE_INFO][0] (gSummaryPage_Info_Tilemap), fundo de todas as páginas.
  const bg3 = await map(set.tilemaps.pageInfo);
  // SetMonPicBackgroundPalette: paleta 5 atrás do Pokémon shiny.
  setMapPalette(bg3, 1, 4, 8, 8, mon.shiny ? 5 : 0);
  // DrawPagination (CopyToBgTilemapBufferRect_ChangePalette com paleta 16: mantém paleta/flip do destino).
  const current = PAGE_INDEX[page];
  for (let i = 0; i < PSS_PAGE_COUNT; i++) {
    let top: [number, number];
    let bottom: [number, number];
    if (i < current) [top, bottom] = [[0x46, 0x47], [0x56, 0x57]];
    else if (i === current) [top, bottom] = i !== PSS_PAGE_COUNT - 1 ? [[0x41, 0x42], [0x51, 0x52]] : [[0x4b, 0x4c], [0x5b, 0x5c]];
    else [top, bottom] = i !== PSS_PAGE_COUNT - 1 ? [[0x43, 0x44], [0x53, 0x54]] : [[0x48, 0x49], [0x58, 0x59]];
    [...top, ...bottom].forEach((tile, n) => {
      const index = (n >> 1) * 32 + 11 + i * 2 + (n & 1);
      bg3[index] = (bg3[index]! & 0xfc00) | tile;
    });
  }
  // PositionStatusSlidingWindow(0, 0xFF) sem AILMENT: a faixa de status (linhas 18-19, colunas 0-9) vira o tile 1.
  if (!ailment(mon, true)) fillMapRect(bg3, 1, 0, 18, 10, 2);
  // DrawPokerusCuredSymbol: tile 0x2C (curado) ou 0x81A na entrada 0x223.
  bg3[0x223] = mon.pokerus === "cured" ? 0x2c : 0x81a;

  // BG1/BG2: bgTilemapBuffers[página][1] (o tilemap da página fica na metade direita do mapa 64x32).
  let bg1: Uint16Array | null = null;
  if (page === "skills") {
    bg1 = await map(set.tilemaps.pageSkills);
    // DrawExperienceProgressBar: 8 tiles a partir de [1][0x255] (64 "ticks"; 0x206A cheio, 0x2062 + ticks).
    let ticks = 0;
    if (mon.level < 100 && mon.exp.nextLevel !== null) {
      const between = Math.max(1, mon.exp.nextLevel - mon.exp.levelStart);
      const since = clampInt(mon.exp.current - mon.exp.levelStart, 0, between);
      ticks = Math.trunc((since * 64) / between);
      if (ticks === 0 && since !== 0) ticks = 1;
    }
    for (let i = 0; i < 8; i++) {
      bg1[0x255 + i] = ticks > 7 ? 0x206a : 0x2062 + (ticks % 8);
      ticks = Math.max(0, ticks - 8);
    }
  } else if (page !== "info") {
    bg1 = await map(contest ? set.tilemaps.pageContestMoves : set.tilemaps.pageBattleMoves);
    // sPowerAccSlidingWindow / sAppealJamSlidingWindow (10x7, linha 45 = linha 13 da metade direita): fechada = tile 0.
    if (detail) {
      const effect = readTilemap(await ctx.assets.binary(contest ? set.tilemaps.effectContest : set.tilemaps.effectBattle));
      copyToMap(bg1, effect, 10, 0, 13, 10, 7);
      // sem TilemapFiveMovesDisplay: a faixa do 5º item (CANCEL) não aparece, a lista fica como na página de golpes
      const move = cursor < 4 ? moveSlots(e)[cursor] : null;
      if (contest && move) {
        // DrawContestMoveHearts: appeal / 10 corações cheios a partir de 0x1E6, jam a partir de 0x226 (0xFF = nenhum).
        const data = contestData(set, move);
        const hearts = (value: number) => (value === 0xff ? -1 : Math.trunc(value / 10));
        const appeal = hearts(data.appeal);
        const jam = hearts(data.jam);
        for (let i = 0; i < MAX_CONTEST_MOVE_HEARTS; i++) {
          const offset = Math.trunc(i / 4) * 32 + (i & 3);
          bg1[0x1e6 + offset] = appeal !== -1 && i < appeal ? HEARTS.appealFilled : HEARTS.appealEmpty;
          bg1[0x226 + offset] = jam !== -1 && i < jam ? HEARTS.jamFilled : HEARTS.jamEmpty;
        }
      }
    } else {
      fillMapRect(bg1, 0, 0, 13, 10, 7);
    }
  }

  return [
    { map: null, priority: 0, palettes: e.palettes, windows: e.windows },
    { map: bg1, priority: 1, palettes: e.palettes, windows: [] },
    { map: null, priority: 2, palettes: e.palettes, windows: [] },
    { map: bg3, priority: 3, palettes: e.palettes, windows: [] },
  ];
}

async function sprites(e: EmeraldContext): Promise<Obj[]> {
  const { ctx, set, page, detail, contest, cursor } = e;
  const { mon } = ctx;
  const objs: Obj[] = [];

  // CreateMonSprite (40, 64), prioridade 0, espelhado sem noFlip.
  const pic = mon.egg ? await image(ctx, EGG_PIC) : await monPic(ctx);
  if (pic) objs.push({ image: pic, x: 40 - 32, y: 64 - 32, priority: 0, hFlip: !mon.egg && monFlipped(ctx) });
  // CreateMonMarkingsSprite (60, 26) prioridade 1; CreateCaughtBallSprite (16, 136) prioridade 3.
  objs.push({ image: await sheetFrame(ctx, set.markings, clampInt(mon.markings ?? 0, 0, 15)), x: 60 - 16, y: 26 - 4, priority: 1 });
  objs.push({ image: await ballImage(ctx), x: 16 - 8, y: 136 - 8, priority: 3 });
  // CreateSetStatusSprite (64, 152) prioridade 3: quadro GetMonAilment - 1.
  const status = mon.egg ? 0 : ailment(mon, true);
  if (status) objs.push({ image: await sheetFrame(ctx, set.statusIcons, status - 1), x: 64 - 16, y: 152 - 4, priority: 3 });

  // SetTypeSpritePosAndPal: sprite 32x16 com x = posição + 16 e y = posição + 8 (canto = posição).
  const type = async (key: string | null | undefined, x: number, y: number) => {
    const file = key ? set.typeIcons[key] : undefined;
    if (file) objs.push({ image: translateTypeIcon(ctx, key!, await image(ctx, file)), x, y, priority: 1 });
  };
  if (mon.egg) await type("mystery", 120, 48);
  else if (page === "info") {
    const [first, second] = mon.types;
    await type(first, 120, 48);
    if (second && second !== first) await type(second, 160, 48);
  } else if (page !== "skills") {
    for (const [i, move] of moveSlots(e).entries()) {
      if (move) await type(contest ? contestData(set, move).category : move.type, 85, 32 + i * 16);
    }
  }

  if (detail) {
    // CreateMoveSelectorSprites: 10 sprites 16x16 em x = 16i + 89, y = 40 + 16 * cursor (esquerda, 8 meios, direita espelhada).
    const left = await sheetFrame(ctx, set.moveSelector, 4);
    const middle = await sheetFrame(ctx, set.moveSelector, 5);
    for (let i = 0; i < 10; i++) {
      objs.push({ image: i === 0 || i === 9 ? left : middle, x: i * 16 + 89 - 8, y: 40 - 8 + cursor * 16, priority: 1, hFlip: i === 9 });
    }
  }
  return objs;
}

export async function composeEmerald(ctx: SummaryContext): Promise<RgbaImage> {
  const set = ctx.assets.emerald();
  const page = ctx.mon.egg ? "info" : ctx.input.page;
  const e: EmeraldContext = {
    ctx,
    set,
    page,
    detail: page === "move-detail" || page === "contest-detail",
    contest: page === "contest-moves" || page === "contest-detail",
    cursor: clampInt(ctx.input.moveCursor ?? 0, 0, 3),
    // LoadCompressedPalette(gSummaryScreen_Pal, 0, 8 bancos) + gPPTextPalette no banco 8.
    palettes: set.bgPalettes,
    windows: [],
  };

  await headerAndPortrait(e);
  if (page === "info") infoPage(e);
  else if (page === "skills") skillsPage(e);
  else movesPage(e);

  const tiles = await ctx.assets.tileset(set.tiles);
  const screen = composeScreen(tiles, e.palettes[0]![0]!, await buildBgs(e), await sprites(e));
  relabelEmerald(ctx, screen, ctx.mon.egg ? "egg" : page);
  return screen;
}
