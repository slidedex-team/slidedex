import { blit, createImage, encodePng, fillRect, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { centerX, drawWindow, emeraldKit, fitFont, frameOf, hoennImage, hoennManifest, ink, print, rightX, sine, textWidth, windowBox, wrap, type EmeraldFont, type EmeraldKit, type Ink } from "./kit.js";
import { cellInSection, drawHoennCursor, drawHoennMap, drawHoennPlayer, hoennSectionAt, hoennSectionName, hoennSectionType, MAP_LEFT, MAP_TOP } from "./region.js";

/**
 * O PokéNav do Emerald (pokenav*.c): o menu, o mapa de Hoenn com zoom, a condição, a busca, o Match Call e as fitas.
 * SWITCH OFF, CANCEL e as dicas da barra de baixo não saem: no Discord são botões da mensagem.
 */

export type PokenavCondition = "cool" | "beauty" | "cute" | "smart" | "tough";
export type PokenavOption = "hoenn-map" | "condition" | "match-call" | "ribbons" | "party" | "search" | PokenavCondition;

export interface PokenavMon {
  name: string;
  gender?: "male" | "female" | undefined;
  level: number;
}

export interface MatchCallEntry {
  /** A classe do treinador, ou o que o personagem é (gTrainerClassNames e a descrição dos especiais). */
  title: string;
  name: string;
  /** A Poké Ball na ponta da linha: o treinador quer uma revanche. */
  rematch?: boolean | undefined;
}

/** sRibbonData: as fitas na ordem do jogo; as de concurso são uma por classe vencida. */
export type RibbonId = keyof typeof RIBBONS;

export type EmeraldPokenavScreen = { frame?: number } & (
  | {
      mode: "menu";
      menu: "main" | "condition" | "search";
      options: readonly PokenavOption[];
      cursor: number;
      /** A luz azul: há uma revanche marcada no lugar em que o jogador está. */
      rematchNearby?: boolean;
      /** RIBBONS sem nenhum Pokémon com fita: a caixa avisa em vez de descrever a opção. */
      noRibbons?: boolean;
    }
  | {
      mode: "map";
      zoom: boolean;
      /** A casa do mapa; sem isto, o jogador está numa ilha de evento e o mapa fica escuro, com o nome dela. */
      cursor?: { x: number; y: number } | undefined;
      away?: string | undefined;
      player?: { x: number; y: number } | undefined;
      gender: "male" | "female";
      flags: readonly string[];
      /** Qual das cinco cores do mapa da cidade a legenda explica (no jogo elas passam uma a uma). */
      legend?: number;
    }
  | {
      mode: "condition";
      mon: PokenavMon & { egg?: boolean; pic: string; condition: Record<PokenavCondition, number>; sheen: number };
      /** Pela equipe: as Poké Balls da direita. */
      party?: { size: number; index: number };
      /** Pela busca: a colocação e onde o Pokémon está (a equipe ou o nome da caixa). */
      found?: { by: PokenavCondition; rank: number; box?: string | undefined };
    }
  | { mode: "search-results"; by: PokenavCondition; mons: PokenavMon[]; cursor: number; rank: number }
  | {
      mode: "match-call";
      entries: MatchCallEntry[];
      cursor: number;
      place?: string | undefined;
      battles: number;
      /** O menu do treinador escolhido, no lugar dos números. */
      options?: { cursor: number; list: readonly ("call" | "check")[] } | undefined;
      /** A ligação: a fala na caixa do PokéNav, ou o aviso de que o treinador está ao lado. */
      call?: { text: string } | "close-by" | undefined;
    }
  | {
      mode: "match-call-check";
      entry: MatchCallEntry;
      place?: string | undefined;
      pic?: string | undefined;
      strategy: string;
      pokemon: string;
      introduction: readonly [string, string];
    }
  | { mode: "ribbon-list"; mons: (PokenavMon & { ribbons: number })[]; cursor: number }
  | {
      mode: "ribbons";
      mon: PokenavMon & { pic: string };
      index: number;
      total: number;
      ribbons: RibbonId[];
      /** A fita aberta e, nas de presente, as duas linhas que vieram com ela. */
      selected?: { ribbon: RibbonId; text?: readonly [string, string] } | undefined;
    }
);

export const POKENAV_TEXT = {
  header: { main: "MENU PRINCIPAL", condition: "CONDIÇÃO", "match-call": "MATCH CALL", ribbons: "FITAS", map: "MAPA HOENN", full: "INTEIRO", zoom: "ZOOM" },
  option: {
    "hoenn-map": "MAPA DE HOENN",
    condition: "CONDIÇÃO",
    "match-call": "MATCH CALL",
    ribbons: "FITAS",
    party: "EQUIPE",
    search: "BUSCA",
    cool: "ESTILO",
    beauty: "BELEZA",
    cute: "FOFURA",
    smart: "INTELIGÊNCIA",
    tough: "FORÇA",
  } satisfies Record<PokenavOption, string>,
  description: {
    "hoenn-map": "Veja o mapa da região de HOENN.",
    condition: "Veja os POKéMON em detalhes.",
    "match-call": "Ligue para um TREINADOR registrado.",
    ribbons: "Veja as FITAS obtidas.",
    party: "Veja os POKéMON da equipe em detalhes.",
    search: "Veja todos os POKéMON em detalhes.",
    cool: "Encontre POKéMON com ESTILO.",
    beauty: "Encontre POKéMON com BELEZA.",
    cute: "Encontre POKéMON com FOFURA.",
    smart: "Encontre POKéMON com INTELIGÊNCIA.",
    tough: "Encontre POKéMON com FORÇA.",
  } satisfies Record<PokenavOption, string>,
  noRibbons: "Nenhum POKéMON tem FITAS.",
  egg: "OVO",
  inParty: "NA EQUIPE",
  registered: "Registrados",
  battles: "Batalhas",
  unknown: "DESCONHECIDO",
  call: "LIGAR",
  check: "VER DADOS",
  strategy: "ESTRATÉGIA",
  trainerPokemon: "POKéMON DO TREINADOR",
  introduction: "APRESENTAÇÃO",
  closeBy: "Esse TREINADOR está aqui perto.\nFale com ele em pessoa!",
  ribbons: (count: number) => "FITAS " + count,
} as const;

/** GetPokenavMainMenuType: o Match Call e as FITAS aparecem no menu quando o jogo os libera. */
export function pokenavMainOptions(flags: readonly string[]): PokenavOption[] {
  const options: PokenavOption[] = ["hoenn-map", "condition"];
  if (!flags.includes("FLAG_ADDED_MATCH_CALL_TO_POKENAV")) return options;
  return flags.includes("FLAG_SYS_RIBBON_GET") ? [...options, "match-call", "ribbons"] : [...options, "match-call"];
}
export const POKENAV_CONDITION_OPTIONS: readonly PokenavOption[] = ["party", "search"];
export const POKENAV_SEARCH_OPTIONS: readonly PokenavCondition[] = ["cool", "beauty", "cute", "smart", "tough"];

const contest = (name: string, bank: number) =>
  (["NORMAL", "SUPER", "HYPER", "MASTER"] as const).map((rank, index) => ({ icon: index + 1, bank, text: ["CONCURSO DE " + name, "Venceu na Classe " + rank[0] + rank.slice(1).toLowerCase() + "!"] as const }));
const [cool, beauty, cute, smart, tough] = [contest("ESTILO", 1), contest("BELEZA", 2), contest("FOFURA", 3), contest("INTELIGÊNCIA", 4), contest("FORÇA", 5)] as const;

/** sRibbonGfxData (o desenho e a paleta) e gRibbonDescriptionPointers; o texto das de presente vem com a fita. */
export const RIBBONS = {
  champion: { icon: 0, bank: 1, text: ["Venceu a LIGA e entrou", "no HALL DA FAMA."] },
  "cool-normal": cool[0]!,
  "cool-super": cool[1]!,
  "cool-hyper": cool[2]!,
  "cool-master": cool[3]!,
  "beauty-normal": beauty[0]!,
  "beauty-super": beauty[1]!,
  "beauty-hyper": beauty[2]!,
  "beauty-master": beauty[3]!,
  "cute-normal": cute[0]!,
  "cute-super": cute[1]!,
  "cute-hyper": cute[2]!,
  "cute-master": cute[3]!,
  "smart-normal": smart[0]!,
  "smart-super": smart[1]!,
  "smart-hyper": smart[2]!,
  "smart-master": smart[3]!,
  "tough-normal": tough[0]!,
  "tough-super": tough[1]!,
  "tough-hyper": tough[2]!,
  "tough-master": tough[3]!,
  winning: { icon: 5, bank: 1, text: ["Por vencer o Nível 50", "da BATTLE TOWER."] },
  victory: { icon: 6, bank: 1, text: ["Por vencer o Nível Livre", "da BATTLE TOWER."] },
  artist: { icon: 7, bank: 2, text: ["FITA de quem foi modelo", "de um super desenho."] },
  effort: { icon: 8, bank: 3, text: ["FITA dada a quem", "se esforça muito."] },
  marine: { icon: 9, bank: 2, gift: true },
  land: { icon: 9, bank: 4, gift: true },
  sky: { icon: 9, bank: 5, gift: true },
  country: { icon: 10, bank: 4, gift: true },
  national: { icon: 10, bank: 5, gift: true },
  earth: { icon: 11, bank: 1, gift: true },
  world: { icon: 11, bank: 2, gift: true },
} satisfies Record<string, { icon: number; bank: number; text?: readonly [string, string]; gift?: boolean }>;

const RIBBON_ORDER = Object.keys(RIBBONS) as RibbonId[];
const RIBBONS_PER_ROW = 9;
/** GIFT_RIBBON_START_POS: as de presente ficam numa linha só delas, depois das outras 25. */
const GIFT_ROW_START = 27;

/** A posição (coluna e linha) de cada fita na grade do resumo, na ordem do jogo. */
export function ribbonGrid(ribbons: readonly RibbonId[]): { ribbon: RibbonId; column: number; row: number }[] {
  const have = RIBBON_ORDER.filter((id) => ribbons.includes(id));
  const isGift = (id: RibbonId) => "gift" in RIBBONS[id];
  const place = (list: RibbonId[], start: number) => list.map((ribbon, i) => ({ ribbon, column: (start + i) % RIBBONS_PER_ROW, row: Math.floor((start + i) / RIBBONS_PER_ROW) }));
  return [...place(have.filter((id) => !isGift(id)), 0), ...place(have.filter(isGift), GIFT_ROW_START)];
}

interface PokenavManifest {
  colors: {
    message: Rgb[];
    condition: Rgb[];
    graph: Rgb;
    search: { frame: Rgb[]; list: Rgb[] };
    ribbonList: { frame: Rgb[]; list: Rgb[] };
    ribbons: { frame: Rgb[]; mon: Rgb[] };
    matchCall: { frame: Rgb[]; list: Rgb[]; message: Rgb[] };
    info: Rgb[];
  };
  cities: Record<string, string[]>;
  landmarks: { section: string; cell: number; places: { name: string; flag?: string }[] }[];
}

const data = (): PokenavManifest => hoennManifest<PokenavManifest>("pokenav");
const part = (file: string) => hoennImage("pokenav/" + file + ".png");

interface Context {
  target: RgbaImage;
  kit: EmeraldKit;
}

type Screen<Mode extends EmeraldPokenavScreen["mode"]> = Extract<EmeraldPokenavScreen, { mode: Mode }>;

export async function composeEmeraldPokenavScreen(screen: EmeraldPokenavScreen): Promise<RgbaImage> {
  const context: Context = { target: createImage(240, 160), kit: await emeraldKit() };
  if (screen.mode === "menu") await drawMenuScreen(context, screen);
  else {
    if (screen.mode === "map") await drawMapScreen(context, screen);
    else if (screen.mode === "condition") await drawCondition(context, screen);
    else if (screen.mode === "search-results") await drawSearchResults(context, screen);
    else if (screen.mode === "match-call") await drawMatchCall(context, screen);
    else if (screen.mode === "match-call-check") await drawCheckPage(context, screen);
    else if (screen.mode === "ribbon-list") await drawRibbonList(context, screen);
    else await drawRibbons(context, screen);
  }
  return context.target;
}

export async function renderEmeraldPokenavScreen(screen: EmeraldPokenavScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeEmeraldPokenavScreen(screen), scale);
}

