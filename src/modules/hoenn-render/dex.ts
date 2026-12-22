import { readFileSync } from "node:fs";
import { paths } from "../../shared/paths.js";
import { blit, createImage, cropImage, encodePng, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { drawScaledSilhouette } from "../pokedex-render/area.js";
import { centerX, emeraldKit, fitFont, frameOf, hoennImage, hoennManifest, ink, print, wrap, type EmeraldFont, type EmeraldKit, type Ink } from "./kit.js";
import { drawHoennPlayer, hoennSection, hoennSectionAt, MAP_LEFT, MAP_TOP } from "./region.js";

/**
 * A Pokédex do Emerald (pokedex.c, pokedex_area_screen.c e pokedex_cry_screen.c): a lista com a foto dos vizinhos, a
 * ficha, a ÁREA, o GRITO, o TAMANHO e a busca. As dicas de botão (START MENU, SELECT SEARCH) e o CANCEL não saem: no
 * Discord cada ação é um botão ou um select da mensagem.
 */

export interface EmeraldDexMon {
  /** O número que a tela mostra (o de Hoenn no modo HOENN, o nacional no NACIONAL). */
  number: number;
  /** O número nacional. */
  dex: number;
  name: string;
  caught: boolean;
  pic?: string | undefined;
}

export interface EmeraldDexRow extends EmeraldDexMon {
  seen: boolean;
}

interface Skin {
  /** Com a National Dex a Pokédex inteira muda de cor (LoadPokedexBgPalette). */
  national?: boolean;
  /** As páginas abertas a partir dos resultados da busca têm outra cor. */
  results?: boolean;
}

export type DexSearchField = "name" | "color" | "type1" | "type2" | "order" | "mode" | "ok";

export type EmeraldDexScreen = Skin &
  (
    | {
        mode: "list";
        /** Só as linhas que a tela mostra importam para as fotos e os nomes: a do cursor, 5 para cima e 5 para baixo. */
        rows: EmeraldDexRow[];
        cursor: number;
        /** Vistos e capturados: de Hoenn e, com a National Dex, também da lista nacional. */
        counts: { hoenn: { seen: number; owned: number }; national?: { seen: number; owned: number } };
      }
    | {
        mode: "entry";
        mon: EmeraldDexMon & { category: string; height: string; weight: string; flavor?: string | undefined };
        /** A ficha que aparece depois da captura, com o aviso de registro em cima. */
        registered?: boolean;
      }
    | {
        mode: "area";
        /** As seções acesas (cidades e rotas) e as marcadas com o círculo (cavernas e lugares especiais). */
        sections: string[];
        markers: string[];
        player?: { x: number; y: number; gender: "male" | "female" } | undefined;
      }
    | {
        mode: "cry";
        mon: EmeraldDexMon;
      }
    | {
        mode: "size";
        mon: EmeraldDexMon;
        player: { name: string; pic: string };
      }
    | {
        mode: "search";
        /** A aba de cima: BUSCAR ou TROCAR (só a ordem e o modo). */
        tab: "search" | "shift";
        field?: DexSearchField | undefined;
        values: Record<Exclude<DexSearchField, "ok">, string>;
        /** A caixa de baixo. */
        description: string;
        /** A lista de opções do campo, aberta à direita. */
        options?: { titles: string[]; cursor: number } | undefined;
      }
  );

export const EMERALD_DEX_TEXT = {
  unseen: "----------",
  height: "ALT.",
  weight: "PESO",
  registered: "Registro na POKéDEX concluído.",
  cryOf: "GRITO DE",
  comparedTo: (name: string) => "TAMANHO COMPARADO A " + name,
} as const;

interface DexManifest {
  glow: { full: number; map: number[] };
  ink: Record<"hoenn" | "national" | "results", Rgb[]>;
  search: Rgb[];
  footprint: Rgb;
  silhouette: Rgb;
  wave: Rgb[];
  sizes: Record<string, [number, number, number, number]>;
  orders: Record<"alphabetical" | "weight" | "height", number[]>;
}

export const emeraldDexData = (): DexManifest => hoennManifest<DexManifest>("dex");

interface Context {
  target: RgbaImage;
  kit: EmeraldKit;
  skin: "hoenn" | "national" | "results";
  /** TEXT_DYNAMIC_COLOR_6 com a sombra TEXT_COLOR_LIGHT_GRAY. */
  text: Ink;
}

const part = (file: string) => hoennImage("dex/" + file + ".png");

export async function composeEmeraldDexScreen(screen: EmeraldDexScreen): Promise<RgbaImage> {
  const skin = screen.results ? "results" : screen.national ? "national" : "hoenn";
  const context: Context = { target: createImage(240, 160), kit: await emeraldKit(), skin, text: ink(emeraldDexData().ink[skin], 15, 3) };
  switch (screen.mode) {
    case "list":
      await drawList(context, screen);
      break;
    case "entry":
      await drawEntry(context, screen);
      break;
    case "area":
      await drawArea(context, screen);
      break;
    case "cry":
      await drawCry(context, screen.mon);
      break;
    case "size":
      await drawSize(context, screen);
      break;
    case "search":
      await drawSearch(context, screen);
      break;
  }
  return context.target;
}

async function loadPic(file: string | undefined): Promise<RgbaImage | undefined> {
  const image = file ? await (await loadDefaultBattleAssets()).image(file).catch(() => undefined) : undefined;
  return image && cropImage(image, 0, 0, 64, 64);
}

/** MON_PAGE_X e MON_PAGE_Y: a foto da ficha e do grito, com o centro em 48,56. */
async function drawPagePic(target: RgbaImage, mon: EmeraldDexMon): Promise<void> {
  const pic = await loadPic(mon.pic);
  if (pic) blit(target, pic, 16, 24);
}

const sine = (angle: number): number => Math.round(Math.sin((angle * Math.PI) / 128) * 256);
const number3 = (value: number): string => "{NO}" + String(value).padStart(3, "0");

/** POKEBALL_ROTATION_TOP: a faixa da Poké Ball da esquerda deitada no primeiro da lista, girando 16 a cada linha. */
const BALL_TOP = 64;

async function drawList({ target, kit, skin, text }: Context, screen: Extract<EmeraldDexScreen, { mode: "list" }>): Promise<void> {
  const { rows, cursor } = screen;
  const underlay = await part(skin + "-underlay");
  blit(target, underlay, 0, 0);
  // CreateMonSpritesAtPos: o de cima, o do cursor e o de baixo, em volta de 96,80, achatados na vertical
  for (const [offset, angle] of [[-1, -32], [0, 0], [1, 32]] as const) {
    const row = rows[cursor + offset];
    if (!row) continue;
    const pic = row.seen ? await loadPic(row.pic) : await part("unseen");
    if (pic) drawSquashed(target, pic, 96, 80 + Math.trunc((sine(angle) * 76) / 256), Math.floor(0x10000 / sine(angle + 64)));
  }
  // CreateMonListEntry: 11 linhas de 16 pixels, com a do cursor no meio (BG2VOFS 8)
  const ball = await part(skin + "-caught");
  for (let line = 0; line <= 10; line++) {
    const row = rows[cursor - 5 + line];
    if (!row) continue;
    const y = line * 16 - 8;
    if (row.seen && row.caught) blit(target, ball, 136, y);
    print(target, kit, "narrow", number3(row.number), 144, y + 1, text);
    print(target, kit, "narrow", row.seen ? row.name : EMERALD_DEX_TEXT.unseen, 176, y + 1, text);
  }
  const list = await part(skin + "-list");
  // a faixa que gira é uma janela de sprite (ST_OAM_OBJ_WINDOW): dentro dela some o BG1 e aparece o que está atrás
  const band = await part("ball");
  const cut = { ...list, data: new Uint8Array(list.data) };
  for (const turn of [0, 128]) {
    const rotation = BALL_TOP + 16 * cursor + turn;
    const centerX = Math.trunc((sine(rotation + 128) * 40) / 256);
    const centerY = 80 + Math.trunc((sine(rotation + 64) * 40) / 256);
    const [cos, sin] = [sine(rotation + 64), sine(rotation)];
    for (let y = -16; y < 16; y++)
      for (let x = -16; x < 16; x++) {
        const sx = 16 + ((cos * x + sin * y) >> 8);
        const sy = 16 + ((-sin * x + cos * y) >> 8);
        const [px, py] = [centerX + x, centerY + y];
        if (sx < 0 || sy < 0 || sx >= 32 || sy >= 32 || px < 0 || px >= 240 || py < 0 || py >= 160) continue;
        if (band.data[(sy * band.width + sx) * 4 + 3]) cut.data[(py * cut.width + px) * 4 + 3] = 0;
      }
  }
  blit(target, cut, 0, 0);

  const arrow = await part("arrow");
  if (cursor > 0) blit(target, arrow, 176, 0);
  if (cursor < rows.length - 1) blit(target, flipVertical(arrow), 176, 152);
  blit(target, await part("scrollbar"), 226, 16 + (rows.length > 1 ? Math.floor((cursor * 120) / (rows.length - 1)) : 0));
  if (skin === "results") return;
  // CreateInterfaceSprites: VISTOS e PEGOS, com uma linha (Hoenn) ou duas (Hoenn e Nacional)
  const { hoenn, national } = screen.counts;
  blit(target, await part("seen"), 0, 24);
  blit(target, await part("own"), 0, national ? 60 : 56);
  if (!national) {
    await drawCount(target, "digits", hoenn.seen, 20, 40);
    await drawCount(target, "digits", hoenn.owned, 20, 72);
    return;
  }
  for (const [label, y, count] of [["hoenn", 37, hoenn.seen], ["national", 47, national.seen], ["hoenn", 73, hoenn.owned], ["national", 83, national.owned]] as const) {
    blit(target, await part(label + "-label"), 1, y);
    await drawCount(target, "digits-small", count, 36, y);
  }
}

/** Os três dígitos de 8x16, sem os zeros da esquerda. */
async function drawCount(target: RgbaImage, digits: string, count: number, x: number, y: number): Promise<void> {
  const sheet = await part(digits);
  const shown = String(count).padStart(3);
  [...shown].forEach((digit, index) => digit !== " " && blit(target, frameOf(sheet, Number(digit), 8, 16), x + index * 8, y));
}

/** SetOamMatrix(256, 0, 0, scale): a foto de 64x64 achatada só na vertical em volta do centro. */
function drawSquashed(target: RgbaImage, pic: RgbaImage, centerX: number, centerY: number, scale: number): void {
  for (let dy = -32; dy < 32; dy++) {
    const sy = 32 + ((dy * scale) >> 8);
    if (sy >= 0 && sy < 64) blit(target, pic, centerX - 32, centerY + dy, { sx: 0, sy, width: 64, height: 1 });
  }
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  for (let y = 0; y < source.height; y++) blit(out, source, 0, source.height - 1 - y, { sx: 0, sy: y, width: source.width, height: 1 });
  return out;
}

type Tab = "area" | "cry" | "size";

/** A barra das páginas: na ficha a ÁREA fica escolhida (selectedScreen), nas outras a da própria página. */
async function drawTabs(target: RgbaImage, skin: Context["skin"], bar: "main" | "submenu", chosen: Tab): Promise<void> {
  const [off, on] = [await part(skin + "-" + bar + "-off"), await part(skin + "-" + bar + "-on")];
  blit(target, off, 0, 0);
  const x = 8 + ["area", "cry", "size"].indexOf(chosen) * 56;
  blit(target, on, x, 0, { sx: x, sy: 0, width: 56, height: 16 });
}

/** Os textos da ficha têm uma linha de 16 pixels e a fonte normal; o que o português alonga usa a primeira fonte em que cabe. */
function printFit(context: Context, value: string, x: number, y: number, width: number): void {
  print(context.target, context.kit, fitFont(context.kit, value, width), value, x, y, context.text);
}

async function drawEntry(context: Context, { mon, registered }: Extract<EmeraldDexScreen, { mode: "entry" }>): Promise<void> {
  const { target, kit, skin, text } = context;
  blit(target, await part(skin + "-info" + (mon.caught ? "" : "-seen")), 0, 0);
  if (registered) print(target, kit, "normal", EMERALD_DEX_TEXT.registered, centerX(kit, "normal", EMERALD_DEX_TEXT.registered, 240), 0, text);
  else await drawTabs(target, skin, "main", "area");
  await drawPagePic(target, mon);
  // PrintMonInfo
  print(target, kit, "normal", number3(mon.number), 96, 25, text);
  print(target, kit, "normal", mon.name, 132, 25, text);
  printFit(context, mon.category, 100, 41, 116);
  print(target, kit, "normal", EMERALD_DEX_TEXT.height, 96, 57, text);
  print(target, kit, "normal", EMERALD_DEX_TEXT.weight, 96, 73, text);
  // PrintMonHeight e PrintMonWeight: os algarismos alinhados pela vírgula, com até 4 antes dela
  for (const [value, y] of [[mon.height, 57], [mon.weight, 73]] as const) print(target, kit, "normal", value, 129 + (4 - value.indexOf(",")) * 6, y, text);
  // DrawFootprint: a pegada de 16x16 em 25,8 (tiles), na cor da caixa de texto
  const footprints = await (await loadDefaultBattleAssets()).image("assets/pokedex/footprints.png");
  const color = emeraldDexData().footprint;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (footprints.data[(((mon.dex - 1) * 16 + y) * footprints.width + x) * 4 + 3]) setPixel(target, 200 + x, 64 + y, color);
  if (!mon.caught || !mon.flavor) return;
  const { font, lines } = fitFlavor(kit, mon.flavor);
  print(target, kit, font, lines, centerX(kit, font, lines, 240), 95, text);
}

/** A descrição cabe em 4 linhas de 224 pixels: na fonte do jogo ou, se o português for mais comprido, na estreita. */
function fitFlavor(kit: EmeraldKit, flavor: string): { font: EmeraldFont; lines: string } {
  for (const font of ["normal", "narrow"] as const) {
    const lines = wrap(kit, font, flavor, 224, 99);
    if (lines.split("\n").length <= 4) return { font, lines };
  }
  return { font: "small", lines: wrap(kit, "small", flavor, 224, 4) };
}

const GLOW = { right: 1, left: 2, bottom: 4, top: 8, topLeft: 16, bottomLeft: 32, topRight: 64, bottomRight: 128 };
/** BLDALPHA perto do auge do brilho, com o mapa ainda à vista (gSineTable >> 4 de 48 e de 112). */
const GLOW_BLEND = [14, 6] as const;

async function drawArea({ target, skin }: Context, screen: Extract<EmeraldDexScreen, { mode: "area" }>): Promise<void> {
  // PokedexAreaMapChangeBgY(-8): o mapa desce 8 pixels, para a barra das páginas
  const map = await part("area-map");
  blit(target, map, 0, 8);
  const [columns, lines] = [32, 20];
  // BuildAreaGlowTilemap: cada casa da seção cheia, e em volta delas as bordas e os cantos
  const wanted = new Set(screen.sections);
  const full = (x: number, y: number) => wanted.has(hoennSectionAt(x - MAP_LEFT, y - MAP_TOP));
  const glow = await part("area-glow");
  const data = emeraldDexData().glow;
  for (let y = 0; y < lines; y++)
    for (let x = 0; x < columns; x++) {
      let tile = data.full;
      if (!full(x, y)) {
        let bits = 0;
        if (full(x + 1, y)) bits |= GLOW.left;
        if (full(x - 1, y)) bits |= GLOW.right;
        if (full(x, y + 1)) bits |= GLOW.top;
        if (full(x, y - 1)) bits |= GLOW.bottom;
        if (full(x + 1, y + 1) && !(bits & (GLOW.left | GLOW.top))) bits |= GLOW.topLeft;
        if (full(x + 1, y - 1) && !(bits & (GLOW.left | GLOW.bottom))) bits |= GLOW.bottomLeft;
        if (full(x - 1, y + 1) && !(bits & (GLOW.right | GLOW.top))) bits |= GLOW.topRight;
        if (full(x - 1, y - 1) && !(bits & (GLOW.right | GLOW.bottom))) bits |= GLOW.bottomRight;
        if (!bits) continue;
        tile = data.map[bits]!;
      }
      blendTile(target, frameOf(glow, tile, 8), x * 8, y * 8 + 8);
    }
  await drawTabs(target, skin, "submenu", "area");
  if (screen.player) await drawHoennPlayer(target, screen.player, screen.player.gender, 8);
  // CreateAreaMarkerSprites: o círculo no meio da seção (o jogo alterna o brilho e os círculos; a imagem mostra os dois)
  const marker = await part("area-marker");
  for (const id of screen.markers) {
    const section = hoennSection(id);
    if (section) blit(target, marker, 8 * (section.x + 1) + 4 + 4 * (section.width - 1) - 8, 8 * section.y + 28 + 4 * (section.height - 1) - 8);
  }
  if (!screen.sections.length && !screen.markers.length) blit(target, await part("area-unknown"), 144, 124);
}

function blendTile(target: RgbaImage, tile: RgbaImage, left: number, top: number): void {
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const from = (y * 8 + x) * 4;
      const to = ((top + y) * target.width + left + x) * 4;
      if (left + x >= target.width || top + y >= target.height || !tile.data[from + 3]) continue;
      for (let c = 0; c < 3; c++) target.data[to + c] = Math.min(31, ((tile.data[from + c]! >> 3) * GLOW_BLEND[0] + (target.data[to + c]! >> 3) * GLOW_BLEND[1]) >> 4) << 3;
    }
}

