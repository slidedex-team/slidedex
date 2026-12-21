/**
 * PPU do GBA (modos 0-2) renderizando a partir da memória emulada: BGs de texto e afins, OBJ normais/afins
 * (4bpp/8bpp, mapeamento 1D/2D), janelas WIN0/WIN1/OBJWIN, efeitos de cor (BLDCNT/BLDALPHA/BLDY) e DMA de HBlank
 * entre linhas (efeitos de scanline). Extensões fora do hardware: um BG pode ser uma imagem pronta do renderer de
 * batalha (BG0 = caixa de texto, BG3 = cenário; cor por pixel ligada ao índice de paleta BG, então fades e blends
 * de paleta continuam valendo) e entradas de OAM com $rgba desenham uma imagem RGBA (healthboxes).
 */
import type { DmaController } from "./bios.js";
import type { Memory } from "./memory.js";

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

/** BG pronto 240x160: cor 15 bits por pixel (-1 = transparente) e o índice de paleta BG de onde veio (-1 = cor fixa). */
export interface BgOverlay {
  color: Int32Array;
  paletteIndex: Int16Array;
  /** aplica BGxHOFS/BGxVOFS (bordas repetem o pixel da beirada) */
  scroll: boolean;
  /** mapa do tamanho do BG (ex.: 512x256), que dá a volta como no hardware em vez de repetir a beirada */
  wrap?: { width: number; height: number };
}

export interface OamEntry {
  y: number;
  affineMode: number;
  objMode: number;
  bpp: number;
  shape: number;
  x: number;
  matrixNum: number;
  size: number;
  tileNum: number;
  priority: number;
  paletteNum: number;
  affineParam: number;
  $rgba?: RgbaImage;
}

const OBJ_SIZES: [number, number][][] = [
  [[8, 8], [16, 16], [32, 32], [64, 64]],
  [[16, 8], [32, 8], [32, 16], [64, 32]],
  [[8, 16], [8, 32], [16, 32], [32, 64]],
  [[8, 8], [8, 8], [8, 8], [8, 8]],
];

// Endereços dos registradores (offsets em REG_BASE)
const DISPCNT = 0x00, BG0CNT = 0x08, BG0HOFS = 0x10, BG2PA = 0x20, BG2X = 0x28, BG3PA = 0x30, BG3X = 0x38;
const WIN0H = 0x40, WIN1H = 0x42, WIN0V = 0x44, WIN1V = 0x46, WININ = 0x48, WINOUT = 0x4a, BLDCNT = 0x50, BLDALPHA = 0x52, BLDY = 0x54;

const LAYER_OBJ = 4;
const LAYER_BD = 5;

/** OBJ decodificado uma vez por quadro (a OAM não muda durante o quadro). */
interface ObjPrep {
  oy: number;
  bh: number;
  ox: number;
  bw: number;
  w: number;
  h: number;
  affine: boolean;
  pa: number;
  pb: number;
  pc: number;
  pd: number;
  hflip: boolean;
  vflip: boolean;
  bpp8: boolean;
  prio: number;
  semi: boolean;
  window: boolean;
  tileNum: number;
  palBase: number;
  rgba: RgbaImage | null;
}

export class Ppu {
  private readonly bgColor = Array.from({ length: 4 }, () => new Int32Array(240));
  private readonly objColor = new Int32Array(240);
  private readonly objPrio = new Uint8Array(240);
  private readonly objSemi = new Uint8Array(240);
  private readonly objWin = new Uint8Array(240);
  private readonly enableLine = new Uint8Array(240);
  private readonly affineX = [0, 0];
  private readonly affineY = [0, 0];
  private objs: ObjPrep[] = [];

  constructor(private readonly mem: Memory, private readonly dma: DmaController) {}

  private reg(offset: number): number {
    return this.mem.io16[offset >> 1]!;
  }

