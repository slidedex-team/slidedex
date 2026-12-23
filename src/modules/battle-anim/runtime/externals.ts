/**
 * Símbolos externos do código transpilado (o que no jogo vem de battle_main.c, battle_controller_*.c, gpu_regs.c,
 * m4a.c, pokemon.c, libagbsyscall etc.). Estado da batalha e hardware ficam aqui; som é no-op (o GIF não tem
 * áudio) e funções de UI fora da animação devolvem valores neutros. Qualquer externo sem implementação lança
 * Unsupported quando usado, e a animação cai no fallback (src/modules/battle-anim/index.ts).
 */
import { ArcTan2, CpuFastSet, CpuSet, DmaController, LZ77UnComp, ObjAffineSet, bytesOf, lz77Literal } from "./bios.js";
import { coreOps, makeRef, Memory, Ptr, Unsupported } from "./memory.js";

export interface GraphicEntry {
  offset: number;
  length: number;
  elem: "u8" | "u16" | "u32";
  lz: boolean;
}

export interface GraphicsPack {
  data: Uint8Array;
  symbols: Record<string, GraphicEntry>;
}

export interface ScriptPack {
  script: Uint8Array;
  symbols: string[];
  labels: Record<string, number>;
  tables: Record<string, number[]>;
}

/** Ganchos do motor (machine.ts) chamados por externos. */
export interface RuntimeHooks {
  /** DrawMainBattleBackground (battle_bg.c): volta o cenário da cena para o BG3 */
  restoreBackground(): void;
  /** paleta (BGR555) do batalhador que tem esta espécie, para GetMonSpritePalFromSpeciesAndPersonality */
  paletteForSpecies(species: number): Uint16Array | null;
}

/** Dados de Pokémon lidos por GetMonData (constants/pokemon.h: MON_DATA_*). */
export interface MonInfo {
  species: number;
  personality: number;
  otId: number;
  level: number;
  hp: number;
  maxHp: number;
  /** item da bola em que veio (MON_DATA_POKEBALL); a saída da bola usa os gráficos dela */
  ball?: number;
  /** índice da natureza (GetNature) */
  nature?: number;
}

const MON_DATA_PERSONALITY = 0;
const MON_DATA_OT_ID = 1;
const MON_DATA_SPECIES = 11;
const MON_DATA_POKEBALL = 38;
/** items.h ITEM_POKE_BALL */
const ITEM_POKE_BALL = 4;
const MON_DATA_IS_EGG = 45;
const MON_DATA_LEVEL = 56;
const MON_DATA_HP = 57;
const MON_DATA_MAX_HP = 58;
const MON_DATA_SPECIES_OR_EGG = 65;

const VIEW = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array } as const;

function typed(bytes: Uint8Array, elem: "u8" | "u16" | "u32"): Uint8Array | Uint16Array | Uint32Array {
  const ctor = VIEW[elem];
  const size = Math.ceil(bytes.length / ctor.BYTES_PER_ELEMENT) * ctor.BYTES_PER_ELEMENT;
  const copy = new Uint8Array(Math.max(size, ctor.BYTES_PER_ELEMENT));
  copy.set(bytes);
  return new ctor(copy.buffer);
}

function copyBytes(dest: unknown, src: unknown, n: number): void {
  const d = bytesOf(dest);
  const s = bytesOf(src);
  if (d && s) {
    d.u8.set(s.u8.subarray(s.off, s.off + n), d.off);
    return;
  }
  if (dest instanceof Ptr && src instanceof Ptr) for (let i = 0; i < n; i++) dest.a[dest.o + i] = src.a[src.o + i];
}

export interface RuntimeOptions {
  mem: Memory;
  dma: DmaController;
  graphics: GraphicsPack;
  scripts: ScriptPack;
  externals: Record<string, "f" | "d">;
  hooks: RuntimeHooks;
}

/**
 * Monta o objeto R. Dados mutáveis (gBattle_BG1_X, gBattleTypeFlags...) são propriedades simples; gráficos são
 * resolvidos sob demanda (getter que se substitui pelo valor).
 */
