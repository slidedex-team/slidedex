/**
 * Máquina de animação: instancia o código transpilado (generated/<vg>.ts) sobre a memória emulada, monta a cena
 * como o jogo a deixa durante a escolha de golpe (sprites dos batalhadores, healthboxes, cenário no BG3, caixa
 * de texto no BG0) e roda o laço de quadro da batalha:
 *  - battle_controller_*.c: gAnimScriptCallback() enquanto gAnimScriptActive;
 *  - battle_main.c BattleMainCB2: AnimateSprites, BuildOamBuffer, UpdatePaletteFade, RunTasks;
 *  - battle_main.c VBlankCB_Battle: Random, BGx_HOFS/VOFS e WINx de gBattle_*, ProcessSpriteCopyRequests,
 *    TransferPlttBuffer, ScanlineEffect_InitHBlankDmaTransfer; main.c VBlankIntr: ProcessDma3Requests, Random;
 *    depois a PPU desenha o quadro.
 */
import { blit, createImage } from "../../battle-render/image.js";
import { DmaController, lz77Literal } from "./bios.js";
import { createRuntime, type GraphicsPack, type MonInfo, type ScriptPack } from "./externals.js";
import { Memory, Ptr, sarr } from "./memory.js";
import { Ppu, type BgOverlay, type RgbaImage } from "./ppu.js";

export type { RgbaImage };

export interface GeneratedModule {
  default: (R: Record<string, any>) => { symbols: Record<string, any>; globals: Record<string, any>; structs: Record<string, () => any>; layouts: Record<string, any> };
  EXTERNALS: Record<string, "f" | "d">;
}

export interface MachineBattler {
  /** id do batalhador = posição (B_POSITION_PLAYER_LEFT 0, OPPONENT_LEFT 1, PLAYER_RIGHT 2, OPPONENT_RIGHT 3) */
  battler: number;
  /** espécie interna do decomp */
  species: number;
  /** pic 64x64 (frente para o oponente, costas para o jogador) */
  pic: RgbaImage | null;
  /** segundo quadro da pic de frente do Emerald (gMonFrontAnimsPtrTable), usado na entrada */
  secondPic?: RgbaImage;
  /** índice da natureza (GetNature) */
  nature?: number;
  healthbox: { image: RgbaImage; x: number; y: number } | null;
  personality?: number;
  level?: number;
  hpPercent?: number;
  /** item da bola (MON_DATA_POKEBALL) */
  ball?: number;
  /** TryShinyAnimation decide pelo OT e pela personalidade: o OT é escolhido para dar (ou não) shiny */
  shiny?: boolean;
  /** atrás do Substitute (battlerData.behindSubstitute): o sprite mostra o boneco */
  substitute?: boolean;
  /** Fantasma da Pokémon Tower (DecompressGhostFrontPic): a pic já é a do Fantasma, na altura de GetGhostSpriteDefault_Y */
  ghost?: boolean;
  /**
   * Castform: as pics das 4 formas (normal, sol, chuva, neve) viram os 4 quadros do sprite, como na pic do jogo
   * (64x256), e as paletas vão para gBattleStruct->castformPalette; castformForm = gBattleMonForms.
   */
  castformPics?: (RgbaImage | null)[];
  castformForm?: number;
}

export interface MachineScene {
  double: boolean;
  battlers: MachineBattler[];
  /** Pics de outras espécies/lados que o script pode carregar (Transform: HandleSpeciesGfxDataChange). */
  extraPics?: { species: number; front: boolean; pic: RgbaImage; tiles?: Uint8Array }[];
  /** cenário 240x160 sem Pokémon nem healthboxes; linhas >= textboxY são a caixa de texto (BG0) */
  background: RgbaImage;
  textboxY: number;
  /** Contest (contest.c): um Pokémon só, de costas e espelhado, com o cenário no lugar da plateia. */
  contest?: MachineContest;
}

export interface MachineContest {
  /** As caixas dos competidores e a de texto (BG0 e BG2), por cima de tudo que não tem prioridade 0. */
  front: RgbaImage;
  /** A paleta 1 do fundo (BGR555), que os golpes clareiam e escurecem. */
  palette: Uint16Array;
  judge: RgbaImage;
  mon: ContestMachineMon;
  /** contestantAnimTarget: quem o Transform e o Role Play imitam. */
  target?: ContestMachineMon;
}

export interface ContestMachineMon {
  species: number;
  personality: number;
  pic: RgbaImage;
}

export interface MachinePacks {
  module: GeneratedModule;
  scripts: ScriptPack;
  graphics: GraphicsPack;
}

// battle_bg.c gBattleBgTemplates (iguais no FRLG e no Emerald)
const BG_TEMPLATES = [
  { bg: 0, charBaseIndex: 0, mapBaseIndex: 24, screenSize: 2, paletteMode: 0, priority: 0, baseTile: 0 },
  { bg: 1, charBaseIndex: 1, mapBaseIndex: 28, screenSize: 2, paletteMode: 0, priority: 0, baseTile: 0 },
  { bg: 2, charBaseIndex: 1, mapBaseIndex: 30, screenSize: 1, paletteMode: 0, priority: 1, baseTile: 0 },
  { bg: 3, charBaseIndex: 2, mapBaseIndex: 26, screenSize: 1, paletteMode: 0, priority: 3, baseTile: 0 },
];
/** contest.c sContestBgTemplates, com o BG1 como UpdateContestantBoxOrder o deixa durante as apresentações. */
const CONTEST_BG_TEMPLATES = [
  { bg: 0, charBaseIndex: 0, mapBaseIndex: 24, screenSize: 2, paletteMode: 0, priority: 0, baseTile: 0 },
  { bg: 1, charBaseIndex: 2, mapBaseIndex: 30, screenSize: 0, paletteMode: 0, priority: 1, baseTile: 0 },
  { bg: 2, charBaseIndex: 0, mapBaseIndex: 28, screenSize: 2, paletteMode: 0, priority: 0, baseTile: 0 },
  { bg: 3, charBaseIndex: 0, mapBaseIndex: 26, screenSize: 0, paletteMode: 0, priority: 3, baseTile: 0 },
];
/** Quem se apresenta é o batalhador 2, na posição 3; o alvo invisível é o 3, na posição 2. */
const CONTEST_ATTACKER = 2, CONTEST_TARGET = 3;
/** BG3: screen base 26, tamanho 1 (512x256 = 2 blocos de 0x800) */
const BG3_MAP = (26 * 0x800) / 2;
const BG3_MAP_HALFWORDS = 0x800;