const LABEL_INK: Ink = { fg: [255, 255, 255], shadow: [82, 82, 74] };

/** Um rótulo do jogo com o texto trocado: a faixa da etiqueta cobre a palavra em inglês, e a nova sai na mesma fonte. */
async function label({ kit }: Context, file: string, text: string, area: { left: number; width: number; top: number; center?: boolean }): Promise<RgbaImage> {
  const source = await part(file);
  const image = { ...source, data: new Uint8Array(source.data) };
  const { left, width, top } = area;
  // cada linha da etiqueta tem uma cor só: a da coluna 2, antes de qualquer letra ou quadradinho
  for (let y = 0; y < image.height; y++) for (let x = left; x < left + width; x++) image.data.set(image.data.subarray((y * image.width + 2) * 4, (y * image.width + 3) * 4), (y * image.width + x) * 4);
  print(image, kit, "narrow", text, left + (area.center ? centerX(kit, "narrow", text, width) : 0), top - 3, LABEL_INK);
  return image;
}

type Header = "main-menu" | "condition" | "match-call" | "ribbons";
const HEADER_TEXT: Record<Header, string> = { "main-menu": POKENAV_TEXT.header.main, condition: POKENAV_TEXT.header.condition, "match-call": POKENAV_TEXT.header["match-call"], ribbons: POKENAV_TEXT.header.ribbons };

