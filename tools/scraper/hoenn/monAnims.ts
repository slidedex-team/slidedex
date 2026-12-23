import path from "node:path";
import { pathToFileURL } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";
import { paths } from "../../../src/shared/paths.js";
import { DmaController } from "../../../src/modules/battle-anim/runtime/bios.js";
import { createRuntime } from "../../../src/modules/battle-anim/runtime/externals.js";
import { Memory, Ptr, sarr } from "../../../src/modules/battle-anim/runtime/memory.js";
import { CContext, Parser, type TranslationUnit } from "../battle-anim/c/parser.js";
import { Preprocessor } from "../battle-anim/c/preprocessor.js";
import { Transpiler } from "../battle-anim/c/transpile.js";
import { DecompReader } from "../battle-anim/decompReader.js";
import { parseDefines } from "../decomp/cparse.js";
import { HoennArea, crop, renderSprite } from "./kit.js";

/**
 * As animações de entrada dos Pokémon do Emerald (pokemon_animation.c): o C do jogo é transpilado e cada animação usada
 * de frente roda uma vez, quadro a quadro, e fica gravada como [x, y, a, b, c, d, cor, força], sem as repetições do fim:
 *  - x, y: quanto o centro do sprite anda;
 *  - a, b, c, d: a matriz do OAM (8.8; 256,0,0,256 é o tamanho normal e 0,0,0,0 é invisível);
 *  - cor, força: BlendPalette (0 a 16) na cor de "colors".
 * De cada espécie saem a animação (sMonFrontAnimIdsTable), a espera (sMonAnimationDelayTable) e os quadros da figura
 * (front_pic_anims.h), e o segundo quadro da figura vai para assets/hoenn/mon-anims.
 */
const FILES = ["src/pokemon_animation.c", "src/sprite.c", "src/task.c", "src/trig.c", "src/palette.c", "src/math_util.c"];
const OPAQUE = new Set(["DmaSet", "DmaSetUnchecked", "DmaStop", "INCBIN_U8", "INCBIN_U16", "INCBIN_U32", "INCGFX_U8", "INCGFX_U16", "INCGFX_U32"]);
const ROOTS = new Set(["sMonAnimFunctions", "ResetSpriteData", "AnimateSprites", "BuildOamBuffer", "CreateSprite", "ResetTasks", "RunTasks", "gSprites", "gOamMatrices", "SpriteCallbackDummy", "gDummySpriteAnimTable", "gDummySpriteAffineAnimTable"]);
const MAX_FRAMES = 1200;
/** HasTwoFramesAnimation: estes não têm o segundo quadro. */
const ONE_FRAME = new Set(["CASTFORM", "DEOXYS", "SPINDA", "UNOWN"]);

type Frame = [number, number, number, number, number, number, number, number];

async function loadModule(reader: DecompReader): Promise<{ default: (R: unknown) => any; EXTERNALS: Record<string, "f" | "d"> }> {
  const ctx = new CContext();
  const units: TranslationUnit[] = [];
  const errors: string[] = [];
  for (const file of FILES) {
    const pp = new Preprocessor({ read: (f) => reader.read(f), includeDirs: ["include", "gflib"], opaque: OPAQUE, predefined: { NULL: "((void *)0)" } });
    units.push(new Parser(await pp.processFile(file), ctx).parseTranslationUnit(file, (message) => errors.push(file + ": " + message)));
  }
  const transpiler = new Transpiler(ctx, units);
  transpiler.requireStruct("Main");
  const module = transpiler.transpile("// pokemon_animation.c", (name) => ROOTS.has(name));
  for (const warning of [...errors, ...module.warnings]) console.warn("  [mon-anims] " + warning);
  const kinds = Object.fromEntries([...module.externals].map(([name, type]) => [name, type.k === "func" ? "f" : "d"]));
  const file = path.join(paths.cache, "hoenn-mon-anims.ts");
  await mkdir(paths.cache, { recursive: true });
  await writeFile(file, module.code + "\nexport const EXTERNALS = " + JSON.stringify(kinds) + ";\n");
  return import(pathToFileURL(file).href);
}