  private reg32(offset: number): number {
    return this.mem.io16[offset >> 1]! | (this.mem.io16[(offset >> 1) + 1]! << 16);
  }

  /** Renderiza um quadro 240x160 (RGBA). oam = gMain.oamBuffer. */
  render(oam: OamEntry[], overlays: (BgOverlay | null)[]): RgbaImage {
    const out = new Uint8Array(240 * 160 * 4);
    for (let i = 0; i < 2; i++) {
      const base = i === 0 ? BG2X : BG3X;
      this.affineX[i] = (this.reg32(base) << 4) >> 4;
      this.affineY[i] = (this.reg32(base + 4) << 4) >> 4;
    }
    this.objs = this.prepareObjs(oam);
    for (let y = 0; y < 160; y++) {
      this.renderLine(y, overlays, out);
      this.dma.runHBlank();
    }
    return { width: 240, height: 160, data: out };
  }

  /** O quadro sem desenhar: só as transferências de HBlank do fim de cada linha (o que render muda no estado). */
  skip(): void {
    for (let y = 0; y < 160; y++) this.dma.runHBlank();
  }

  private prepareObjs(oam: OamEntry[]): ObjPrep[] {
    const list: ObjPrep[] = [];
    for (let i = 0; i < 128; i++) {
      const e = oam[i];
      if (!e) continue;
      const affineMode = e.affineMode;
      if (affineMode === 2) continue;
      if (e.$rgba) {
        let oy = e.y;
        if (oy + e.$rgba.height > 256) oy -= 256;
        let ox = e.x & 0x1ff;
        if (ox >= 256) ox -= 512;
        list.push({ oy, bh: e.$rgba.height, ox, bw: e.$rgba.width, w: 0, h: 0, affine: false, pa: 0, pb: 0, pc: 0, pd: 0, hflip: false, vflip: false, bpp8: false, prio: e.priority, semi: e.objMode === 1, window: false, tileNum: 0, palBase: 0, rgba: e.$rgba });
        continue;
      }
      const [w, h] = OBJ_SIZES[e.shape & 3]![e.size & 3]!;
      const affine = (affineMode & 1) !== 0;
      const double = affineMode === 3;
      const bw = double ? w * 2 : w;
      const bh = double ? h * 2 : h;
      let oy = e.y & 0xff;
      if (oy + bh > 256) oy -= 256;
      let ox = e.x & 0x1ff;
      if (ox >= 256) ox -= 512;
      let pa = 256, pb = 0, pc = 0, pd = 256;
      if (affine) {
        const m = e.matrixNum & 31;
        pa = ((oam[m * 4]?.affineParam ?? 256) << 16) >> 16;
        pb = ((oam[m * 4 + 1]?.affineParam ?? 0) << 16) >> 16;
        pc = ((oam[m * 4 + 2]?.affineParam ?? 0) << 16) >> 16;
        pd = ((oam[m * 4 + 3]?.affineParam ?? 256) << 16) >> 16;
      }
      list.push({
        oy, bh, ox, bw, w, h, affine, pa, pb, pc, pd,
        hflip: !affine && (e.matrixNum & 8) !== 0,
        vflip: !affine && (e.matrixNum & 16) !== 0,
        bpp8: e.bpp === 1,
        prio: e.priority,
        semi: e.objMode === 1,
        window: e.objMode === 2,
        tileNum: e.tileNum,
        palBase: 256 + e.paletteNum * 16,
        rgba: null,
      });
    }
    return list;
  }