async function drawCry({ target, kit, skin, text }: Context, mon: EmeraldDexMon): Promise<void> {
  blit(target, await part(skin + "-cry"), 0, 0);
  // a janela da onda (32x7 tiles em 0,12), com o desenho quadriculado de fundo
  const grid = await part("cry-wave");
  for (let y = 96; y < 152; y += 8) for (let x = 0; x < 240; x += 8) blit(target, grid, x, y);
  await drawTabs(target, skin, "submenu", "cry");
  await drawPagePic(target, mon);
  print(target, kit, "normal", EMERALD_DEX_TEXT.cryOf, 82, 33, text);
  print(target, kit, fitFont(kit, mon.name, 62), mon.name, 82, 49, text);
  const { points, needle } = cryWave(mon.dex);
  const colors = emeraldDexData().wave;
  let previous = 28;
  points.forEach((y, x) => {
    // DrawWaveformSegment: o ponto e a linha até o anterior, azul no meio e branca nas pontas
    const step = y > previous ? -1 : 1;
    let row = y;
    do {
      const shade = (Math.trunc(row / 3) - 1) & 15;
      setPixel(target, x, 96 + row, colors[shade < 8 ? 15 - shade : shade]!);
      row += step;
    } while (step < 0 ? row > previous : row < previous);
    previous = y;
  });
  blit(target, await part("cry-meter"), 144, 24);
  drawNeedle(target, await part("cry-needle"), needle);
}