// include/gba/io_reg.h
const REG_DISPCNT = 0x00, REG_BG0HOFS = 0x10, REG_WIN0H = 0x40, REG_WIN1H = 0x42, REG_WIN0V = 0x44, REG_WIN1V = 0x46;
const REG_WININ = 0x48, REG_WINOUT = 0x4a, REG_BLDCNT = 0x50, REG_BLDALPHA = 0x52, REG_BLDY = 0x54;
const DISPCNT_OBJ_1D_MAP = 0x40, DISPCNT_OBJ_ON = 0x1000, DISPCNT_WIN0_ON = 0x2000, DISPCNT_WIN1_ON = 0x4000, DISPCNT_OBJWIN_ON = 0x8000;
const REG_BG0CNT = 0x08, REG_BG1CNT = 0x0a, REG_BG2CNT = 0x0c;
const BG_ATTR_CHARBASEINDEX = 1;
const BATTLER_COORD_X_2 = 2;
const TAG_NONE = 0xffff;
const MAX_SPRITES = 64;

/** Cor RGBA -> BGR555. */
function rgb555(data: Uint8Array, k: number): number {
  return (data[k]! >> 3) | ((data[k + 1]! >> 3) << 5) | ((data[k + 2]! >> 3) << 10);
}

/** Pic 64x64 RGBA (ou uma coluna de quadros 64x64) -> tiles 4bpp (ordem 1D) + paleta de 16 cores (índice 0 transparente). */
export function picToTiles(pic: RgbaImage | null): { tiles: Uint8Array; palette: Uint16Array } {
  const tiles = new Uint8Array(0x2000);
  const palette = new Uint16Array(16);
  if (!pic) return { tiles, palette };
  const counts = new Map<number, number>();
  for (let k = 0; k < pic.data.length; k += 4) if (pic.data[k + 3]! >= 128) counts.set(rgb555(pic.data, k), (counts.get(rgb555(pic.data, k)) ?? 0) + 1);
  const colors = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c]) => c);
  colors.forEach((c, i) => (palette[i + 1] = c));
  const nearest = new Map<number, number>();
  const indexOf = (c: number) => {
    let i = nearest.get(c);
    if (i !== undefined) return i;
    let best = 1;
    let bestDist = Infinity;
    colors.forEach((p, j) => {
      const d = ((p & 31) - (c & 31)) ** 2 + (((p >> 5) & 31) - ((c >> 5) & 31)) ** 2 + (((p >> 10) & 31) - ((c >> 10) & 31)) ** 2;
      if (d < bestDist) [best, bestDist] = [j + 1, d];
    });
    nearest.set(c, best);
    return best;
  };
  const w = Math.min(64, pic.width);
  const h = Math.min(256, pic.height);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * pic.width + x) * 4;
      if (pic.data[k + 3]! < 128) continue;
      const index = indexOf(rgb555(pic.data, k));
      const tile = (y >> 3) * 8 + (x >> 3);
      const at = tile * 32 + (y & 7) * 4 + ((x & 7) >> 1);
      tiles[at] = x & 1 ? tiles[at]! | (index << 4) : (tiles[at]! & 0xf0) | index;
    }
  }
  return { tiles, palette };
}

/** Imagem -> overlay de BG com as cores mapeadas em slots de paleta BG [first, first + count). */
/** Os quadros de uma pic na mesma coluna, para dividirem a paleta. */
function picColumn(pics: RgbaImage[]): RgbaImage {
  const column = createImage(64, 64 * pics.length);
  pics.forEach((pic, i) => blit(column, pic, 0, i * 64));
  return column;
}

/** Castform: uma pic com as 4 formas como quadros (0x800 bytes cada) e a paleta de cada uma. */
function castformSheet(pics: (RgbaImage | null)[], fallback: RgbaImage | null): { tiles: Uint8Array; palettes: Uint16Array[] } {
  const tiles = new Uint8Array(0x2000);
  const palettes = pics.slice(0, 4).map((pic, i) => {
    const form = picToTiles(pic ?? fallback);
    tiles.set(form.tiles.subarray(0, 0x800), i * 0x800);
    return form.palette;
  });
  return { tiles, palettes };
}

/** Imagem num mapa de BG width x height que dá a volta (o resto fica transparente). */
function wrapOverlay(image: RgbaImage, width: number, height: number): BgOverlay {
  const color = new Int32Array(width * height).fill(-1);
  for (let y = 0; y < Math.min(height, image.height); y++) {
    for (let x = 0; x < Math.min(width, image.width); x++) {
      const k = (y * image.width + x) * 4;
      if (image.data[k + 3]! >= 128) color[y * width + x] = rgb555(image.data, k);
    }
  }
  return { color, paletteIndex: new Int16Array(width * height).fill(-1), scroll: true, wrap: { width, height } };
}

function makeOverlay(image: RgbaImage, rows: [number, number], first: number, count: number, scroll: boolean): { overlay: BgOverlay; palette: Uint16Array } {
  const color = new Int32Array(240 * 160).fill(-1);
  const paletteIndex = new Int16Array(240 * 160).fill(-1);
  const slots = new Map<number, number>();
  const palette = new Uint16Array(count);
  for (let y = rows[0]; y < rows[1]; y++) {
    for (let x = 0; x < 240; x++) {
      const k = (y * image.width + x) * 4;
      if (image.data[k + 3]! < 128) continue;
      const c = rgb555(image.data, k);
      const p = y * 240 + x;
      color[p] = c;
      let slot = slots.get(c);
      if (slot === undefined && slots.size < count) {
        slot = slots.size;
        slots.set(c, slot);
        palette[slot] = c;
      }
      if (slot !== undefined) paletteIndex[p] = first + slot;
    }
  }
  return { overlay: { color, paletteIndex, scroll }, palette };
}