/** ShowLeftHeaderGfx: o cabeçalho de 128x32 na esquerda e, embaixo dele, o da página. */
async function drawHeader(context: Context, header: Header, top: number, sub?: "party" | "search" | PokenavCondition): Promise<void> {
  if (sub) blit(context.target, await label(context, "subheader-" + sub, POKENAV_TEXT.option[sub], { left: 1, width: 61, top: 4, center: true }), 0, top + 26);
  blit(context.target, await label(context, "header-" + header, HEADER_TEXT[header], { left: 1, width: 85, top: 7, center: true }), 0, top);
}

/** A barra de baixo das páginas (BG0 rolado 32 pixels), sem as dicas dos botões A e B. */
const drawBar = async (target: RgbaImage): Promise<void> => blit(target, await part("bar"), 0, 144);

/** sPokenavMenuOptionLabelGfx: a altura da primeira opção e a distância entre elas. */
const MENUS = { main: { top: 42, step: 20 }, condition: { top: 56, step: 20 }, search: { top: 40, step: 16 } } as const;
/** BLDY no meio do vaivém do brilho da opção escolhida (gSineTable >> 5 vai de 0 a 8). */
const OPTION_GLOW = 4;

async function drawMenuScreen(context: Context, screen: Screen<"menu">): Promise<void> {
  const { target, kit } = context;
  blit(target, await part(screen.menu === "main" ? "menu" : "menu-condition"), 0, 0);
  if (screen.rematchNearby) blit(target, await part("blue-light"), 0, 88);
  const { top, step } = MENUS[screen.menu];
  for (const [index, option] of screen.options.entries()) {
    const chosen = index === screen.cursor;
    const left = screen.menu === "search" ? 8 : 15;
    const image = await label(context, "option-" + option, POKENAV_TEXT.option[option], { left, width: 96, top: 4 });
    // OPTION_SELECTED_X e OPTION_DEFAULT_X: a escolhida sai 10 pixels para a esquerda e brilha
    if (chosen) for (let i = 0; i < image.data.length; i += 4) for (let c = 0; c < 3; c++) image.data[i + c] = lighten(image.data[i + c]!, OPTION_GLOW);
    blit(target, image, chosen ? 114 : 124, top + index * step - 8);
  }
  if (screen.menu === "main") await drawHeader(context, "main-menu", 32);
  else await drawHeader(context, "condition", 32, screen.menu === "search" ? "search" : undefined);
  const option = screen.options[screen.cursor];
  const text = screen.noRibbons ? POKENAV_TEXT.noRibbons : option ? POKENAV_TEXT.description[option] : "";
  const font = fitFont(kit, text, 192);
  print(target, kit, font, text, 24 + centerX(kit, font, text, 192), 137, ink(data().colors.message, 8, 7));
  blit(target, await part("icon"), 204, -4);
}