  private renderLine(y: number, overlays: (BgOverlay | null)[], out: Uint8Array): void {
    const pal = this.mem.pltt16;
    const dispcnt = this.reg(DISPCNT);
    const mode = dispcnt & 7;
    if (dispcnt & 0x80) {
      out.fill(255, y * 240 * 4, (y + 1) * 240 * 4);
      return;
    }
    const prio0 = this.reg(BG0CNT) & 3, prio1 = this.reg(BG0CNT + 2) & 3, prio2 = this.reg(BG0CNT + 4) & 3, prio3 = this.reg(BG0CNT + 6) & 3;
    const prio = [prio0, prio1, prio2, prio3];
    let bgMask = 0;
    for (let i = 0; i < 4; i++) {
      const line = this.bgColor[i]!;
      line.fill(-1);
      const enabled = (dispcnt & (0x100 << i)) !== 0 && (mode === 0 || (mode === 1 && i <= 2) || (mode === 2 && i >= 2));
      if (!enabled) continue;
      bgMask |= 1 << i;
      const overlay = overlays[i];
      if (overlay) {
        const hofs = overlay.scroll ? this.reg(BG0HOFS + i * 4) & 0x1ff : 0;
        const vofs = overlay.scroll ? this.reg(BG0HOFS + i * 4 + 2) & 0x1ff : 0;
        // deslocamentos de 9 bits: valores >= 256 são negativos para efeito de tremor
        const sy = Math.max(0, Math.min(159, y + (vofs >= 256 ? vofs - 512 : vofs)));
        const dx = hofs >= 256 ? hofs - 512 : hofs;
        const rowBase = sy * 240;
        const colors = overlay.color;
        const indices = overlay.paletteIndex;
        if (overlay.wrap) {
          const { width, height } = overlay.wrap;
          const base = ((y + vofs) % height) * width;
          for (let x = 0; x < 240; x++) {
            const k = base + ((x + hofs) % width);
            const pi = indices[k]!;
            line[x] = pi >= 0 ? pal[pi]! & 0x7fff : colors[k]!;
          }
          continue;
        }
        for (let x = 0; x < 240; x++) {
          let sx = x + dx;
          if (sx < 0) sx = 0;
          else if (sx > 239) sx = 239;
          const k = rowBase + sx;
          const pi = indices[k]!;
          line[x] = pi >= 0 ? pal[pi]! & 0x7fff : colors[k]!;
        }
        continue;
      }
      const affine = (mode === 1 && i === 2) || (mode === 2 && i >= 2);
      if (affine) this.renderAffineBg(i, line);
      else this.renderTextBg(i, y, line);
    }
    // afins avançam por linha
    for (let i = 0; i < 2; i++) {
      const pa = i === 0 ? BG2PA : BG3PA;
      this.affineX[i] = this.affineX[i]! + ((this.reg(pa + 2) << 16) >> 16);
      this.affineY[i] = this.affineY[i]! + ((this.reg(pa + 6) << 16) >> 16);
    }
    const objColor = this.objColor;
    const objPrio = this.objPrio;
    const objSemi = this.objSemi;
    const objWin = this.objWin;
    objColor.fill(-1);
    objWin.fill(0);
    if (dispcnt & 0x1000) this.renderObjLine(y, dispcnt);

    // janelas: máscara de camadas por pixel
    const enableLine = this.enableLine;
    const win0 = (dispcnt & 0x2000) !== 0;
    const win1 = (dispcnt & 0x4000) !== 0;
    const winObj = (dispcnt & 0x8000) !== 0;
    if (win0 || win1 || winObj) {
      const winin = this.reg(WININ);
      const winout = this.reg(WINOUT);
      const outside = winout & 0x3f;
      const objInside = (winout >> 8) & 0x3f;
      enableLine.fill(outside);
      if (winObj) for (let x = 0; x < 240; x++) if (objWin[x]) enableLine[x] = objInside;
      // WIN1 depois WIN0: WIN0 tem prioridade
      const windows: [boolean, number, number, number][] = [[win1, WIN1H, WIN1V, (winin >> 8) & 0x3f], [win0, WIN0H, WIN0V, winin & 0x3f]];
      for (const [on, hReg, vReg, enable] of windows) {
        if (!on) continue;
        const v = this.reg(vReg);
        const top = v >> 8;
        const bottom = v & 0xff;
        const inV = top <= bottom ? y >= top && y < bottom : y >= top || y < bottom;
        if (!inV) continue;
        const hv = this.reg(hReg);
        const left = hv >> 8;
        const right = hv & 0xff;
        for (let x = 0; x < 240; x++) {
          const inH = left <= right ? x >= left && x < right : x >= left || x < right;
          if (inH) enableLine[x] = enable;
        }
      }
    } else enableLine.fill(0x3f);

    const bldcnt = this.reg(BLDCNT);
    const effect = (bldcnt >> 6) & 3;
    const alpha = this.reg(BLDALPHA);
    const eva = Math.min(16, alpha & 0x1f);
    const evb = Math.min(16, (alpha >> 8) & 0x1f);
    const evy = Math.min(16, this.reg(BLDY) & 0x1f);
    const backdrop = pal[0]! & 0x7fff;
    const bg0 = this.bgColor[0]!, bg1 = this.bgColor[1]!, bg2 = this.bgColor[2]!, bg3 = this.bgColor[3]!;
    const rowOut = y * 240 * 4;

    for (let x = 0; x < 240; x++) {
      const enable = enableLine[x]! & (bgMask | 0x30);
      // camadas de cima para baixo: BG de número menor ganha empate; OBJ ganha empate com BG
      let topColor = backdrop, topLayer = LAYER_BD, topPrio = 4;
      let secondColor = backdrop, secondLayer = LAYER_BD, secondPrio = 4;
      for (let i = 3; i >= 0; i--) {
        if (!(enable & (1 << i))) continue;
        const c = (i === 0 ? bg0 : i === 1 ? bg1 : i === 2 ? bg2 : bg3)[x]!;
        if (c < 0) continue;
        const p = prio[i]!;
        if (p <= topPrio) {
          secondColor = topColor; secondLayer = topLayer; secondPrio = topPrio;
          topColor = c; topLayer = i; topPrio = p;
        } else if (p <= secondPrio) {
          secondColor = c; secondLayer = i; secondPrio = p;
        }
      }
      const oc = objColor[x]!;
      if (oc >= 0 && enable & 0x10) {
        const p = objPrio[x]!;
        if (p <= topPrio) {
          secondColor = topColor; secondLayer = topLayer; secondPrio = topPrio;
          topColor = oc; topLayer = LAYER_OBJ; topPrio = p;
        } else if (p <= secondPrio) {
          secondColor = oc; secondLayer = LAYER_OBJ; secondPrio = p;
        }
      }
      let color = topColor;
      if (enable & 0x20) {
        const secondTarget = (bldcnt & (0x100 << secondLayer)) !== 0;
        if (topLayer === LAYER_OBJ && objSemi[x] && secondTarget) color = blendAlpha(topColor, secondColor, eva, evb);
        else if (bldcnt & (1 << topLayer)) {
          if (effect === 1 && secondTarget) color = blendAlpha(topColor, secondColor, eva, evb);
          else if (effect === 2) color = brighten(topColor, evy);
          else if (effect === 3) color = darken(topColor, evy);
        }
      }
      const o = rowOut + x * 4;
      out[o] = (color & 0x1f) << 3;
      out[o + 1] = ((color >> 5) & 0x1f) << 3;
      out[o + 2] = ((color >> 10) & 0x1f) << 3;
      out[o + 3] = 255;
    }
  }