/** Imagem 240x160 com cada cor ligada ao índice dela na paleta que começa em first (-1 = cor fixa). */
function paletteOverlay(image: RgbaImage, palette: Uint16Array, first: number): BgOverlay {
  const color = new Int32Array(240 * 160).fill(-1);
  const paletteIndex = new Int16Array(240 * 160).fill(-1);
  for (let p = 0; p < 240 * 160; p++) {
    if (image.data[p * 4 + 3]! < 128) continue;
    color[p] = rgb555(image.data, p * 4);
    const slot = palette.indexOf(color[p]!);
    if (slot >= 0) paletteIndex[p] = first + slot;
  }
  return { color, paletteIndex, scroll: true };
}

/** SPECIES_CASTFORM (include/constants/species.h). */
const SPECIES_CASTFORM = 385;

export class BattleAnimMachine {
  readonly mem = new Memory();
  readonly dma = new DmaController(this.mem);
  readonly ppu = new Ppu(this.mem, this.dma);
  readonly R: Record<string, any>;
  readonly S: Record<string, any>;
  readonly G: Record<string, any>;
  readonly structs: Record<string, () => any>;
  readonly missingSymbols: string[] = [];
  frameCount = 0;
  /** Fim antecipado: o controlador do jogo segue antes do script acabar (gDoingBattleAnim = FALSE na captura). */
  stopWhen?: () => boolean;
  versionGroup = "";
  /** Tiles 4bpp da pic de cada batalhador (gMonSpritesGfxPtr->sprites[battler]); o desmaio do oponente apaga linhas. */
  readonly battlerTiles = new Map<number, Uint8Array>();

  private bg0: BgOverlay;
  private readonly bg3: BgOverlay;
  private intro: { bg1: BgOverlay | null; bg2?: BgOverlay | null; bg3: BgOverlay } | null = null;
  private skipped: { io: Uint16Array; hblank: number[] } | null = null;
  private readonly bg0Palette: Uint16Array;
  private readonly bg3Palette: Uint16Array;
  private bg3Replaced = false;
  private readonly palettes = new Map<number, Uint16Array>();
  private castformPalettes: Uint16Array[] | null = null;

  constructor(packs: MachinePacks, readonly scene: MachineScene) {
    const mem = this.mem;
    mem.script = packs.scripts.script;
    this.R = createRuntime({
      mem,
      dma: this.dma,
      graphics: packs.graphics,
      scripts: packs.scripts,
      externals: packs.module.EXTERNALS,
      hooks: { restoreBackground: () => this.restoreBackground(), paletteForSpecies: (species) => this.palettes.get(species) ?? null },
    });
    const M = packs.module.default(this.R);
    this.S = M.symbols;
    this.G = M.globals;
    this.structs = M.structs;
    mem.symbols = packs.scripts.symbols.map((name) => this.resolve(name));
    // a pic do próprio batalhador volta da memória quando ele sai de trás do Substitute (BattleLoadSubstituteOrMonSpriteGfx)
    // ou troca de forma; no Castform ela traz as 4 formas
    const own = scene.battlers
      .filter((b) => b.pic && (b.substitute || b.castformPics))
      .map((b) => ({ species: b.species, front: (b.battler & 1) === 1, pic: b.pic!, ...(b.castformPics ? { tiles: castformSheet(b.castformPics, b.pic).tiles } : {}) }));
    this.installExtraPics([...(scene.extraPics ?? []), ...own]);

    // overlays do cenário: BG3 usa as paletas 2-4 (DrawMainBattleBackground: BG_PLTT_ID(2), 3 paletas) e a
    // caixa de texto as paletas 0-1 (gBattleTextboxPalette em BG_PLTT_ID(0)); o slot 0 é a cor de fundo
    if (scene.contest) {
      const { contest } = scene;
      this.bg0 = paletteOverlay(contest.front, new Uint16Array(0), 0);
      this.bg0Palette = new Uint16Array(0);
      this.bg3 = paletteOverlay(scene.background, contest.palette, 0x10);
      this.bg3Palette = contest.palette;
      if (contest.target) this.installExtraPics([{ species: contest.target.species, front: false, pic: contest.target.pic }]);
      this.setupContest(contest);
      return;
    }
    const bg3 = makeOverlay(scene.background, [0, scene.textboxY], 0x20, 48, true);
    const bg0 = makeOverlay(scene.background, [scene.textboxY, 160], 0x01, 31, false);
    this.bg3 = bg3.overlay;
    this.bg0 = bg0.overlay;
    this.bg3Palette = bg3.palette;
    this.bg0Palette = bg0.palette;
    this.setup();
  }

  /** gMon{Front,Back}PicTable[species].data passa a descomprimir a pic real em vez da imagem vazia. */
  private installExtraPics(pics: NonNullable<MachineScene["extraPics"]>): void {
    if (!pics.length) return;
    const { R, S } = this;
    const bySource = new Map<unknown, Uint8Array>();
    for (const { species, front, pic, tiles } of pics) {
      const entry = (front ? S.gMonFrontPicTable : S.gMonBackPicTable)?.[species];
      const source = entry?.data?.a;
      if (source) bySource.set(source, lz77Literal(tiles ?? picToTiles(pic).tiles.subarray(0, 0x800)));
    }
    const original = R.LZ77UnCompWram;
    R.LZ77UnCompWram = (src: { a?: unknown } | null, dest: unknown) => {
      const packed = src?.a ? bySource.get(src.a) : undefined;
      return original(packed ? new Ptr(packed, 0) : src, dest);
    };
  }