/** BLDCNT_EFFECT_LIGHTEN, com 5 bits por cor. */
const lighten = (value: number, amount: number): number => {
  const color = value >> 3;
  const lit = color + (((31 - color) * amount) >> 4);
  return (lit << 3) | (lit >> 2);
};

async function drawMapScreen(context: Context, screen: Screen<"map">): Promise<void> {
  const { target } = context;
  const { cursor, player } = screen;
  if (!cursor) {
    await drawHoennMap(target);
    // BlendRegionMap(RGB_BLACK, 6)
    for (let i = 0; i < target.data.length; i += 4) for (let c = 0; c < 3; c++) target.data[i + c] = ((target.data[i + c]! >> 3) - (((target.data[i + c]! >> 3) * 6) >> 4)) << 3;
    await drawPlaceInfo(context, screen, { section: screen.away ?? "MAPSEC_NONE", cell: 0 }, 96);
  } else {
    if (screen.zoom) await drawZoomedMap(target, cursor);
    else await drawHoennMap(target);
    if (player && !screen.zoom) await drawHoennPlayer(target, player, screen.gender);
    // SpriteCB_PlayerIconMapZoomed: o rosto anda de 16 em 16 em volta do cursor, que fica parado
    if (player && screen.zoom) blit(target, await hoennImage("region/player-" + screen.gender + ".png"), 48 + (player.x - cursor.x) * 16, 62 + (player.y - cursor.y) * 16);
    if (screen.zoom) blit(target, frameOf(await hoennImage("region/cursor-large.png"), 0, 32), 40, 56);
    else await drawHoennCursor(target, cursor);
    await drawPlaceInfo(context, screen, { section: hoennSectionAt(cursor.x, cursor.y), cell: cellInSection(cursor.x, cursor.y) }, screen.zoom ? 0 : 96);
  }
  blit(target, await label(context, "header-map-" + (screen.zoom ? "zoom" : "full"), screen.zoom ? POKENAV_TEXT.header.zoom : POKENAV_TEXT.header.full, { left: 3, width: 52, top: 7, center: true }), 184, 0);
  blit(target, await label(context, "header-map-title", POKENAV_TEXT.header.map, { left: 3, width: 52, top: 7, center: true }), 128, 0);
  await drawBar(target);
}

/** O mapa em dobro com a casa do cursor em volta de 56,72 (CalcZoomScrollParams com a escala 0x80). */
async function drawZoomedMap(target: RgbaImage, cursor: { x: number; y: number }): Promise<void> {
  const map = await hoennImage("region/map.png");
  const left = (cursor.x + MAP_LEFT) * 8 - 24;
  const top = (cursor.y + MAP_TOP) * 8 - 32;
  for (let y = 0; y < 160; y++)
    for (let x = 0; x < 240; x++) {
      const from = (((top + (y >> 1)) & 511) * map.width + ((left + (x >> 1)) & 511)) * 4;
      setPixel(target, x, y, [map.data[from]!, map.data[from + 1]!, map.data[from + 2]!]);
    }
}

/** sMapSecInfoWindowTemplate: o nome do lugar e, com zoom, o desenho da cidade ou os lugares da rota. Sem zoom só o nome aparece. */
async function drawPlaceInfo({ target, kit }: Context, screen: Screen<"map">, at: { section: string; cell: number }, down: number): Promise<void> {
  const window = { left: 17, top: 4 + down / 8, width: 12, height: 13 };
  const { info } = data().colors;
  await drawWindow(target, kit, window, screen.frame, info[1]!);
  const type = hoennSectionType(at.section, screen.flags);
  if (type === "none") return;
  const box = windowBox(window);
  const line = (text: string, row: number) => print(target, kit, "narrow", text, box.x, box.y + 1 + row * 16, ink(info, 2, 3), { clip: box });
  line(hoennSectionName(at.section), 0);
  if (type === "visited" && data().cities[at.section]) {
    const city = data().cities[at.section]![at.cell];
    if (!city) return;
    blit(target, await part(city), 144, box.y + 16);
    blit(target, frameOf(await part("legend"), screen.legend ?? 0, 96, 8), 136, box.y + 96);
  } else if (type !== "not-visited") {
    // GetLandmarkName: os lugares da casa que a flag já revelou
    const places = data().landmarks.find((entry) => entry.section === at.section && entry.cell === at.cell)?.places ?? [];
    places.filter((place) => !place.flag || screen.flags.includes(place.flag)).forEach((place, index) => line(place.name, index + 1));
  }
}