  private renderTextBg(bg: number, y: number, line: Int32Array): void {
    const cnt = this.reg(BG0CNT + bg * 2);
    const hofs = this.reg(BG0HOFS + bg * 4) & 0x1ff;
    const vofs = this.reg(BG0HOFS + bg * 4 + 2) & 0x1ff;
    const charBase = ((cnt >> 2) & 3) * 0x4000;
    const screenBase = ((cnt >> 8) & 0x1f) * 0x800;
    const size = (cnt >> 14) & 3;
    const bpp8 = (cnt & 0x80) !== 0;
    const width = size & 1 ? 512 : 256;
    const height = size & 2 ? 512 : 256;
    const vram = this.mem.vram8;
    const vram16 = this.mem.vram16;
    const pal = this.mem.pltt16;
    // BGxCNT bit 6 + REG_MOSAIC (0x4C, bits 0-3 largura e 4-7 altura do bloco menos 1): o pixel do canto do bloco
    const mosaic = (cnt & 0x40) !== 0 ? this.reg(0x4c) : 0;
    const mw = (mosaic & 0xf) + 1;
    const mh = ((mosaic >> 4) & 0xf) + 1;
    const py = (y - (y % mh) + vofs) % height;
    const ty = py >> 3;
    for (let x = 0; x < 240; x++) {
      const px = (x - (x % mw) + hofs) % width;
      const tx = px >> 3;
      let block = 0;
      if (size === 1) block = tx >> 5;
      else if (size === 2) block = ty >> 5;
      else if (size === 3) block = (tx >> 5) + (ty >> 5) * 2;
      const entryAddr = screenBase + block * 0x800 + ((ty & 31) * 32 + (tx & 31)) * 2;
      const entry = vram16[(entryAddr & 0xffff) >> 1]!;
      let fx = px & 7;
      let fy = py & 7;
      if (entry & 0x400) fx = 7 - fx;
      if (entry & 0x800) fy = 7 - fy;
      const tile = entry & 0x3ff;
      if (bpp8) {
        const addr = charBase + tile * 64 + fy * 8 + fx;
        if (addr >= 0x10000) continue;
        const index = vram[addr]!;
        if (!index) continue;
        line[x] = pal[index]! & 0x7fff;
      } else {
        const addr = charBase + tile * 32 + fy * 4 + (fx >> 1);
        if (addr >= 0x10000) continue;
        const byte = vram[addr]!;
        const index = fx & 1 ? byte >> 4 : byte & 0xf;
        if (!index) continue;
        line[x] = pal[(entry >> 12) * 16 + index]! & 0x7fff;
      }
    }
  }