/** O som na taxa do jogo (13379 Hz) por quadro da tela. */
const SAMPLES_PER_FRAME = 224;
const SOUND_RATE = 13379;
const SCREEN_FRAMES = 120;
const NEEDLE_REST = 32;

/**
 * UpdateCryWaveformWindow e SpriteCB_CryMeterNeedle quando o grito acaba de tocar: a cada quadro a onda anda 2 pixels, e
 * a cada 8 quadros o jogo lê 16 amostras do som. Devolve a altura (0 a 55) de cada coluna e o ângulo do ponteiro.
 */
export function cryWave(dex: number): { points: number[]; needle: number } {
  const wav = readFileSync(paths.resolve("assets/pokedex/cries/" + String(dex).padStart(3, "0") + ".wav"));
  const rate = wav.readUInt32LE(24);
  const start = wav.indexOf("data", 12, "latin1") + 8;
  const length = wav.readUInt32LE(start - 4);
  // PCM de 8 bits sem sinal
  const sample = (at: number) => (wav[start + Math.floor((at * rate) / SOUND_RATE)] ?? 128) - 128;
  const frames = Math.min(SCREEN_FRAMES, Math.ceil((length * SOUND_RATE) / rate / SAMPLES_PER_FRAME));
  const height = (value: number) => Math.min(55, Math.floor((((value * 2 + 127) & 255) * 256) / 1152));
  const signed = (value: number) => (value << 24) >> 24;
  const points = Array<number>((SCREEN_FRAMES - frames) * 2).fill(height(0));
  let [needle, target, step] = [NEEDLE_REST, NEEDLE_REST, 0];
  const aim = (value: number) => {
    const rotation = (NEEDLE_REST - signed(value)) & 255;
    target = signed(rotation > NEEDLE_REST && rotation < 224 ? 224 : rotation);
    step = 5;
  };
  for (let frame = 0; frame < frames; frame++) {
    const state = frame % 8;
    const buffer = Array.from({ length: 16 }, (_, i) => sample((frame - state) * SAMPLES_PER_FRAME + i * 2));
    points.push(height(buffer[state * 2]!), height(buffer[state * 2 + 1]!));
    if (state === 0) aim(Math.trunc((Math.max(0, ...buffer.map((value) => signed(value * 2))) * 208) / 256));
    if (state === 4) aim(Math.trunc((((buffer[10]! * 2) & 255) * 208) / 256));
    if (needle < target) {
      needle += step;
      if (needle > target) [needle, target] = [target, 0];
    } else if (needle > target) {
      needle -= step;
      if (needle < target) [needle, target] = [target, 0];
    }
  }
  return { points, needle };
}

