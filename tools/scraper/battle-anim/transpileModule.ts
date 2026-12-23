import type { DecompRepo } from "../decomp/source.js";
import { CContext, Parser, type TranslationUnit } from "./c/parser.js";
import { Preprocessor } from "./c/preprocessor.js";
import { Transpiler, type TranspileResult } from "./c/transpile.js";
import type { DecompReader } from "./decompReader.js";

/** Arquivos de animação de batalha (todos os símbolos são raízes). */
const ANIM_FILES: Record<DecompRepo, string[]> = {
  pokeemerald: [
    "battle_anim", "battle_anim_bug", "battle_anim_dark", "battle_anim_dragon", "battle_anim_effects_1", "battle_anim_effects_2", "battle_anim_effects_3",
    "battle_anim_electric", "battle_anim_fight", "battle_anim_fire", "battle_anim_flying", "battle_anim_ghost", "battle_anim_ground", "battle_anim_ice",
    "battle_anim_mon_movement", "battle_anim_mons", "battle_anim_normal", "battle_anim_poison", "battle_anim_psychic", "battle_anim_rock",
    "battle_anim_smokescreen", "battle_anim_sound_tasks", "battle_anim_status_effects", "battle_anim_throw", "battle_anim_utility_funcs", "battle_anim_water",
  ].map((name) => "src/" + name + ".c"),
  pokefirered: [
    "battle_anim", "battle_anim_bug", "battle_anim_dark", "battle_anim_dragon", "battle_anim_effects_1", "battle_anim_effects_2", "battle_anim_effects_3",
    "battle_anim_electric", "battle_anim_fight", "battle_anim_fire", "battle_anim_flying", "battle_anim_ghost", "battle_anim_ground", "battle_anim_ice",
    "battle_anim_mon_movement", "battle_anim_mons", "battle_anim_normal", "battle_anim_poison", "battle_anim_psychic", "battle_anim_rock",
    "battle_anim_smokescreen", "battle_anim_sound_tasks", "battle_anim_special", "battle_anim_status_effects", "battle_anim_utility_funcs", "battle_anim_water",
  ].map((name) => "src/" + name + ".c"),
};

/**
 * Motor do jogo (gflib) transpilado junto: sprite.c (OAM, animações e afins), task.c, palette.c (fades), trig.c,
 * bg.c, scanline_effect.c, util.c, random.c, decompress.c e dma3_manager.c. Só entra o que for alcançável a partir
 * das animações ou das raízes de ENGINE_ROOTS (usadas pelo runtime).
 */
const ENGINE_FILES: Record<DecompRepo, string[]> = {
  pokeemerald: ["sprite", "task", "palette", "trig", "bg", "scanline_effect", "util", "random", "decompress", "dma3_manager", "math_util"].map((name) => "src/" + name + ".c"),
  pokefirered: ["sprite", "task", "palette", "trig", "bg", "scanline_effect", "util", "random", "decompress", "dma3_manager", "math_util", "blend_palette"].map((name) => "src/" + name + ".c"),
};