  private renderAffineBg(bg: number, line: Int32Array): void {
    const cnt = this.reg(BG0CNT + bg * 2);
    const k = bg - 2;
    const paBase = k === 0 ? BG2PA : BG3PA;
    const pa = (this.reg(paBase) << 16) >> 16;
    const pc = (this.reg(paBase + 4) << 16) >> 16;
    const charBase = ((cnt >> 2) & 3) * 0x4000;
    const screenBase = ((cnt >> 8) & 0x1f) * 0x800;
    const size = 128 << ((cnt >> 14) & 3);
    const wrap = (cnt & 0x2000) !== 0;
    const vram = this.mem.vram8;
    const pal = this.mem.pltt16;
    let ix = this.affineX[k]!;
    let iy = this.affineY[k]!;
    for (let x = 0; x < 240; x++, ix += pa, iy += pc) {
      let px = ix >> 8;
      let py = iy >> 8;
      if (wrap) {
        px = ((px % size) + size) % size;
        py = ((py % size) + size) % size;
      } else if (px < 0 || py < 0 || px >= size || py >= size) continue;
      const tile = vram[screenBase + (py >> 3) * (size >> 3) + (px >> 3)]!;
      const index = vram[charBase + tile * 64 + (py & 7) * 8 + (px & 7)]!;
      if (!index) continue;
      line[x] = pal[index]! & 0x7fff;
    }
  }