export function createRuntime(opts: RuntimeOptions): Record<string, any> {
  const { mem, dma, graphics, scripts, hooks } = opts;
  const R: Record<string, any> = coreOps(mem);
  const monInfo = new WeakMap<object, MonInfo>();
  const noop = () => 0;
  const monFromBall = (sprite: { affineAnimEnded: number; callback: unknown }) => {
    if (sprite.affineAnimEnded) sprite.callback = noop;
  };

  const gpu = mem.io16;
  Object.assign(R, {
    monInfo,
    // gpu_regs.c: o jogo bufferiza até o VBlank; aqui a escrita é direta (diferença de no máximo um quadro)
    SetGpuReg: (offset: number, value: number) => void (gpu[offset >> 1] = value & 0xffff),
    GetGpuReg: (offset: number) => gpu[offset >> 1]!,
    SetGpuRegBits: (offset: number, mask: number) => void (gpu[offset >> 1] = gpu[offset >> 1]! | (mask & 0xffff)),
    ClearGpuRegBits: (offset: number, mask: number) => void (gpu[offset >> 1] = gpu[offset >> 1]! & ~mask),
    DmaSet: (num: number, src: unknown, dest: unknown, control: number) => dma.set(num, src, dest, control),
    DmaStop: (num: number) => dma.stop(num),
    CpuSet,
    CpuFastSet,
    LZ77UnCompVram: LZ77UnComp,
    LZ77UnCompWram: LZ77UnComp,
    ArcTan2,
    ObjAffineSet,
    AllocZeroed: (size: number) => new Ptr(new Uint8Array(Math.max(4, (size + 3) & ~3)), 0),
    Alloc: (size: number) => new Ptr(new Uint8Array(Math.max(4, (size + 3) & ~3)), 0),
    Free: noop,
    memcpy: (dest: unknown, src: unknown, n: number) => (copyBytes(dest, src, n), dest),
    memset: (dest: unknown, value: number, n: number) => {
      const d = bytesOf(dest);
      if (d) d.u8.fill(value & 0xff, d.off, d.off + n);
      else if (dest instanceof Ptr) for (let i = 0; i < n; i++) dest.a[dest.o + i] = value;
      return dest;
    },
    abs: Math.abs,
    // &externo: referência a uma propriedade de R
    eref: (name: string) => {
      const value = R[name];
      if (value instanceof Ptr) return value;
      if (ArrayBuffer.isView(value) || Array.isArray(value)) return new Ptr(value as never, 0);
      if (value && typeof value === "object") return value;
      return makeRef(() => R[name], (v) => (R[name] = v));
    },
    _: (s: unknown) => s,
    // som (m4a.c / sound.c): sem áudio
    PlaySE: noop, PlaySE12WithPanning: noop, PlaySE1WithPanning: noop, PlaySE2WithPanning: noop, SE12PanpotControl: noop,
    PlayCry_ByMode: noop, PlayCry_DuckNoRestore: noop, PlayCry_ReleaseDouble: noop, StopCryAndClearCrySongs: noop,
    IsSEPlaying: noop, IsCryPlaying: noop, IsBGMPlaying: noop, IsCryPlayingOrClearCrySongs: noop,
    m4aMPlayAllStop: noop, m4aMPlayStop: noop, m4aMPlayVolumeControl: noop,
    gMPlayInfo_BGM: {}, gMPlayInfo_SE1: {}, gMPlayInfo_SE2: {},
    // pokemon.c
    GetMonData2: (mon: object, field: number) => monField(mon, field),
    GetMonData3: (mon: object, field: number) => monField(mon, field),
    GetMonData: (mon: object, field: number) => monField(mon, field),
    SetMonData: noop,
    GetMonGender: noop,
    SpeciesToNationalPokedexNum: (species: number) => species,
    GetSetPokedexFlag: noop,
    IsSpeciesNotUnown: (species: number) => (species !== 201 ? 1 : 0),
    ShouldIgnoreDeoxysForm: noop,
    DrawSpindaSpots: noop,
    UpdateMonIconFrame: noop,
    GetMonSpritePalFromSpeciesAndPersonality: (species: number) => lzPalette(species),
    GetMonFrontSpritePal: (mon: object) => lzPalette(monField(mon, MON_DATA_SPECIES)),
    CheckBattleTypeGhost: noop,
    // battle_bg.c
    DrawMainBattleBackground: () => hooks.restoreBackground(),
    LoadContestBgAfterMoveAnim: noop,
    // janelas/texto (só usados fora das animações de golpe)
    AddWindow: () => 0, RemoveWindow: noop, FillWindowPixelBuffer: noop, GetWindowAttribute: noop, AddTextPrinterParameterized4: noop,
    StringCompare: noop, StringCopy: (dest: unknown) => dest, StringGet_Nickname: (dest: unknown) => dest,
    // a natureza escolhe a variação da entrada de costas (LaunchAnimationTaskForBackSprite)
    GetNature: (mon: object) => monInfo.get(mon)?.nature ?? 0,
    PlayCry_Normal: noop,
    gHitMarker: 0,
    // battle_main.c SpriteCB_{Opponent,Player}MonFromBall do FireRed: esperam o crescimento (BATTLER_AFFINE_EMERGE)
    // acabar. Os do Emerald, que emendam a entrada de cada espécie, vêm transpilados.
    SpriteCB_OpponentMonFromBall: monFromBall,
    SpriteCB_PlayerMonFromBall: monFromBall,
    SpriteCB_PlayerThrowInit: noop, UpdatePlayerPosInThrowAnim: noop, SpriteCB_TrainerThrowObject: noop,
    INCBIN_U8: () => new Uint8Array(4), INCBIN_U16: () => new Uint16Array(2), INCBIN_U32: () => new Uint32Array(1),
    INCGFX_U8: () => new Uint8Array(4), INCGFX_U16: () => new Uint16Array(2), INCGFX_U32: () => new Uint32Array(1),
    // estado da batalha (battle_main.c)
    gBattle_BG0_X: 0, gBattle_BG0_Y: 0, gBattle_BG1_X: 0, gBattle_BG1_Y: 0, gBattle_BG2_X: 0, gBattle_BG2_Y: 0, gBattle_BG3_X: 0, gBattle_BG3_Y: 0,
    gBattle_WIN0H: 0, gBattle_WIN0V: 0, gBattle_WIN1H: 0, gBattle_WIN1V: 0,
    gBattleTypeFlags: 0, gBattlersCount: 2, gBattlerAttacker: 0, gBattlerTarget: 1, gEffectBattler: 0, gLastUsedItem: 0, gDoingBattleAnim: 0,
    gBattleTerrain: 0, gBattleEnvironment: 0,
    gBattlerPositions: Uint8Array.from([0, 1, 2, 3]),
    gBattlerPartyIndexes: new Uint16Array(4),
    gBattlerSpriteIds: new Uint8Array(4),
    gHealthboxSpriteIds: new Uint8Array(4),
    gBattleMonForms: new Uint8Array(4),
    gTransformedPersonalities: new Uint32Array(4),
    gBattleCommunication: new Uint8Array(8),
    gDecompressionBuffer: new Uint8Array(0x4000),
    // battle_main.c AllocateBattleResources: ponteiros alocados (AllocZeroed 0x2000 / 0x1000)
    gBattleAnimBgTileBuffer: new Ptr(new Uint8Array(0x2000), 0),
    gBattleAnimBgTilemapBuffer: new Ptr(new Uint16Array(0x800), 0),
    gDisplayedStringBattle: new Uint8Array(300),
    gContestResources: null,
    gSaveBlock2Ptr: {},
    gBattleStruct: {},
  });

  function monField(mon: object, field: number): number {
    const info = monInfo.get(mon);
    if (!info) return 0;
    switch (field) {
      case MON_DATA_PERSONALITY: return info.personality;
      case MON_DATA_OT_ID: return info.otId;
      case MON_DATA_SPECIES:
      case MON_DATA_SPECIES_OR_EGG: return info.species;
      case MON_DATA_IS_EGG: return 0;
      case MON_DATA_LEVEL: return info.level;
      case MON_DATA_HP: return info.hp;
      case MON_DATA_MAX_HP: return info.maxHp;
      case MON_DATA_POKEBALL: return info.ball ?? ITEM_POKE_BALL;
      default: return 0;
    }
  }

  function lzPalette(species: number): Ptr {
    const pal = hooks.paletteForSpecies(species) ?? new Uint16Array(16);
    return new Ptr(lz77Literal(new Uint8Array(pal.buffer, pal.byteOffset, 32)), 0);
  }

  // tabelas e labels do script (gBattleAnims_*, gMovesWithQuietBGM)
  for (const [name, offsets] of Object.entries(scripts.tables)) R[name] = offsets.map((o) => new Ptr(scripts.script, o));
  for (const [name, offset] of Object.entries(scripts.labels)) {
    if (name in R) continue;
    // extern const u16 gMovesWithQuietBGM[]: o código indexa direto, então vira um array (view sobre o bytecode)
    const at = scripts.script.byteOffset + offset;
    R[name] = at % 2 === 0 ? new Uint16Array(scripts.script.buffer, at, (scripts.script.length - offset) >> 1) : scripts.script.subarray(offset);
  }

  // gráficos sob demanda
  const lazy = (name: string, make: () => unknown) =>
    Object.defineProperty(R, name, {
      configurable: true,
      enumerable: true,
      get() {
        const value = make();
        Object.defineProperty(R, name, { value, writable: true, configurable: true, enumerable: true });
        return value;
      },
      set(v) {
        Object.defineProperty(R, name, { value: v, writable: true, configurable: true, enumerable: true });
      },
    });
  for (const [name, entry] of Object.entries(graphics.symbols)) {
    if (name in R) continue;
    lazy(name, () => {
      const raw = graphics.data.subarray(entry.offset, entry.offset + entry.length);
      return typed(entry.lz ? lz77Literal(raw) : raw, entry.elem);
    });
  }

  // externos restantes: pics de Pokémon viram imagem vazia; o resto lança Unsupported ao ser usado
  for (const [name, kind] of Object.entries(opts.externals)) {
    if (name in R) continue;
    if (/^gMon(Still)?(Front|Back)Pic_/.test(name)) {
      lazy(name, () => typed(lz77Literal(new Uint8Array(0x800)), "u32"));
      continue;
    }
    if (kind === "f") {
      R[name] = () => {
        throw new Unsupported(name);
      };
      continue;
    }
    Object.defineProperty(R, name, {
      configurable: true,
      enumerable: true,
      get() {
        throw new Unsupported(name);
      },
      set(v) {
        Object.defineProperty(R, name, { value: v, writable: true, configurable: true, enumerable: true });
      },
    });
  }
  return R;
}
