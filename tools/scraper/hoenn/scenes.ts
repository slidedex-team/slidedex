import path from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { paths } from "../../../src/shared/paths.js";
import { CContext, Parser, type TranslationUnit } from "../battle-anim/c/parser.js";
import { Preprocessor } from "../battle-anim/c/preprocessor.js";
import { Transpiler } from "../battle-anim/c/transpile.js";
import { DecompReader } from "../battle-anim/decompReader.js";
import { GraphicsBuilder, parseGraphicDefinitions, type BuiltGraphic, type GraphicDefinition } from "../battle-anim/graphics.js";

/**
 * As telas do Emerald que são um programa inteiro (a Roulette, as slots, a luta em Sootopolis): o C do jogo é
 * transpilado com o motor dele, como nas animações de batalha, e o bot roda as regras e o desenho do mesmo código
 * (src/modules/hoenn-scenes). O módulo fica em src/modules/battle-anim/generated e os gráficos em assets/hoenn/scenes.
 */
const SCENES = ["roulette", "slot_machine", "rayquaza_scene"].map((name) => "src/" + name + ".c");
const ENGINE = ["sprite", "task", "palette", "palette_util", "trig", "bg", "scanline_effect", "util", "random", "decompress", "dma3_manager", "math_util", "menu_helpers"].map((name) => "src/" + name + ".c");
/** O que o runtime chama direto no motor. */
const ENGINE_ROOTS = new Set([
  "ResetSpriteData", "AnimateSprites", "BuildOamBuffer", "ProcessSpriteCopyRequests", "FreeAllSpritePalettes", "gSprites", "gOamMatrices", "gOamLimit",
  "ResetTasks", "RunTasks", "CreateTask", "DestroyTask", "gTasks", "ResetPaletteFade", "UpdatePaletteFade", "TransferPlttBuffer", "LoadPalette", "gPaletteFade",
  "gPlttBufferUnfaded", "gPlttBufferFaded", "ScanlineEffect_Clear", "ScanlineEffect_Stop", "ScanlineEffect_InitHBlankDmaTransfer", "gScanlineEffect",
  "ProcessDma3Requests", "ClearDma3Requests", "ResetBgs", "CopyBgTilemapBufferToVram", "GetBgAttribute", "GetBgTilemapBuffer", "Random", "SeedRng", "gRngValue",
  "gDummySpriteAnimTable", "gDummySpriteAffineAnimTable", "gDummyOamData", "SpriteCallbackDummy", "ResetBgsAndClearDma3BusyFlags", "LoadBgTiles", "LoadBgTilemap",
]);
const OPAQUE = new Set(["DmaSet", "DmaSetUnchecked", "DmaStop", "INCBIN_U8", "INCBIN_U16", "INCBIN_U32", "INCGFX_U8", "INCGFX_U16", "INCGFX_U32"]);
/** Onde moram os gráficos que as telas usam de fora. */
const GRAPHICS_SOURCES = ["src/graphics.c", "src/data/graphics/pokemon.h", "src/anim_mon_front_pics.c", "src/data/graphics/slot_machine.h", "src/data/graphics/rayquaza_scene.h"];

export const SCENES_MODULE = path.join(paths.root, "src", "modules", "battle-anim", "generated", "emerald-scenes.ts");

/** A chave de um INCGFX/INCBIN no pacote: o arquivo e o que se pediu dele. */
const includeKey = (def: Pick<GraphicDefinition, "path" | "ext" | "options">) => [def.path, def.ext ?? "", def.options ?? ""].join("|");

export async function scrapeHoennScenes(): Promise<void> {
  const reader = DecompReader.open("pokeemerald");
  try {
    const ctx = new CContext();
    const units: TranslationUnit[] = [];
    const errors: string[] = [];
    for (const file of [...SCENES, ...ENGINE]) {
      const pp = new Preprocessor({ read: (f) => reader.read(f), includeDirs: ["include", "gflib"], opaque: OPAQUE, predefined: { NULL: "((void *)0)", INT_MAX: "2147483647", SHRT_MAX: "32767", USHRT_MAX: "65535", UCHAR_MAX: "255" } });
      units.push(new Parser(await pp.processFile(file), ctx).parseTranslationUnit(file, (message) => errors.push(file + ": " + message)));
    }
    const transpiler = new Transpiler(ctx, units);
    for (const tag of ["Main", "Pokemon"]) if (ctx.structs.has(tag)) transpiler.requireStruct(tag);
    const scenes = new Set(SCENES);
    const module = transpiler.transpile("// Gerado por tools/scraper/hoenn/scenes.ts: não editar.", (name, file) => scenes.has(file) || ENGINE_ROOTS.has(name));
    for (const warning of [...errors, ...module.warnings]) console.warn("  [scenes] " + warning);
    const externals = Object.fromEntries([...module.externals].map(([name, type]) => [name, type.k === "func" ? "f" : "d"]));
    await mkdir(path.dirname(SCENES_MODULE), { recursive: true });
    await writeFile(SCENES_MODULE, module.code + "\nexport const EXTERNALS = " + JSON.stringify(externals) + ";\n");

    const builder = new GraphicsBuilder(reader);
    const symbols: Record<string, { offset: number; length: number; elem: string; lz: boolean }> = {};
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const add = (key: string, def: GraphicDefinition, built: BuiltGraphic) => {
      const padded = new Uint8Array((built.data.length + 3) & ~3);
      padded.set(built.data);
      symbols[key] = { offset, length: built.data.length, elem: def.elem, lz: built.lz };
      chunks.push(padded);
      offset += padded.length;
    };
    for (const file of [...SCENES, ...GRAPHICS_SOURCES]) {
      const source = await reader.read(file);
      if (!source) continue;
      for (const def of parseGraphicDefinitions(source)) {
        const key = scenes.has(file) ? includeKey(def) : def.symbol;
        if (symbols[key] || (!scenes.has(file) && !(def.symbol in externals))) continue;
        // a cauda do Rayquaza que desce é a figura mais 12 bytes de lixo no fim, que o Makefile junta
        const picture = def.path.replace("rayquaza_tail_fix.4bpp", "rayquaza_tail.png");
        add(key, def, await builder.buildInclude(picture, picture === def.path ? def.ext : ".4bpp.lz", def.options));
      }
    }
    const dir = path.join(paths.assets, "hoenn", "scenes");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "graphics.bin"), Buffer.concat(chunks));
    await writeFile(path.join(dir, "graphics.json"), JSON.stringify({ symbols }));
    console.log("  scenes: " + module.functions.length + " funções, " + (module.code.length / 1e6).toFixed(2) + " MB de TS, " + Object.keys(symbols).length + " gráficos (" + (offset / 1e6).toFixed(2) + " MB)");
  } finally {
    reader.close();
  }
}