const GENDER = { male: "♂", female: "♀" } as const;

/** O nome em x e, 60 pixels depois, o sexo e o nível. */
export function printMon({ target, kit }: Context, mon: PokenavMon, x: number, y: number, text: Ink, genders: Record<"male" | "female", Ink>): void {
  print(target, kit, "normal", mon.name, x, y, text);
  const sign = mon.gender ? GENDER[mon.gender] : "";
  if (mon.gender) print(target, kit, "normal", sign, x + 60, y, genders[mon.gender]);
  print(target, kit, "normal", "/{LV_2}" + mon.level, x + 60 + textWidth(kit, "normal", sign || GENDER.male), y, text);
}

/** STR_CONV_MODE_RIGHT_ALIGN: o número encostado na direita de um campo de digits algarismos. */
function printNumber({ target, kit }: Context, value: number, digits: number, x: number, y: number, text: Ink): void {
  const shown = String(value);
  print(target, kit, "normal", shown, x + (digits - shown.length) * textWidth(kit, "normal", "0"), y, text);
}

async function loadPic(file: string | undefined): Promise<RgbaImage | undefined> {
  return file ? await (await loadDefaultBattleAssets()).image(file).catch(() => undefined) : undefined;
}

export async function drawPic(target: RgbaImage, file: string | undefined, centerX: number, centerY: number): Promise<void> {
  const pic = await loadPic(file);
  if (pic) blit(target, pic, centerX - 32, centerY - 32, { sx: 0, sy: 0, width: 64, height: 64 });
}

/** sConditionSparkleCoords: os brilhos em volta do Pokémon. */
const SPARKLES = [[0, -35], [20, -28], [33, -10], [33, 10], [20, 28], [0, 35], [-20, 28], [-33, 10], [-33, -10], [-20, -28]] as const;
/** GET_NUM_CONDITION_SPARKLES: um brilho, e mais um a cada 29 pontos de SHEEN (todos com 255). */
export const conditionSparkles = (sheen: number): number => (sheen >= 255 ? SPARKLES.length : Math.floor(sheen / 29) + 1);

async function drawCondition(context: Context, screen: Screen<"condition">): Promise<void> {
  const { target, kit } = context;
  const { mon, party, found } = screen;
  blit(target, await part(found ? "graph-search" : "graph"), 0, 0);
  const { condition: colors } = data().colors;
  paintConditionGraph(target, mon.condition);
  const text = ink(colors, 8, 9);
  if (mon.egg) print(target, kit, "normal", POKENAV_TEXT.egg, 104, 9, text);
  else printMon(context, mon, 104, 9, text, { male: ink(colors, 4, 5), female: ink(colors, 6, 7) });
  if (found) {
    print(target, kit, "normal", found.box ?? POKENAV_TEXT.inParty, 104, 25, text);
    print(target, kit, "normal", "{NO}", 12, 49, text);
    printNumber(context, found.rank, 4, 36, 49, text);
  }
  await drawPic(target, mon.pic, 38, 104);
  if (party) await drawPartyBalls(target, party);
  await drawSparkles(target, mon.sheen);
  await drawHeader(context, "condition", 0, found ? found.by : "party");
  await drawBar(target);
}

/** A equipe na direita: uma Poké Ball por Pokémon, a do escolhido aberta. */
export async function drawPartyBalls(target: RgbaImage, party: { size: number; index: number }): Promise<void> {
  const ball = await part("ball");
  for (let i = 0; i < 6; i++) {
    if (i < party.size) blit(target, frameOf(ball, i === party.index ? 0 : 1, 16), 218, i * 20);
    else blit(target, await part("ball-empty"), 222, i * 20);
  }
}

/** No jogo os brilhos acendem um depois do outro; a imagem mostra todos no quadro mais aberto. */
export async function drawSparkles(target: RgbaImage, sheen: number, centerY = 104): Promise<void> {
  const sparkle = frameOf(await part("sparkle"), 2, 16);
  for (const [x, y] of SPARKLES.slice(0, conditionSparkles(sheen))) blit(target, sparkle, 38 + x - 8, centerY + y - 8);
}

/** BLDALPHA_BLEND(11, 4) do verde sobre o pentágono. */
export function paintConditionGraph(target: RgbaImage, condition: Record<PokenavCondition, number>): void {
  const { graph } = data().colors;
  for (const [y, left, right] of conditionGraph(condition))
    for (let x = left; x < right; x++) {
      const at = (y * target.width + x) * 4;
      for (let c = 0; c < 3; c++) target.data[at + c] = Math.min(31, ((graph[c]! >> 3) * 11 + (target.data[at + c]! >> 3) * 4) >> 4) << 3;
    }
}