/** Roda uma animação num sprite de 64x64, com as mesmas variáveis que Task_HandleMonAnimation prepara. */
function record(module: Awaited<ReturnType<typeof loadModule>>, id: number, color: (value: number) => number): Frame[] {
  const mem = new Memory();
  let blend: [number, number] = [0, 0];
  const R = createRuntime({
    mem,
    dma: new DmaController(mem),
    graphics: { data: new Uint8Array(4), symbols: {} } as never,
    scripts: { script: new Uint8Array(4), symbols: [], labels: {}, tables: {} } as never,
    externals: module.EXTERNALS,
    hooks: { restoreBackground: () => undefined, paletteForSpecies: () => null },
  });
  R.BlendPalette = (_offset: number, _count: number, level: number, to: number) => (blend = level ? [color(to), level] : [0, 0]);
  const { symbols: S, globals: G, structs } = module.default(R);
  R.gMain = structs.Main();
  S.ResetSpriteData();
  S.ResetTasks();
  const oam = { y: 0, affineMode: 0, objMode: 0, mosaic: 0, bpp: 0, shape: 0, x: 0, matrixNum: 0, size: 3, tileNum: 0, priority: 0, paletteNum: 0, affineParam: 0 };
  const template = { tileTag: 0xffff, paletteTag: 0xffff, oam, anims: S.gDummySpriteAnimTable ?? G.gDummySpriteAnimTable, images: sarr([{ data: new Ptr(new Uint8Array(0x800), 0), size: 0x800 }])[0], affineAnims: S.gDummySpriteAffineAnimTable ?? G.gDummySpriteAffineAnimTable, callback: S.SpriteCallbackDummy };
  const sprite = G.gSprites[S.CreateSprite(template, 120, 80, 0)];
  sprite.data[1] = 1;
  sprite.callback = S.sMonAnimFunctions[id];
  const frames: Frame[] = [];
  while (sprite.callback !== S.SpriteCallbackDummy) {
    if (frames.length >= MAX_FRAMES) throw new Error("A animação " + id + " não acaba");
    S.RunTasks();
    S.AnimateSprites();
    // WaitAnimEnd também espera os quadros da figura; aqui só interessa o movimento
    sprite.animEnded = 1;
    S.BuildOamBuffer();
    const affine = sprite.oam.affineMode !== 0;
    const half = sprite.oam.affineMode === 3 ? 64 : 32;
    const m = sprite.invisible ? { a: 0, b: 0, c: 0, d: 0 } : affine ? G.gOamMatrices[sprite.oam.matrixNum] : { a: 256, b: 0, c: 0, d: 256 };
    frames.push([sprite.x + sprite.x2 + sprite.centerToCornerVecX + half - 120, sprite.y + sprite.y2 + sprite.centerToCornerVecY + half - 80, m.a, m.b, m.c, m.d, ...blend]);
  }
  while (frames.length > 1 && frames.at(-1)!.join() === frames.at(-2)!.join()) frames.pop();
  return frames;
}

export async function scrapeHoennMonAnims(): Promise<void> {
  const reader = DecompReader.open("pokeemerald");
  try {
    const module = await loadModule(reader);
    const area = await HoennArea.open("mon-anims");
    const ids = parseDefines(await reader.requireText("include/pokemon_animation.h"));
    const pokemon = await reader.requireText("src/pokemon.c");
    const table = (name: string) => {
      const start = pokemon.indexOf(name + "[NUM_SPECIES - 1] =\n");
      if (start < 0) throw new Error("Tabela ausente: " + name);
      return new Map([...pokemon.slice(start, pokemon.indexOf("};", start)).matchAll(/\[SPECIES_(\w+) - 1\]\s*=\s*(\w+)/g)].map((m) => [m[1]!, m[2]!]));
    };
    const animOf = table("sMonFrontAnimIdsTable");
    const delayOf = table("sMonAnimationDelayTable");
    const pictures = await reader.requireText("src/data/pokemon_graphics/front_pic_anims.h");
    const animName = new Map([...pictures.matchAll(/\[SPECIES_(\w+)\]\s*=\s*sAnims_(\w+)/g)].map((m) => [m[1]!, m[2]!]));
    const picture = new Map([...pictures.matchAll(/sAnim_(\w+)_1\[\] =\s*\{([^}]*)\}/g)].map((m) => [m[1]!, [...m[2]!.matchAll(/ANIMCMD_FRAME\((\d+), (\d+)\)/g)].map((f) => [Number(f[1]), Number(f[2])])]));
    const files = new Map([...(await reader.requireText("src/anim_mon_front_pics.c")).matchAll(/gMonFrontPic_(\w+)\[\] = INCGFX_U32\("graphics\/pokemon\/([^"]+)\/anim_front\.png"/g)].map((m) => [m[1]!, m[2]!]));
    const pics = new Map([...(await reader.requireText("src/data/pokemon_graphics/front_pic_table.h")).matchAll(/SPECIES_SPRITE\((\w+), gMonFrontPic_(\w+)\)/g)].map((m) => [m[1]!, m[2]!]));
    const dex = parseDefines(await reader.requireText("include/constants/pokedex.h"));

    const colors: number[][] = [];
    const color = (value: number) => {
      const rgb = [value & 31, (value >> 5) & 31, (value >> 10) & 31];
      const at = colors.findIndex((c) => c.join() === rgb.join());
      return at >= 0 ? at : colors.push(rgb) - 1;
    };
    const anims: Record<string, Frame[]> = {};
    const species: Record<string, { anim: number; delay?: number; picture?: number[][] }> = {};
    for (const [name, anim] of animOf) {
      const national = dex.get("NATIONAL_DEX_" + name);
      if (!national) continue;
      const id = ids.get(anim);
      if (id === undefined) throw new Error("Animação desconhecida: " + anim);
      anims[id] ??= record(module, id, color);
      const two = !ONE_FRAME.has(name);
      const delay = Number(delayOf.get(name) ?? 0);
      species[national] = { anim: id, ...(delay ? { delay } : {}), ...(two ? { picture: picture.get(animName.get(name)!)! } : {}) };
      if (!two) continue;
      if (!species[national]!.picture) throw new Error("Sem quadros: " + name);
      const dir = "graphics/pokemon/" + files.get(pics.get(name)!)!;
      const sheet = await area.png(dir + "/anim_front.png");
      const file = String(national).padStart(3, "0");
      for (const [pal, suffix] of [["normal", ""], ["shiny", "-shiny"]] as const) await area.write(file + suffix + ".png", crop(renderSprite(sheet, (await area.pal(dir + "/" + pal + ".pal"))[0]!), 0, 64, 64, 64));
    }
    await area.manifest({ colors, anims, species });
  } finally {
    reader.close();
  }
}
