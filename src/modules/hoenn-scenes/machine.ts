import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import type { RgbaImage } from "../battle-render/image.js";
import { BgAffineSet, DmaController, LZ77UnComp, bytesOf, lz77Literal } from "../battle-anim/runtime/bios.js";
import { createRuntime, type GraphicsPack } from "../battle-anim/runtime/externals.js";
import type { GeneratedModule } from "../battle-anim/runtime/machine.js";
import { Memory, Ptr } from "../battle-anim/runtime/memory.js";
import { Ppu } from "../battle-anim/runtime/ppu.js";

/**
 * Roda uma tela do Emerald que é um programa inteiro (roulette.c, slot_machine.c, rayquaza_scene.c), transpilada por
 * tools/scraper/hoenn/scenes.ts, com o laço do jogo: gMain.callback2, o callback de VBlank e a fila de DMA. Mesma
 * semente, mesmo estado e mesmos botões dão sempre o mesmo resultado, então o GIF pode ser desenhado depois da jogada.
 */
export const KEY = { A: 1, B: 2, SELECT: 4, START: 8, RIGHT: 16, LEFT: 32, UP: 64, DOWN: 128, R: 256 } as const;

export interface ScenePacks {
  module: GeneratedModule;
  graphics: GraphicsPack;
}

let packs: Promise<ScenePacks> | undefined;

/** O módulo e os gráficos que "hoenn-screens scenes" gera (fora do git). */
export function loadScenePacks(): Promise<ScenePacks> {
  packs ??= (async () => {
    const specifier = "../battle-anim/generated/emerald-scenes.js";
    const dir = paths.resolve("assets/hoenn/scenes") + "/";
    const [module, bin, index] = await Promise.all([import(specifier) as Promise<GeneratedModule>, readFile(dir + "graphics.bin"), readFile(dir + "graphics.json", "utf8")]);
    return { module, graphics: { data: new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), symbols: (JSON.parse(index) as Pick<GraphicsPack, "symbols">).symbols } };
  })();
  packs.catch(() => (packs = undefined));
  return packs;
}

export interface SceneOptions {
  seed: number;
  /** Os símbolos que cada tela lê ou chama fora dela (GetCoins, gLocalTime, a equipe...). */
  externals?: Record<string, unknown>;
}

const noop = () => 0;
/** O texto de R.str e das strings do jogo: até o 0xff. */
function text(p: unknown): string {
  const bytes = bytesOf(p);
  if (!bytes) return "";
  const end = bytes.u8.indexOf(0xff, bytes.off);
  return String.fromCharCode(...bytes.u8.subarray(bytes.off, end < 0 ? undefined : end));
}

export class SceneMachine {
  readonly mem = new Memory();
  private readonly dma = new DmaController(this.mem);
  private readonly ppu = new Ppu(this.mem, this.dma);
  readonly R: Record<string, any>;
  readonly S: Record<string, any>;
  readonly G: Record<string, any>;
  /** A mensagem na janela de texto (o nome da string do jogo), que a tela escreve em português por cima. */
  message: string | null = null;
  /** A resposta da pergunta SIM/NÃO aberta (0 sim, 1 não); sem resposta, ela continua na tela. */
  answer: 0 | 1 | null = null;
  frames = 0;