/** sConditionToLineLength: de 0 a 255 pontos para 4 a 35 pixels a partir do centro. */
const LINE_STARTS = [0, 1, 2, 3, 4, 5, 7, 9, 11, 13, 17, 21, 25, 31, 37, 43, 51, 59, 67, 77, 87, 97, 109, 121, 135, 149, 165, 181, 198, 216, 235, 255];
export const conditionLength = (value: number): number => 3 + LINE_STARTS.filter((start) => value >= start).length;

const CENTER_X = 155;
const TOP_Y = 56;
const BOTTOM_Y = 121;
const CENTER_Y = 91;
const HEIGHT = BOTTOM_Y - TOP_Y + 1;

/**
 * ConditionGraph_CalcPositions, CalcRightHalf e CalcLeftHalf: as linhas do gráfico em [y, esquerda, direita), uma por
 * metade. As contas são as do jogo, com os mesmos arredondamentos.
 */
export function conditionGraph(condition: Record<PokenavCondition, number>): [number, number, number][] {
  interface Point {
    x: number;
    y: number;
  }
  const corner = (key: PokenavCondition, angle: number): Point => {
    const length = conditionLength(condition[key]);
    const nudge = key === "beauty" || (key === "cute" && length !== 32) ? 1 : 0;
    return { x: CENTER_X + ((length * sine(angle + 64)) >> 8) + nudge, y: CENTER_Y - ((length * sine(angle)) >> 8) };
  };
  const cool = { x: CENTER_X, y: CENTER_Y - conditionLength(condition.cool) };
  const [tough, smart, cute, beauty] = [corner("tough", 115), corner("smart", 166), corner("cute", 218), corner("beauty", 13)];
  const half = () => Array.from({ length: HEIGHT }, () => [0, 0]);
  const [right, left] = [half(), half()];
  const round = (value: number) => (value >> 10) + ((value >> 9) & 1);
  // graph->bottom: a linha em que a de baixo passa de uma metade para a outra
  let crossing = 0;
  const line = (rows: number[][], from: Point, to: Point, side: 0 | 1, other?: number[][]) => {
    const [upper, lower] = from.y < to.y ? [from, to] : [to, from];
    const top = upper.y - TOP_Y;
    const height = lower.y - upper.y;
    const step = height ? Math.trunc(((lower.x - upper.x) << 10) / height) : 0;
    if (other && step === 0) {
      crossing = upper.y;
      rows[top]![1] = from.x + 1;
      other[top]![0] = to.x;
      other[top]![1] = CENTER_X;
      return;
    }
    let x = upper.x << 10;
    let last = rows;
    let current = other && step > 0 ? other : rows;
    for (let i = 0; i <= height; i++, x += step) {
      if (other && step > 0 && current === other && x >= CENTER_X << 10) {
        crossing = upper.y + i;
        current = rows;
      }
      current[top + i]![side] = round(x) + side;
      last = current;
      if (other && step < 0 && current === rows && x < CENTER_X << 10) {
        rows[top + i]![side] = CENTER_X;
        crossing = upper.y + i;
        current = other;
        current[top + i]![side] = round(x) + side;
        last = current;
      }
    }
    last[top + height]![side] = lower.x + side;
  };
  const clear = (rows: number[][], from: number, to: number) => {
    for (let y = from; y < to; y++) rows[y - TOP_Y] = [0, 0];
  };

  line(right, cool.y < beauty.y ? cool : beauty, cool.y < beauty.y ? beauty : cool, cool.y < beauty.y ? 1 : 0);
  line(right, beauty, cute, 1);
  line(right, cute, smart, cute.y <= smart.y ? 1 : 0, left);
  clear(right, TOP_Y, Math.min(cool.y, beauty.y));
  for (let y = cool.y; y <= crossing; y++) right[y - TOP_Y]![0] = CENTER_X;
  clear(right, Math.max(crossing, cute.y) + 1, BOTTOM_Y + 1);
  for (const row of right) if (row[0] === 0 && row[1] !== 0) row[0] = CENTER_X;

  line(left, cool.y < tough.y ? cool : tough, cool.y < tough.y ? tough : cool, cool.y < tough.y ? 0 : 1);
  line(left, tough, smart, 0);
  clear(left, TOP_Y, Math.min(cool.y, tough.y));
  for (let y = cool.y; y <= crossing; y++) left[y - TOP_Y]![1] = CENTER_X;
  clear(left, Math.max(crossing, smart.y + 1), BOTTOM_Y + 1);

  return [left, right].flatMap((rows) => rows.flatMap(([from, to], i): [number, number, number][] => (from! < to! && TOP_Y + i < BOTTOM_Y ? [[TOP_Y + i, from!, to!]] : [])));
}

const LIST_ROWS = 8;
const LIST_TEXT_X = 112;

/** PokenavList_PageDown: a lista anda de 8 em 8, sem passar do fim, e a seta anda dentro da página. */
const pokenavListTop = (cursor: number, total: number): number => Math.max(0, Math.min(cursor - (cursor % LIST_ROWS), total - LIST_ROWS));