/** O ponteiro de 64x64 girado em volta de 184,80 (ObjAffineSet), com o pé no meio do medidor. */
function drawNeedle(target: RgbaImage, image: RgbaImage, rotation: number): void {
  const [cos, sin] = [sine(rotation + 64), sine(rotation)];
  const centerX = 184 + Math.trunc((sine(rotation + 127) * 24) / 256);
  const centerY = 80 + Math.trunc((sine(rotation + 191) * 24) / 256);
  for (let y = -32; y < 32; y++)
    for (let x = -32; x < 32; x++) {
      const sx = 32 + ((cos * x - sin * y) >> 8);
      const sy = 32 + ((sin * x + cos * y) >> 8);
      if (sx < 0 || sy < 0 || sx >= 64 || sy >= 64) continue;
      const from = (sy * image.width + sx) * 4;
      if (image.data[from + 3]) setPixel(target, centerX + x, centerY + y, [image.data[from]!, image.data[from + 1]!, image.data[from + 2]!]);
    }
}

async function drawSize({ target, kit, skin, text }: Context, screen: Extract<EmeraldDexScreen, { mode: "size" }>): Promise<void> {
  blit(target, await part(skin + "-size"), 0, 0);
  await drawTabs(target, skin, "submenu", "size");
  const { sizes, silhouette } = emeraldDexData();
  const [pokemonScale, pokemonOffset, trainerScale, trainerOffset] = sizes[screen.mon.dex] ?? [256, 0, 256, 0];
  const mon = await loadPic(screen.mon.pic);
  if (mon) drawScaledSilhouette(target, mon, 88, 56 + pokemonOffset, pokemonScale, silhouette);
  const trainer = await loadPic(screen.player.pic);
  if (trainer) drawScaledSilhouette(target, trainer, 152, 56 + trainerOffset, trainerScale, silhouette);
  const caption = EMERALD_DEX_TEXT.comparedTo(screen.player.name);
  print(target, kit, "normal", caption, centerX(kit, "normal", caption, 240), 121, text);
}