  private resolve(name: string): unknown {
    if (name in this.S) return this.S[name];
    if (name in this.G) return this.G[name];
    try {
      if (name in this.R) return this.R[name];
    } catch {
      // externo sem implementação: só falha se o script chegar a usá-lo
    }
    this.missingSymbols.push(name);
    return null;
  }

  private loadPalette(colors: Uint16Array, offset: number): void {
    this.S.LoadPalette(new Ptr(colors, 0), offset, colors.length * 2);
  }

  private setup(): void {
    const { R, S, G, scene } = this;
    const struct = (tag: string) => (this.structs[tag] ? this.structs[tag]!() : {});

    // battle_main.c CB2_InitBattleInternal / battle_bg.c InitBattleBgsVideo
    R.gMain = struct("Main");
    R.gMain.inBattle = 1;
    R.gBattleTypeFlags = scene.double ? 1 : 0; // BATTLE_TYPE_DOUBLE
    R.gBattlersCount = scene.double ? 4 : 2;
    S.ResetSpriteData();
    S.ResetTasks();
    S.ResetPaletteFade();
    S.FreeAllSpritePalettes();
    S.ScanlineEffect_Clear();
    G.gReservedSpritePaletteCount = 4;
    S.InitBgsFromTemplates(0, sarr(BG_TEMPLATES.map((t) => ({ ...t })))[0], BG_TEMPLATES.length);
    for (let bg = 0; bg < 4; bg++) S.ShowBg(bg);
    // battle_intro.c (todas as BattleIntro_*): BG1/BG2 passam a usar o char base 0 depois da abertura
    S.SetBgAttribute(1, BG_ATTR_CHARBASEINDEX, 0);
    S.SetBgAttribute(2, BG_ATTR_CHARBASEINDEX, 0);
    // BGCNT_CHARBASE(0) | BGCNT_SCREENBASE(28) | BGCNT_TXT256x512 e BGCNT_SCREENBASE(30) | BGCNT_TXT512x256. A
    // prioridade sai da abertura como 0, mas battle_anim.c MoveBattlerSpriteToBG (monbg) a deixa em 2 e nada a
    // restaura: usamos 2, o estado da batalha depois do primeiro golpe com monbg. Ela decide a prioridade dos
    // sprites dos batalhadores (InitPrioritiesForVisibleBattlers -> GetBattlerSpriteBGPriority) e, com 0, efeitos
    // em BG1 como o de mudança de atributo ficariam atrás do Pokémon.
    R.SetGpuReg(REG_BG1CNT, 2 | (28 << 8) | 0x8000);
    R.SetGpuReg(REG_BG2CNT, 2 | (30 << 8) | 0x4000);
    // battle_util2.c AllocateBattleResources (FRLG) / battle_bg.c (Emerald): BG1 e BG2 das animações dividem
    // o buffer de tilemap gBattleAnimBgTilemapBuffer (0x1000 bytes)
    let tilemapBuffer: unknown;
    try {
      tilemapBuffer = R.gBattleAnimBgTilemapBuffer;
    } catch {
      tilemapBuffer = undefined;
    }
    if (!(tilemapBuffer instanceof Ptr)) tilemapBuffer = new Ptr(new Uint16Array(0x800), 0);
    S.SetBgTilemapBuffer(1, tilemapBuffer);
    S.SetBgTilemapBuffer(2, tilemapBuffer);
    R.SetGpuRegBits(REG_DISPCNT, DISPCNT_OBJ_1D_MAP | DISPCNT_OBJ_ON | DISPCNT_WIN0_ON | DISPCNT_OBJWIN_ON);
    // battle_intro.c BattleIntroSlideEnd: janelas liberando tudo, sem blend
    R.SetGpuReg(REG_WININ, 0x3f3f);
    R.SetGpuReg(REG_WINOUT, 0x3f3f);
    R.SetGpuReg(REG_BLDCNT, 0);
    R.SetGpuReg(REG_BLDALPHA, 0);
    R.SetGpuReg(REG_BLDY, 0);
    this.loadPalette(this.bg0Palette, 0x01);
    this.loadPalette(this.bg3Palette, 0x20);

    // estado de sprites da batalha (battle_gfx_sfx_util.c AllocateBattleSpritesData)
    const battlerData = sarr(Array.from({ length: 4 }, () => struct("BattleSpriteInfo")));
    const healthBoxesData = sarr(Array.from({ length: 4 }, () => struct("BattleHealthboxInfo")));
    R.gBattleSpritesDataPtr = { battlerData: battlerData[0], healthBoxesData: healthBoxesData[0], animationData: struct("BattleAnimationInfo"), battleBars: null };
    R.gMonSpritesGfxPtr = struct("MonSpritesGfx");
    R.gPlayerParty = sarr(Array.from({ length: 6 }, () => struct("Pokemon")));
    R.gEnemyParty = sarr(Array.from({ length: 6 }, () => struct("Pokemon")));
    if ("gAnimDisableStructPtr" in G) G.gAnimDisableStructPtr = struct("DisableStruct");
    // gSprites[0xFF]: tarefas como AnimTask_ShrinkTargetCopy leem o sprite de ANIM_DEF_PARTNER mesmo na
    // batalha simples (GetAnimBattlerSpriteId devolve 0xFF); no GBA isso lê/escreve memória além do array.
    // Sprites extras inertes absorvem esses acessos sem entrar em AnimateSprites/BuildOamBuffer (laços até MAX_SPRITES).
    while (G.gSprites.length < 256) G.gSprites.push(struct("Sprite"));
    sarr(G.gSprites);

    const present = new Set(scene.battlers.map((b) => b.battler));
    for (let battler = 0; battler < 4; battler++) {
      // posições ausentes ficam como na batalha simples (gBattlerPositions só tem os batalhadores ativos)
      R.gBattlerPositions[battler] = battler;
      R.gBattlerPartyIndexes[battler] = battler >> 1;
      if (!present.has(battler)) R.gBattlerSpriteIds[battler] = MAX_SPRITES;
    }
    for (const b of scene.battlers) this.createBattler(b);
    // gBattleStruct->castformPalette (battle.h): o jogo descomprime ali as paletas das formas de Castform
    // (BattleLoadOpponentMonSpriteGfx em battle_gfx_sfx_util.c); a cena só traz a forma normal, repetida
    // um bloco de 4 paletas: castformPalette[0] + forma * 16 também é usado (BattleLoadOpponentMonSpriteGfx)
    const castform = new Uint16Array(64);
    for (let i = 0; i < 4; i++) castform.set(this.castformPalettes?.[i] ?? this.palettes.get(SPECIES_CASTFORM)?.subarray(0, 16) ?? new Uint16Array(16), i * 16);
    R.gBattleStruct.castformPalette = [castform, castform.subarray(16, 32), castform.subarray(32, 48), castform.subarray(48, 64)];
    for (const b of scene.battlers) if (b.healthbox) this.createHealthbox(b.battler, b.healthbox);
    // sem healthbox (ou posição vazia): UpdateOamPriorityInAllHealthboxes e afins mexem em
    // gSprites[gHealthboxSpriteIds[i]]; aponta para um sprite invisível em vez do sprite 0 (um batalhador)
    const missing = [0, 1, 2, 3].filter((battler) => !scene.battlers.some((b) => b.battler === battler && b.healthbox));
    if (missing.length) {
      const id = this.createHealthbox(-1, { image: { width: 0, height: 0, data: new Uint8Array(0) }, x: 0, y: 0 });
      G.gSprites[id].invisible = 1;
      for (const battler of missing) R.gHealthboxSpriteIds[battler] = id;
    }
    S.AnimateSprites();
    S.BuildOamBuffer();
    S.UpdatePaletteFade();
    this.vblank();
  }