/** CreatePokenavList: 8 linhas de 16 pixels a partir de 104,8, atrás da moldura, com as setas da esquerda, de cima e de baixo. */
async function drawList(context: Context, file: string, fill: Rgb, total: number, cursor: number, width: number, row: (index: number, y: number) => void | Promise<void>): Promise<void> {
  const { target } = context;
  fillRect(target, 0, 0, 240, 160, fill);
  const top = pokenavListTop(cursor, total);
  for (let line = 0; line < LIST_ROWS && top + line < total; line++) await row(top + line, 9 + line * 16);
  blit(target, await part(file), 0, 0);
  if (total) blit(target, await part("arrow-right"), 103, 8 + (cursor - top) * 16);
  const x = 104 + (width - 1) * 4 - 8;
  if (top > 0) blit(target, await part("arrow-up"), x, 4);
  if (top + LIST_ROWS < total) blit(target, await part("arrow-down"), x, 132);
}

const listGenders = (list: Rgb[]): Record<"male" | "female", Ink> => ({ male: ink(list, 5, 6), female: ink(list, 7, 8) });

async function drawSearchResults(context: Context, screen: Screen<"search-results">): Promise<void> {
  const { target, kit } = context;
  const { frame, list } = data().colors.search;
  await drawList(context, "search", list[1]!, screen.mons.length, screen.cursor, 17, (index, y) => printMon(context, screen.mons[index]!, LIST_TEXT_X, y, ink(list, 2, 3), listGenders(list)));
  print(target, kit, "normal", "{NO}", 12, 49, ink(frame, 2, 3));
  printNumber(context, screen.rank, 3, 42, 49, ink(frame, 2, 3));
  await drawHeader(context, "condition", 0, screen.by);
  await drawBar(target);
}

/** DrawListIndexNumber: "  1/ 12" no meio da caixinha. */
function printIndex(context: Context, index: number, total: number, y: number, text: Ink): void {
  const { target, kit } = context;
  const digit = textWidth(kit, "normal", "0");
  const slash = textWidth(kit, "normal", "/");
  const x = 8 + Math.floor((56 - digit * 6 - slash) / 2);
  printNumber(context, index + 1, 3, x, y, text);
  print(target, kit, "normal", "/", x + digit * 3, y, text);
  printNumber(context, total, 3, x + digit * 3 + slash, y, text);
}

async function drawRibbonList(context: Context, screen: Screen<"ribbon-list">): Promise<void> {
  const { frame, list } = data().colors.ribbonList;
  await drawList(context, "ribbon-list", list[1]!, screen.mons.length, screen.cursor, 17, (index, y) => {
    const mon = screen.mons[index]!;
    printMon(context, mon, LIST_TEXT_X, y, ink(list, 2, 3), listGenders(list));
    printNumber(context, mon.ribbons, 2, LIST_TEXT_X + 114, y, ink(list, 2, 3));
  });
  printIndex(context, screen.cursor, screen.mons.length, 49, ink(frame, 2, 3));
  await drawHeader(context, "ribbons", 0);
  await drawBar(context.target);
}

async function drawRibbons(context: Context, screen: Screen<"ribbons">): Promise<void> {
  const { target, kit } = context;
  const { frame, mon: colors } = data().colors.ribbons;
  blit(target, await part("ribbons"), 0, 0);
  printMon(context, screen.mon, 112, 9, ink(colors, 2, 3), listGenders(colors));
  printIndex(context, screen.index, screen.total, 41, ink(frame, 2, 3));
  const grid = ribbonGrid(screen.ribbons);
  for (const { ribbon, column, row } of grid) {
    const half = frameOf(await part("ribbon-small-" + RIBBONS[ribbon].bank), RIBBONS[ribbon].icon, 8, 16);
    const [x, y] = [88 + column * 16, 32 + row * 16];
    blit(target, half, x, y);
    for (let px = 0; px < 8; px++) blit(target, half, x + 15 - px, y, { sx: px, sy: 0, width: 1, height: 16 });
  }
  const { selected } = screen;
  const open = selected && grid.find((entry) => entry.ribbon === selected.ribbon);
  const known = open && RIBBONS[open.ribbon];
  const lines = open ? (selected.text ?? (known && "text" in known ? known.text : [])) : [POKENAV_TEXT.ribbons(screen.ribbons.length)];
  lines.forEach((line, index) => print(target, kit, fitFont(kit, line, 128), line, 96, 105 + index * 16, ink(frame, 2, 3)));
  await drawPic(target, screen.mon.pic, 40, 104);
  if (open) blit(target, frameOf(await part("ribbon-big-" + RIBBONS[open.ribbon].bank), RIBBONS[open.ribbon].icon, 32), 80 + open.column * 16, 24 + open.row * 16);
  await drawHeader(context, "ribbons", 0);
  await drawBar(target);
}

/** GetStringClearToWidth: a classe em 69 pixels e o nome em 51, na fonte estreita. */
function printEntry({ target, kit }: Context, entry: MatchCallEntry, y: number, text: Ink): void {
  let title = entry.title;
  while (textWidth(kit, "narrow", title) > 66) title = title.replace(/\s*.…?$/, "…");
  print(target, kit, "narrow", title, LIST_TEXT_X, y, text);
  print(target, kit, "narrow", entry.name, LIST_TEXT_X + 69, y, text);
}