/** sSearchMenuTopBarItems e sSearchMenuItems: o título e a caixa de cada campo, em tiles. */
const SEARCH_ROWS: Record<Exclude<DexSearchField, "ok">, { y: number; left: number; width: number }> = {
  name: { y: 2, left: 5, width: 12 },
  color: { y: 4, left: 5, width: 12 },
  type1: { y: 6, left: 5, width: 6 },
  type2: { y: 6, left: 11, width: 6 },
  order: { y: 8, left: 5, width: 12 },
  mode: { y: 10, left: 5, width: 12 },
};

/** MAX_SEARCH_PARAM_ON_SCREEN. */
export const DEX_SEARCH_ROWS = 6;

async function drawSearch({ target, kit }: Context, screen: Extract<EmeraldDexScreen, { mode: "search" }>): Promise<void> {
  const game = screen.national ? "national" : "hoenn";
  const banks = await Promise.all([0, 1, 2, 3].map((bank) => part("search-" + game + "-" + bank)));
  blit(target, banks[0]!, 0, 0);
  // SetSearchRectHighlight: banco 0 aceso, 1 apagado e 3 desligado (os campos que a aba TROCAR não usa)
  const paint = (bank: number, x: number, y: number, width: number) => blit(target, banks[bank]!, x * 8, y * 8, { sx: x * 8, sy: y * 8, width: width * 8, height: 16 });
  paint(screen.tab === "search" ? 0 : 1, 0, 0, 5);
  paint(screen.tab === "shift" ? 0 : 1, 6, 0, 5);
  paint(1, 12, 0, 5);
  const fields = (Object.keys(SEARCH_ROWS) as (keyof typeof SEARCH_ROWS)[]).filter((field) => field !== "mode" || screen.national);
  for (const field of fields) {
    const { y, left, width } = SEARCH_ROWS[field];
    const type = field === "type1" || field === "type2";
    const off = screen.tab === "shift" && field !== "order" && field !== "mode" ? 3 : 1;
    const chosen = screen.field === field;
    if (field !== "type2") paint(chosen || (type && screen.field === "type2") ? 0 : off, 0, y, 5);
    paint(chosen ? 0 : off, left, y, width);
  }
  paint(screen.field === "ok" ? 0 : 1, 0, screen.national ? 12 : 10, 5);

  const colors = emeraldDexData().search;
  const text = ink(colors, 15, 2);
  const write = (value: string, x: number, y: number, width: number) => print(target, kit, fitFont(kit, value, width), value, x, y, text);
  for (const field of fields) {
    const { y, left, width } = SEARCH_ROWS[field];
    write(screen.values[field], left * 8 + 5, y * 8 + 1, width * 8 - 8);
  }
  write(wrap(kit, "normal", screen.description, 224, 2), 8, 121, 224);
  if (!screen.options) return;
  // DrawOrEraseSearchParameterBox e PrintSearchParameterText
  blit(target, await part("search-" + game + "-box"), 136, 0);
  const { titles, cursor } = screen.options;
  const top = Math.max(0, Math.min(cursor - (DEX_SEARCH_ROWS - 1), titles.length - DEX_SEARCH_ROWS));
  titles.slice(top, top + DEX_SEARCH_ROWS).forEach((title, line) => write(title, 152, line * 16 + 9, 84));
  print(target, kit, "normal", "▶", 144, (cursor - top) * 16 + 9, text);
  const arrow = await part("arrow");
  if (top > 0) blit(target, arrow, 176, 0);
  if (top + DEX_SEARCH_ROWS < titles.length) blit(target, flipVertical(arrow), 176, 104);
}

export async function renderEmeraldDexScreen(screen: EmeraldDexScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeEmeraldDexScreen(screen), scale);
}