  /** contest.c CB2_StartContest e SetupContestGraphics: o palco com quem se apresenta já no lugar. */
  private setupContest({ mon, target, judge }: MachineContest): void {
    const { R, S, G } = this;
    const struct = (tag: string) => this.structs[tag]!();
    R.gMain = struct("Main");
    R.gMain.inBattle = 0; // IsContest()
    R.gContestResources = { moveAnim: { contestant: 0, species: 0, targetSpecies: 0, hasTargetAnim: 0, personality: 0, otId: 0, targetPersonality: 0 } };
    R.LoadContestBgAfterMoveAnim = () => this.restoreBackground();
    S.ResetSpriteData();
    S.ResetTasks();
    S.ResetPaletteFade();
    S.FreeAllSpritePalettes();
    S.ScanlineEffect_Clear();
    G.gReservedSpritePaletteCount = 4;
    S.InitBgsFromTemplates(0, sarr(CONTEST_BG_TEMPLATES.map((t) => ({ ...t })))[0], CONTEST_BG_TEMPLATES.length);
    for (let bg = 0; bg < 4; bg++) S.ShowBg(bg);
    CONTEST_BG_TEMPLATES.forEach((t) => R.SetGpuReg(REG_BG0CNT + t.bg * 2, t.priority | (t.charBaseIndex << 2) | (t.mapBaseIndex << 8) | (t.screenSize << 14)));
    S.SetBgTilemapBuffer(1, R.gBattleAnimBgTilemapBuffer);
    S.SetBgTilemapBuffer(2, new Ptr(new Uint16Array(0x800), 0));
    R.SetGpuRegBits(REG_DISPCNT, DISPCNT_OBJ_1D_MAP | DISPCNT_OBJ_ON | DISPCNT_WIN0_ON | DISPCNT_WIN1_ON);
    R.SetGpuReg(REG_WININ, 0x3f3f);
    R.SetGpuReg(REG_WINOUT, 0x3f3f);
    this.loadPalette(this.bg3Palette, 0x10);

    R.gBattleSpritesDataPtr = {
      battlerData: sarr(Array.from({ length: 4 }, () => struct("BattleSpriteInfo")))[0],
      healthBoxesData: sarr(Array.from({ length: 4 }, () => struct("BattleHealthboxInfo")))[0],
      animationData: struct("BattleAnimationInfo"),
      battleBars: null,
    };
    R.gMonSpritesGfxPtr = struct("MonSpritesGfx");
    R.gPlayerParty = sarr(Array.from({ length: 6 }, () => struct("Pokemon")));
    R.gEnemyParty = sarr(Array.from({ length: 6 }, () => struct("Pokemon")));
    while (G.gSprites.length < 256) G.gSprites.push(struct("Sprite"));
    sarr(G.gSprites);
    [0, 1, 3, 2].forEach((position, battler) => (R.gBattlerPositions[battler] = position));
    R.gBattlerSpriteIds.fill(MAX_SPRITES);
    R.gHealthboxSpriteIds.fill(MAX_SPRITES);

    const { tiles, palette } = picToTiles(mon.pic);
    this.palettes.set(mon.species, palette);
    this.battlerTiles.set(CONTEST_ATTACKER, tiles);
    if (target) this.palettes.set(target.species, picToTiles(target.pic).palette);
    // CreateContestantSprite: a figura fica no espaço de B_POSITION_PLAYER_LEFT
    for (let position = 0; position < 4; position++) R.gMonSpritesGfxPtr.sprites.ptr[position] = R.gMonSpritesGfxPtr.sprites.byte[position] = new Ptr(position ? new Uint8Array(0x2000) : tiles, 0);
    const moveAnim = R.gContestResources.moveAnim;
    moveAnim.species = mon.species;
    moveAnim.personality = mon.personality;
    const images = sarr(Array.from({ length: 4 }, (_, i) => ({ data: new Ptr(tiles, i * 0x800), size: 0x800 })));
    const template = {
      tileTag: TAG_NONE,
      paletteTag: 0,
      oam: this.battlerOam(true),
      anims: S.gAnims_MonPic,
      images: images[0],
      affineAnims: R.IsSpeciesNotUnown(mon.species) ? S.gAffineAnims_BattleSpriteContest : S.gAffineAnims_BattleSpriteOpponentSide,
      callback: S.SpriteCallbackDummy,
    };
    this.loadPalette(palette, 0x100 + CONTEST_ATTACKER * 16);
    const id = S.CreateSprite(template, S.GetBattlerSpriteCoord(CONTEST_ATTACKER, BATTLER_COORD_X_2), S.GetBattlerSpriteDefault_Y(CONTEST_ATTACKER), S.GetBattlerSpriteSubpriority(CONTEST_ATTACKER));
    const sprite = G.gSprites[id];
    sprite.oam.paletteNum = CONTEST_ATTACKER;
    sprite.oam.priority = 2;
    sprite.data[0] = CONTEST_ATTACKER;
    sprite.data[2] = mon.species;
    S.StartSpriteAffineAnim(sprite, 0);
    R.gBattlerSpriteIds[CONTEST_ATTACKER] = id;

    const invisible = S.CreateInvisibleSpriteWithCallback(S.SpriteCallbackDummy);
    R.gBattlerSpriteIds[CONTEST_TARGET] = invisible;
    S.InitSpriteAffineAnim(G.gSprites[invisible]);
    // CreateJudgeSprite: 64x64 em (112, 36), atrás de todos
    const official = G.gSprites[this.imageSprite(judge, 112 - 32, 36 - 32)];
    official.oam.priority = 3;
    official.subpriority = 30;
    S.AnimateSprites();
    S.BuildOamBuffer();
    S.UpdatePaletteFade();
    this.vblank();
  }