const drawRematch = async (target: RgbaImage, entry: MatchCallEntry, y: number): Promise<void> => {
  if (entry.rematch) blit(target, await part("rematch"), 232, y);
};

function printPlace({ target, kit }: Context, place: string | undefined): void {
  const text = place ?? POKENAV_TEXT.unknown;
  print(target, kit, "narrow", text, centerX(kit, "narrow", text, 88), 41, ink(data().colors.matchCall.frame, 2, 3));
}

async function drawMatchCall(context: Context, screen: Screen<"match-call">): Promise<void> {
  const { target, kit } = context;
  const { frame, list, message } = data().colors.matchCall;
  await drawList(context, "match-call", list[1]!, screen.entries.length, screen.cursor, 16, async (index, y) => {
    printEntry(context, screen.entries[index]!, y, ink(list, 2, 3));
    await drawRematch(target, screen.entries[index]!, y - 1);
  });
  printPlace(context, screen.place);
  const text = ink(frame, 2, 3);
  if (screen.options) {
    screen.options.list.forEach((option, index) => print(target, kit, "narrow", POKENAV_TEXT[option], 16, 73 + index * 16, text));
    blit(target, await part("options-cursor"), 0, 72 + screen.options.cursor * 16);
  } else {
    for (const [title, value, y] of [[POKENAV_TEXT.registered, screen.entries.length, 73], [POKENAV_TEXT.battles, Math.min(99999, screen.battles), 105]] as const) {
      print(target, kit, "narrow", title, 2, y, text);
      print(target, kit, "narrow", String(value), rightX(kit, "narrow", String(value), 86), y + 16, text);
    }
  }
  await drawHeader(context, "match-call", 0);
  await drawBar(target);
  if (!screen.call) return;
  const window = { left: 1, top: 12, width: 28, height: 4 };
  const box = windowBox(window);
  if (screen.call === "close-by") {
    await drawWindow(target, kit, window, screen.frame, message[1]!);
    print(target, kit, "normal", POKENAV_TEXT.closeBy, box.x, box.y + 1, ink(message, 2, 3));
    return;
  }
  await drawCallWindow(target, kit, screen.call.text, window.top);
}

/** DrawMatchCallTextBoxBorder: a janela azul da ligação, no PokéNav e por cima do mapa, com o PokéNav girando na esquerda. */
export async function drawCallWindow(target: RgbaImage, kit: EmeraldKit, text: string, top: number): Promise<void> {
  const { message } = data().colors.matchCall;
  const box = windowBox({ left: 1, top, width: 28, height: 4 });
  // canto, lado e canto em cima, os dois lados, e canto, lado e canto embaixo
  const tiles = await part("call-window");
  const tile = (index: number, x: number, y: number) => blit(target, tiles, x, y, { sx: index * 8, sy: 0, width: 8, height: 8 });
  fillRect(target, box.x, box.y, box.width, box.height, message[1]!);
  for (const [first, y] of [[0, box.y - 8], [5, box.y + box.height]] as const) {
    tile(first, box.x - 8, y);
    for (let x = box.x; x < box.x + box.width; x += 8) tile(first + 1, x, y);
    tile(first + 2, box.x + box.width, y);
  }
  for (let y = box.y; y < box.y + box.height; y += 8) {
    tile(3, box.x - 8, y);
    tile(4, box.x + box.width, y);
  }
  print(target, kit, "normal", wrap(kit, "normal", text, box.width - 32, 2), box.x + 32, box.y + 1, ink(message, 2, 3));
  blit(target, await part("icon"), box.x, box.y);
}

/** PrintCheckPageInfo: o nome na faixa vermelha, a estratégia, os Pokémon e a apresentação do treinador. */
async function drawCheckPage(context: Context, screen: Screen<"match-call-check">): Promise<void> {
  const { target, kit } = context;
  const { list } = data().colors.matchCall;
  fillRect(target, 0, 0, 240, 160, list[1]!);
  fillRect(target, 96, 8, 136, 16, list[4]!);
  printEntry(context, screen.entry, 9, ink(list, 2, 5));
  await drawRematch(target, screen.entry, 8);
  const line = (row: number, text: string, colors: Ink, fonts: EmeraldFont[] = ["narrow", "small"]) => print(target, kit, fitFont(kit, text, 126, fonts), text, 106, 9 + row * 16, colors);
  const [title, body] = [ink(list, 4, 5), ink(list, 2, 3)];
  line(1, POKENAV_TEXT.strategy, title);
  line(2, screen.strategy, body);
  line(3, POKENAV_TEXT.trainerPokemon, title);
  line(4, screen.pokemon, body);
  line(5, POKENAV_TEXT.introduction, title);
  line(6, screen.introduction[0], body);
  line(7, screen.introduction[1], body);
  blit(target, await part("match-call"), 0, 0);
  printPlace(context, screen.place);
  await drawPic(target, screen.pic, 44, 104);
  await drawHeader(context, "match-call", 0);
  await drawBar(target);
}