  private renderObjLine(y: number, dispcnt: number): void {
    const vram = this.mem.vram8;
    const pal = this.mem.pltt16;
    const oneD = (dispcnt & 0x40) !== 0;
    const objColor = this.objColor;
    const objPrio = this.objPrio;
    const objSemi = this.objSemi;
    const objWin = this.objWin;
    for (const o of this.objs) {
      if (y < o.oy || y >= o.oy + o.bh) continue;
      const dy = y - o.oy;
      if (o.rgba) {
        this.drawRgbaObj(o, dy);
        continue;
      }
      const { w, h, bw, bh, affine, pa, pb, pc, pd, bpp8, prio, tileNum, palBase } = o;
      const cy = dy - (bh >> 1);
      const rowTiles = oneD ? (w >> 3) * (bpp8 ? 2 : 1) : 32;
      const semi = o.semi ? 1 : 0;
      for (let bx = 0; bx < bw; bx++) {
        const sx = o.ox + bx;
        if (sx < 0 || sx >= 240) continue;
        let tx: number;
        let ty: number;
        if (affine) {
          const cx = bx - (bw >> 1);
          tx = ((pa * cx + pb * cy) >> 8) + (w >> 1);
          ty = ((pc * cx + pd * cy) >> 8) + (h >> 1);
          if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
        } else {
          tx = o.hflip ? w - 1 - bx : bx;
          ty = o.vflip ? h - 1 - dy : dy;
        }
        const tileIndex = tileNum + (ty >> 3) * rowTiles + (tx >> 3) * (bpp8 ? 2 : 1);
        let color: number;
        if (bpp8) {
          const index = vram[(0x10000 + (tileIndex & 0x3ff) * 32 + (ty & 7) * 8 + (tx & 7)) & 0x17fff]!;
          if (!index) continue;
          color = pal[256 + index]! & 0x7fff;
        } else {
          const byte = vram[(0x10000 + (tileIndex & 0x3ff) * 32 + (ty & 7) * 4 + ((tx & 7) >> 1)) & 0x17fff]!;
          const index = tx & 1 ? byte >> 4 : byte & 0xf;
          if (!index) continue;
          color = pal[palBase + index]! & 0x7fff;
        }
        if (o.window) {
          objWin[sx] = 1;
          continue;
        }
        if (objColor[sx]! >= 0 && objPrio[sx]! <= prio) continue;
        objColor[sx] = color;
        objPrio[sx] = prio;
        objSemi[sx] = semi;
      }
    }
  }

  private drawRgbaObj(o: ObjPrep, row: number): void {
    const img = o.rgba!;
    const data = img.data;
    for (let bx = 0; bx < img.width; bx++) {
      const sx = o.ox + bx;
      if (sx < 0 || sx >= 240) continue;
      const k = (row * img.width + bx) * 4;
      if (data[k + 3] === 0) continue;
      if (this.objColor[sx]! >= 0 && this.objPrio[sx]! <= o.prio) continue;
      this.objColor[sx] = (data[k]! >> 3) | ((data[k + 1]! >> 3) << 5) | ((data[k + 2]! >> 3) << 10);
      this.objPrio[sx] = o.prio;
      this.objSemi[sx] = 0;
    }
  }
}

function blendAlpha(a: number, b: number, eva: number, evb: number): number {
  const r = Math.min(31, ((a & 31) * eva + (b & 31) * evb) >> 4);
  const g = Math.min(31, (((a >> 5) & 31) * eva + ((b >> 5) & 31) * evb) >> 4);
  const bl = Math.min(31, (((a >> 10) & 31) * eva + ((b >> 10) & 31) * evb) >> 4);
  return r | (g << 5) | (bl << 10);
}

function brighten(a: number, evy: number): number {
  const r = a & 31, g = (a >> 5) & 31, b = (a >> 10) & 31;
  return (r + (((31 - r) * evy) >> 4)) | ((g + (((31 - g) * evy) >> 4)) << 5) | ((b + (((31 - b) * evy) >> 4)) << 10);
}

function darken(a: number, evy: number): number {
  const r = a & 31, g = (a >> 5) & 31, b = (a >> 10) & 31;
  return (r - ((r * evy) >> 4)) | ((g - ((g * evy) >> 4)) << 5) | ((b - ((b * evy) >> 4)) << 10);
}