  /** SetMoveSpecificAnimData, SetMoveAnimAttackerData e SetMoveTargetPosition: o golpe de uma apresentação. */
  launchContestMove(move: number, options: { self: boolean; turn: number; friendship: number }): void {
    const { R, S, G } = this;
    const { mon, target } = this.scene.contest!;
    S.ClearBattleAnimationVars();
    G.gAnimDisableStructPtr = this.structs.DisableStruct!();
    R.gBattleMonForms.fill(0);
    Object.assign(R.gContestResources.moveAnim, { species: mon.species, personality: mon.personality, targetSpecies: target?.species ?? 0, targetPersonality: target?.personality ?? 0, hasTargetAnim: target ? 1 : 0 });
    const spot = G.gSprites[R.gBattlerSpriteIds[CONTEST_TARGET]];
    Object.assign(spot, { x2: 0, y2: 0, x: S.GetBattlerSpriteCoord(CONTEST_TARGET, 0), y: S.GetBattlerSpriteCoord(CONTEST_TARGET, 1), invisible: 1 });
    this.launchMove(move, CONTEST_ATTACKER, options.self ? CONTEST_ATTACKER : CONTEST_TARGET, { turn: options.turn, friendship: options.friendship });
  }

  /** As caixas e o texto mudam durante o golpe (o olho do juiz pisca). */
  setContestFront(front: RgbaImage): void {
    this.bg0 = paletteOverlay(front, new Uint16Array(0), 0);
  }