/** Funções/dados do motor chamados diretamente pelo runtime (loop de quadro e montagem da cena). */
const ENGINE_ROOTS = [
  "ResetSpriteData", "AnimateSprites", "BuildOamBuffer", "ProcessSpriteCopyRequests", "RequestSpriteCopy", "CreateSprite", "DestroySprite", "FreeAllSpritePalettes", "LoadSpriteSheet", "LoadSpritePalette",
  "AllocSpriteTiles", "FreeSpriteTilesByTag", "IndexOfSpritePaletteTag", "AllocSpritePalette", "ResetAllSprites", "ResetSpriteRange", "gReservedSpritePaletteCount",
  "gOamLimit", "gSprites", "gOamMatrices", "gOamMatrixAllocBitmap", "SetSubspriteTables", "StartSpriteAffineAnim", "StartSpriteAnim", "CalcCenterToCornerVec",
  "ResetTasks", "RunTasks", "CreateTask", "DestroyTask", "gTasks",
  "ResetPaletteFade", "UpdatePaletteFade", "TransferPlttBuffer", "LoadPalette", "FillPalette", "BlendPalettes", "BeginNormalPaletteFade", "gPlttBufferUnfaded",
  "gPlttBufferFaded", "gPaletteFade",
  "ScanlineEffect_Clear", "ScanlineEffect_Stop", "ScanlineEffect_InitHBlankDmaTransfer", "gScanlineEffect", "gScanlineEffectRegBuffers",
  "ResetBgs", "InitBgsFromTemplates", "SetBgAttribute", "GetBgAttribute", "ShowBg", "HideBg", "LoadBgTiles", "LoadBgTilemap", "SetBgTilemapBuffer",
  "CopyBgTilemapBufferToVram", "SetBgMode", "ChangeBgX", "ChangeBgY", "SetBgTilemapPalette", "InitBgFromTemplate", "UnsetBgTilemapBuffer",
  "ProcessDma3Requests", "ClearDma3Requests", "gSineTable", "gSineDegreeTable", "Random", "SeedRng", "gRngValue",
  "gDummySpriteAnimTable", "gDummySpriteAffineAnimTable", "gDummyOamData", "gDummySpriteTemplate", "SpriteCallbackDummy",
  "LoadCompressedSpriteSheet", "LoadCompressedSpritePalette", "LZDecompressWram", "LZDecompressVram",
];

/** Símbolos avulsos de outros arquivos da batalha (só estes viram raízes). */
const EXTRA: Record<DecompRepo, { file: string; symbols: string[]; /** só os símbolos da lista existem; o resto do arquivo continua externo */ only?: boolean }[]> = {
  pokeemerald: [
    { file: "src/battle_intro.c", symbols: ["DrawBattlerOnBg"] },
    { file: "src/battle_interface.c", symbols: ["UpdateOamPriorityInAllHealthboxes", "SetHealthboxSpriteInvisible", "SetHealthboxSpriteVisible"] },
    { file: "src/battle_gfx_sfx_util.c", symbols: ["ClearBehindSubstituteBit", "SpriteCB_SetInvisible"] },
    { file: "src/data.c", symbols: ["gOamData_BattleSpriteOpponentSide", "gOamData_BattleSpritePlayerSide", "gAffineAnims_BattleSpritePlayerSide", "gAffineAnims_BattleSpriteOpponentSide", "gAffineAnims_BattleSpriteContest", "gAnims_MonPic"] },
    // AnimTask_ThrowBall (battle_anim_throw.c) usa os templates e gráficos de bola de pokeball.c
    { file: "src/pokeball.c", symbols: ["gBallSpriteTemplates", "LoadBallGfx", "FreeBallGfx", "DoPokeballSendOutAnimation", "StartHealthboxSlideIn"] },
    // a entrada própria de cada espécie (o FireRed não tem)
    { file: "src/pokemon_animation.c", symbols: ["LaunchAnimationTaskForFrontSprite", "LaunchAnimationTaskForBackSprite", "GetSpeciesBackAnimSet"] },
    {
      file: "src/pokemon.c",
      symbols: ["BattleAnimateFrontSprite", "BattleAnimateBackSprite", "DoMonFrontSpriteAnimation", "HasTwoFramesAnimation", "Task_AnimateAfterDelay", "sMonFrontAnimIdsTable", "sMonAnimationDelayTable"],
      only: true,
    },
    { file: "src/battle_main.c", symbols: ["SpriteCB_OpponentMonFromBall", "SpriteCB_PlayerMonFromBall", "SpriteCB_WildMonAnimate", "SpriteCallbackDummy_2"], only: true },
  ],
  pokefirered: [
    { file: "src/battle_intro.c", symbols: ["CopyBattlerSpriteToBg", "SetAnimBgAttribute", "GetAnimBgAttribute"] },
    { file: "src/battle_interface.c", symbols: ["UpdateOamPriorityInAllHealthboxes", "SetHealthboxSpriteInvisible", "SetHealthboxSpriteVisible"] },
    { file: "src/battle_gfx_sfx_util.c", symbols: ["ClearBehindSubstituteBit", "SpriteCB_SetInvisible"] },
    { file: "src/data.c", symbols: ["gOamData_BattleSpriteOpponentSide", "gOamData_BattleSpritePlayerSide", "gAffineAnims_BattleSpritePlayerSide", "gAffineAnims_BattleSpriteOpponentSide", "gAffineAnims_BattleSpriteContest", "gAnims_MonPic"] },
    { file: "src/pokeball.c", symbols: ["gBallSpriteTemplates", "LoadBallGfx", "FreeBallGfx", "DoPokeballSendOutAnimation", "StartHealthboxSlideIn"] },
  ],
};