  constructor({ module, graphics }: ScenePacks, options: SceneOptions) {
    const { mem } = this;
    this.R = createRuntime({
      mem,
      dma: this.dma,
      graphics,
      scripts: { script: new Uint8Array(4), symbols: [], labels: {}, tables: {} },
      externals: module.EXTERNALS,
      hooks: { restoreBackground: () => undefined, paletteForSpecies: () => null },
    });
    const { R } = this;
    const scheduled = new Set<number>();
    const say = (_window: number, _font: number, message: unknown) => {
      this.message = text(message);
    };
    const clear = () => {
      this.message = null;
    };
    const included = (path: unknown, ext?: unknown, opts?: unknown) => {
      const key = [text(path), ext ? text(ext) : "", opts ? text(opts) : ""].join("|");
      const entry = graphics.symbols[key];
      if (!entry) throw new Error("Gráfico fora do pacote: " + key);
      const raw = graphics.data.slice(entry.offset, entry.offset + entry.length);
      const bytes = entry.lz ? lz77Literal(raw) : raw;
      const padded = new Uint8Array((bytes.length + 3) & ~3);
      padded.set(bytes);
      return entry.elem === "u32" ? new Uint32Array(padded.buffer) : entry.elem === "u16" ? new Uint16Array(padded.buffer) : padded;
    };
    const blend = (toward: boolean) => (index: number, r: number, g: number, b: number) => {
      const color = this.G.gPlttBufferUnfaded[index];
      const mixed = [r, g, b].map((amount, i) => {
        const channel = (color >> (i * 5)) & 31;
        return toward ? channel + (((31 - channel) * amount) >> 4) : channel - ((channel * amount) >> 4);
      });
      this.G.gPlttBufferFaded[index] = mixed[0]! | (mixed[1]! << 5) | (mixed[2]! << 10);
    };
    // as strings do jogo chegam às janelas pelo nome
    for (const name of Object.keys(module.EXTERNALS)) if (/^(Roulette_Text_|gText_)/.test(name)) R[name] = R.str(name).a;
    Object.assign(R, {
      INCGFX_U8: included, INCGFX_U16: included, INCGFX_U32: included, INCBIN_U8: included, INCBIN_U16: included, INCBIN_U32: included,
      gStringVar1: new Uint8Array(256), gStringVar4: new Uint8Array(1000), gFieldCallback: null, gSpecialVar_0x8004: 0,
      SetVBlankCallback: (callback: unknown) => void (R.gMain.vblankCallback = callback),
      SetHBlankCallback: (callback: unknown) => void (R.gMain.hblankCallback = callback),
      SetMainCallback2: (callback: unknown) => {
        R.gMain.callback2 = callback;
        R.gMain.state = 0;
      },
      EnableInterrupts: noop, DisableInterrupts: noop, RtcCalcLocalTime: noop, BgAffineSet,
      CB2_ReturnToField: noop, FieldCB_ContinueScriptHandleMusic: noop,
      malloc_and_decompress: (src: unknown) => {
        const { u8, off } = bytesOf(src)!;
        const out = new Ptr(new Uint8Array((u8[off + 1]! | (u8[off + 2]! << 8) | (u8[off + 3]! << 16)) + 4), 0);
        LZ77UnComp(src, out);
        return out;
      },
      DecompressAndCopyTileDataToVram: (bg: number, src: unknown, _size: number, offset: number, mode: number) => {
        const data = R.malloc_and_decompress(src);
        const size = data.a.length - 4;
        return mode ? this.S.LoadBgTilemap(bg, data, size, offset) : this.S.LoadBgTiles(bg, data, size, offset);
      },
      ResetTempTileDataBuffers: noop, FreeTempTileDataBuffersIfPossible: noop,
      ClearScheduledBgCopiesToVram: () => scheduled.clear(),
      ScheduleBgCopyTilemapToVram: (bg: number) => void scheduled.add(bg),
      DoScheduledBgTilemapCopiesToVram: () => {
        for (const bg of scheduled) this.S.CopyBgTilemapBufferToVram(bg);
        scheduled.clear();
      },
      MultiplyPaletteRGBComponents: blend(false), MultiplyInvertedPaletteRGBComponents: blend(true),
      // janelas: só a mensagem interessa; a moldura e o texto são desenhados por cima, em português
      InitWindows: noop, InitTextBoxGfxAndPrinters: noop, DeactivateAllTextPrinters: noop, FreeAllWindowBuffers: noop, LoadMessageBoxGfx: noop, LoadUserWindowBorderGfx: noop,
      PutWindowTilemap: noop, ClearWindowTilemap: noop, CopyWindowToVram: noop, DrawStdWindowFrame: noop, DrawDialogueFrame: noop,
      Menu_ProcessInputNoWrapClearOnChoose: () => {
        const { answer } = this;
        this.answer = null;
        return answer ?? -2;
      },
      ClearStdWindowAndFrame: clear, ClearDialogWindowAndFrame: clear, AddTextPrinterParameterized: say, AddTextPrinterParameterized3: noop,
      StringExpandPlaceholders: (dest: Ptr, src: unknown) => (R.memcpy(dest, src, text(src).length + 1), dest),
      ConvertIntToDecimalStringN: (dest: unknown) => dest,
      // som: nada toca, então nada espera acabar
      m4aSongNumStart: noop, m4aSongNumStop: noop, m4aSongNumStartOrChange: noop, m4aMPlayPanpotControl: noop, PlayFanfare: noop, IsFanfareTaskInactive: () => 1,
      GetCurrentMapMusic: noop, StopMapMusic: noop, PlayNewMapMusic: noop,
      ...options.externals,
    });
    const M = module.default(R);
    this.S = M.symbols;
    this.G = M.globals;
    R.gMain = M.structs.Main!();
    // a PPU lê gMain.oamBuffer direto: LoadOam não tem o que copiar
    R.gMain.oamLoadDisabled = 1;
    this.S.ResetSpriteData();
    this.S.ResetTasks();
    this.S.ResetPaletteFade();
    this.S.ClearDma3Requests();
    this.S.SeedRng(options.seed & 0xffff);
  }

  /** Um quadro do jogo com estes botões recém-apertados. */
  step(keys = 0): void {
    const { R, S } = this;
    R.gMain.newKeys = keys;
    R.gMain.heldKeys = keys;
    R.gMain.callback2?.();
    R.gMain.vblankCallback?.();
    S.ProcessDma3Requests();
    this.frames++;
  }

  /** A tela depois do VBlank. */
  render(): RgbaImage {
    return this.ppu.render(this.R.gMain.oamBuffer, [null, null, null, null]);
  }

  /** O quadro que não vai para o GIF (o HBlank de cada linha roda do mesmo jeito). */
  skip(): void {
    this.ppu.skip();
  }
}