  /** Como quem se apresentou ficou depois do golpe (o Transform troca a figura); undefined se ele sumiu. */
  contestMon(): { image: RgbaImage; x: number; y: number } | undefined {
    const sprite = this.G.gSprites[this.R.gBattlerSpriteIds[CONTEST_ATTACKER]];
    if (sprite.invisible) return undefined;
    const image = createImage(64, 64);
    const { vram8, pltt16 } = this.mem;
    const flipped = this.R.IsSpeciesNotUnown(this.scene.contest!.mon.species);
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const byte = vram8[0x10000 + (sprite.oam.tileNum + (y >> 3) * 8 + (x >> 3)) * 32 + (y & 7) * 4 + ((x & 7) >> 1)]!;
        const index = x & 1 ? byte >> 4 : byte & 0xf;
        if (!index) continue;
        const color = pltt16[256 + sprite.oam.paletteNum * 16 + index]!;
        image.data.set([(color & 31) << 3, ((color >> 5) & 31) << 3, ((color >> 10) & 31) << 3, 255], (y * 64 + (flipped ? 63 - x : x)) * 4);
      }
    }
    return { image, x: sprite.x + sprite.x2, y: sprite.y + sprite.y2 };
  }

  private createBattler(b: MachineBattler): void {
    const { R, S, G } = this;
    const party = b.battler & 1 ? R.gEnemyParty : R.gPlayerParty;
    const mon = party[b.battler >> 1];
    const maxHp = 100;
    const personality = (b.personality ?? 0) >>> 0;
    // pokemon.c IsShinyOtIdPersonality: (otId >> 16) ^ (otId & 0xFFFF) ^ (pid >> 16) ^ (pid & 0xFFFF) < 8
    const otId = ((personality >>> 16) ^ (personality & 0xffff) ^ (b.shiny ? 0 : 0xffff)) & 0xffff;
    const info: MonInfo = { species: b.species, personality, otId, level: b.level ?? 50, hp: Math.max(1, Math.round(((b.hpPercent ?? 100) * maxHp) / 100)), maxHp, ball: b.ball, nature: b.nature };
    R.monInfo.set(mon, info);
    const playerSide = (b.battler & 1) === 0;
    // SetMultiuseSpriteTemplateToPokemon: no Emerald a pic de frente tem dois quadros e as animações da espécie
    const frontAnims = S.BattleAnimateFrontSprite && !playerSide && b.pic && !b.ghost && !b.castformPics ? S.gMonFrontAnimsPtrTable[b.species] : undefined;
    let { tiles, palette } = picToTiles(frontAnims ? picColumn([b.pic!, b.secondPic ?? b.pic!]) : b.pic);
    if (b.castformPics) {
      const sheet = castformSheet(b.castformPics, b.pic);
      tiles = sheet.tiles;
      const palettes = sheet.palettes;
      this.castformPalettes = palettes;
      palette = palettes[b.castformForm ?? 0] ?? palette;
      R.gBattleMonForms[b.battler] = b.castformForm ?? 0;
    }
    this.palettes.set(b.species, palette);
    this.battlerTiles.set(b.battler, tiles);
    // gMonSpritesGfxPtr->sprites: union { ptr[], byte[] } no Emerald, void *[] no FRLG
    const spritesField = R.gMonSpritesGfxPtr.sprites;
    if (Array.isArray(spritesField)) spritesField[b.battler] = new Ptr(tiles, 0);
    else {
      spritesField.ptr[b.battler] = new Ptr(tiles, 0);
      spritesField.byte[b.battler] = new Ptr(tiles, 0);
    }
    // data.c gBattlerSpriteTemplates + pokemon.c SetMultiuseSpriteTemplateToPokemon
    const images = sarr(Array.from({ length: 4 }, (_, i) => ({ data: new Ptr(tiles, i * 0x800), size: 0x800 })));
    const template = {
      tileTag: TAG_NONE,
      paletteTag: 0,
      oam: this.battlerOam(playerSide),
      anims: frontAnims ?? S.gAnims_MonPic,
      images: images[0],
      affineAnims: playerSide ? S.gAffineAnims_BattleSpritePlayerSide : S.gAffineAnims_BattleSpriteOpponentSide,
      callback: S.SpriteCallbackDummy,
    };
    // battle_controller_*.c (StartSendOutAnim/HandleLoadMonSprite): paleta em OBJ_PLTT_ID(battler)
    this.loadPalette(palette, 0x100 + b.battler * 16);
    const x = S.GetBattlerSpriteCoord(b.battler, BATTLER_COORD_X_2);
    const y = S.GetBattlerSpriteDefault_Y(b.battler);
    const id = S.CreateSprite(template, x, y, S.GetBattlerSpriteSubpriority(b.battler));
    const sprite = G.gSprites[id];
    sprite.oam.paletteNum = b.battler;
    sprite.callback = S.SpriteCallbackDummy;
    sprite.data[0] = b.battler;
    sprite.data[2] = b.species;
    R.gBattlerSpriteIds[b.battler] = id;
    if (b.castformPics) S.StartSpriteAnim(sprite, b.castformForm ?? 0);
    if (b.substitute) {
      // LoadBattleMonGfxAndAnimate(battler, FALSE, spriteId): boneco no lugar da pic, um pouco mais baixo
      R.sidx(R.gBattleSpritesDataPtr.battlerData, b.battler).behindSubstitute = 1;
      S.BattleLoadSubstituteOrMonSpriteGfx(b.battler, 0);
      sprite.y = S.GetSubstituteSpriteDefault_Y(b.battler);
    }
    if (b.ghost && S.GetGhostSpriteDefault_Y) sprite.y = S.GetGhostSpriteDefault_Y(b.battler);
    if (!b.pic) sprite.invisible = 1;
  }

  private battlerOam(playerSide: boolean): unknown {
    const named = playerSide ? this.S.gOamData_BattleSpritePlayerSide : this.S.gOamData_BattleSpriteOpponentSide;
    if (named) return named;
    // data.c gOamData_BattleSprite*Side: 64x64, afim normal, prioridade 2
    const oam = this.structs.OamData!();
    Object.assign(oam, { affineMode: 1, shape: 0, size: 3, priority: 2 });
    return oam;
  }

  /** Sprite com uma imagem pronta (treinador na abertura); x/y são o canto. */
  imageSprite(image: RgbaImage, x: number, y: number): number {
    return this.createHealthbox(-1, { image, x, y });
  }

  /** Healthbox como um sprite só (imagem pronta do renderer); prioridade 1 como em battle_interface.c. */
  private createHealthbox(battler: number, box: { image: RgbaImage; x: number; y: number }): number {
    const { R, S, G } = this;
    const oam = this.structs.OamData!();
    Object.assign(oam, { shape: 1, size: 3, priority: 1 });
    const images = sarr([{ data: new Ptr(new Uint8Array(0x400), 0), size: 0x400 }]);
    const template = { tileTag: TAG_NONE, paletteTag: 0, oam, anims: S.gAnims_MonPic, images: images[0], affineAnims: S.gDummySpriteAffineAnimTable, callback: S.SpriteCallbackDummy };
    const id = S.CreateSprite(template, box.x, box.y, 1);
    const sprite = G.gSprites[id];
    sprite.centerToCornerVecX = 0;
    sprite.centerToCornerVecY = 0;
    sprite.oam.$rgba = box.image;
    // UpdateOamPriorityInAllHealthboxes: healthboxRight = oam.affineParam, barra = data[5]
    sprite.oam.affineParam = id;
    sprite.data[5] = id;
    if (battler >= 0) R.gHealthboxSpriteIds[battler] = id;
    return id;
  }

  /**
   * Abertura (battle_intro.c): BG3 com o cenário inteiro de 512 px e BG1 com a camada de entrada do terreno
   * (LoadBattleTerrainEntryGfx, mapa 256x512), no lugar do cenário da cena.
   */
  introLayers(field: RgbaImage, entry: RgbaImage): void {
    this.intro = { bg1: wrapOverlay(entry, 256, 512), bg3: wrapOverlay(field, 512, 256) };
  }

  /**
   * Abertura do Multi da Battle Tower (DrawBattleEntryBackground): os adversários no BG1 e o jogador no BG2, em mapas de
   * 512x256 por cima do cenário parado; a caixa de texto sobe junto (gBattle_BG0_Y).
   */
  multiIntroLayers(field: RgbaImage, opponent: RgbaImage, player: RgbaImage): void {
    this.intro = { bg1: wrapOverlay(opponent, 512, 256), bg2: wrapOverlay(player, 512, 256), bg3: wrapOverlay(field, 512, 256) };
    const { color, paletteIndex } = this.bg0;
    const text: BgOverlay = { color: new Int32Array(256 * 256).fill(-1), paletteIndex: new Int16Array(256 * 256).fill(-1), scroll: true, wrap: { width: 256, height: 256 } };
    for (let y = 0; y < 160; y++) {
      for (let x = 0; x < 240; x++) {
        text.color[y * 256 + x] = color[y * 240 + x]!;
        text.paletteIndex[y * 256 + x] = paletteIndex[y * 240 + x]!;
      }
    }
    this.bg0 = text;
  }

  /** BattleIntroSlide*: CpuFill32(0, BG_SCREEN_ADDR(28)) apaga a camada de entrada no fim do deslize. */
  clearIntroEntry(): void {
    if (this.intro) this.intro = { bg1: null, bg3: this.intro.bg3 };
  }

  /** DrawMainBattleBackground: cenário da cena de volta ao BG3 (mapa zerado = overlay ativo de novo). */
  restoreBackground(): void {
    this.mem.vram16.fill(0, BG3_MAP, BG3_MAP + BG3_MAP_HALFWORDS);
    this.bg3Replaced = false;
    this.loadPalette(this.bg3Palette, this.scene.contest ? 0x10 : 0x20);
  }

  private vblank(): void {
    const { R, S } = this;
    S.Random();
    for (let bg = 0; bg < 4; bg++) {
      R.SetGpuReg(REG_BG0HOFS + bg * 4, R["gBattle_BG" + bg + "_X"]);
      R.SetGpuReg(REG_BG0HOFS + bg * 4 + 2, R["gBattle_BG" + bg + "_Y"]);
    }
    R.SetGpuReg(REG_WIN0H, R.gBattle_WIN0H);
    R.SetGpuReg(REG_WIN0V, R.gBattle_WIN0V);
    R.SetGpuReg(REG_WIN1H, R.gBattle_WIN1H);
    R.SetGpuReg(REG_WIN1V, R.gBattle_WIN1V);
    S.ProcessSpriteCopyRequests();
    S.TransferPlttBuffer();
    S.ScanlineEffect_InitHBlankDmaTransfer();
    // main.c VBlankIntr, depois do vblankCallback: fila de DMA3 (LoadBgTiles etc.) e Random
    S.ProcessDma3Requests();
    S.Random();
  }

  get animActive(): boolean {
    return !!this.G.gAnimScriptActive;
  }

  /** Golpe: battle_anim.c DoMoveAnim com gBattlerAttacker/gBattlerTarget. */
  launchMove(move: number, attacker: number, target: number, extra: { power?: number; damage?: number; turn?: number; friendship?: number; weather?: number } = {}): void {
    const { R, S, G } = this;
    R.gBattlerAttacker = attacker;
    R.gBattlerTarget = target;
    G.gAnimMovePower = extra.power ?? 0;
    G.gAnimMoveDmg = extra.damage ?? 0;
    if ("gAnimMoveTurn" in G) G.gAnimMoveTurn = extra.turn ?? 0;
    if ("gAnimFriendship" in G) G.gAnimFriendship = extra.friendship ?? 255;
    if ("gWeatherMoveAnim" in G) G.gWeatherMoveAnim = extra.weather ?? 0;
    S.DoMoveAnim(move);
  }

  /** Animação de tabela (battle_gfx_sfx_util.c InitAndLaunchSpecialAnimation / TryHandleLaunchBattleTableAnimation). */
  launchTable(table: "gBattleAnims_General" | "gBattleAnims_Special" | "gBattleAnims_StatusConditions", id: number, attacker: number, target: number, animArg = 0): void {
    const { R, S, G } = this;
    G.gBattleAnimAttacker = attacker;
    G.gBattleAnimTarget = target;
    R.gBattleSpritesDataPtr.animationData.animArg = animArg;
    S.LaunchBattleAnimation(R[table], id, 0);
  }

  /** Um quadro do jogo; devolve a imagem 240x160 mostrada depois do VBlank. */
  frame(): RgbaImage {
    this.tick();
    return this.render();
  }

  /**
   * Um quadro do jogo que não vai para o GIF: roda igual, mas a tela só faz as transferências de HBlank de cada linha
   * (o único efeito do desenho no estado). Guarda o começo do quadro para drawSkipped desenhá-lo depois, se for o
   * último. Com HBlank escrevendo fora dos registradores, desenha como sempre e devolve a imagem.
   */
  skipFrame(): RgbaImage | null {
    this.tick();
    if (!this.dma.hblankOnlyTo(this.mem.io)) return this.render();
    this.skipped = { io: this.mem.io16.slice(), hblank: this.dma.hblankPositions() };
    this.checkBg3();
    this.ppu.skip();
    return null;
  }

  /** O último quadro pulado, desenhado agora: as transferências de HBlank refeitas do começo dele, como no render. */
  drawSkipped(): RgbaImage {
    const skipped = this.skipped;
    if (!skipped) throw new Error("nenhum quadro pulado para desenhar");
    this.skipped = null;
    this.mem.io16.set(skipped.io);
    this.dma.seekHblank(skipped.hblank);
    return this.render();
  }

  private tick(): void {
    const { S, G } = this;
    if (G.gAnimScriptActive) G.gAnimScriptCallback();
    S.AnimateSprites();
    S.BuildOamBuffer();
    S.UpdatePaletteFade();
    S.RunTasks();
    this.vblank();
    this.frameCount++;
    this.skipped = null;
  }

  private checkBg3(): void {
    const vram = this.mem.vram16;
    if (!this.bg3Replaced) {
      for (let i = BG3_MAP; i < BG3_MAP + BG3_MAP_HALFWORDS; i++) {
        if (vram[i]) {
          this.bg3Replaced = true;
          break;
        }
      }
    }
  }

  render(): RgbaImage {
    this.checkBg3();
    if (this.intro) return this.ppu.render(this.R.gMain.oamBuffer, [this.bg0, this.intro.bg1, this.intro.bg2 ?? null, this.intro.bg3]);
    return this.ppu.render(this.R.gMain.oamBuffer, [this.bg0, null, null, this.bg3Replaced ? null : this.bg3]);
  }
}