/** Structs instanciadas pelo runtime (estado da batalha que não está nos arquivos transpilados). */
const RUNTIME_STRUCTS = ["Main", "BattleSpriteData", "BattleSpriteInfo", "BattleHealthboxInfo", "BattleAnimationInfo", "MonSpritesGfx", "OamData", "BattleAnimBgData", "Pokemon", "DisableStruct", "BgTemplate"];

/**
 * Macros que viram chamadas ao runtime em vez de serem expandidas (hardware: DMA).
 * DmaSet cobre DmaCopy/DmaFill/DmaClear*.
 */
const OPAQUE = new Set(["DmaSet", "DmaSetUnchecked", "DmaStop", "INCBIN", "INCBIN_U8", "INCBIN_U16", "INCBIN_U32", "INCBIN_S8", "INCBIN_S16", "INCBIN_S32", "INCGFX_U8", "INCGFX_U16", "INCGFX_U32"]);

/** <limits.h> (não existe no decomp; vem do toolchain). */
const LIMITS: Record<string, string> = {
  CHAR_BIT: "8", SCHAR_MIN: "(-128)", SCHAR_MAX: "127", UCHAR_MAX: "255", SHRT_MIN: "(-32768)", SHRT_MAX: "32767", USHRT_MAX: "65535",
  INT_MIN: "(-2147483647-1)", INT_MAX: "2147483647", UINT_MAX: "4294967295U", LONG_MIN: "(-2147483647-1)", LONG_MAX: "2147483647", ULONG_MAX: "4294967295U",
};

export interface BattleAnimModule extends TranspileResult {
  files: string[];
}

export async function transpileBattleAnimModule(reader: DecompReader, header: string): Promise<BattleAnimModule> {
  const repo = reader.repo;
  const ctx = new CContext();
  const units: TranslationUnit[] = [];
  const parseErrors: string[] = [];
  const extras = EXTRA[repo];
  const files = [...ANIM_FILES[repo], ...ENGINE_FILES[repo], ...extras.map((e) => e.file)];
  for (const file of files) {
    const pp = new Preprocessor({
      read: (f) => reader.read(f),
      includeDirs: ["include", "gflib"],
      opaque: OPAQUE,
      predefined: { NULL: "((void *)0)", ...LIMITS },
    });
    const tokens = await pp.processFile(file);
    const unit = new Parser(tokens, ctx).parseTranslationUnit(file, (message) => parseErrors.push(file + ": " + message));
    const only = extras.find((e) => e.file === file && e.only)?.symbols;
    units.push(only ? { ...unit, functions: unit.functions.filter((f) => only.includes(f.name)), globals: unit.globals.filter((g) => only.includes(g.name)) } : unit);
  }
  const tr = new Transpiler(ctx, units);
  for (const tag of RUNTIME_STRUCTS) if (ctx.structs.has(tag)) tr.requireStruct(tag);
  const animFiles = new Set(ANIM_FILES[repo]);
  const engineRoots = new Set(ENGINE_ROOTS);
  const extraRoots = new Map(extras.map((e) => [e.file, new Set(e.symbols)]));
  const result = tr.transpile(header, (name, file) => animFiles.has(file) || engineRoots.has(name) || (extraRoots.get(file)?.has(name) ?? false));
  return { ...result, warnings: [...parseErrors, ...result.warnings], files };
}
