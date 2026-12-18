import { drawMessageWindow } from "../battle-render/dialogue.js";
import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets, wrapBattleText } from "../battle-render/scene.js";
import { image, sprite } from "../campaign/render.js";
import type { World } from "../campaign/world.js";
import { drawControls } from "../pokedex-render/index.js";

/**
 * O Fame Checker do FireRed (fame_checker.c): BG3 e BG2 com a lista em FCWINDOWID_LIST (8x10 tiles em 1,3: linhas de
 * 14 pixels, 5 à mostra), a ajuda em FCWINDOWID_UIHELP (24x2 em 6,0, fonte pequena alinhada em 188), os 6 ícones dos
 * fatos (CreateAllFlavorTextIcons: 114 + 47 * coluna, 47 + 27 * linha; o "?" em 31 + 27 * linha), o cursor dos ícones,
 * a caixa do lugar (FCWINDOWID_ICONDESC, 11x4 em 15,10) e a caixa de mensagem (DrawDialogueFrame em 2,15). No modo de
 * escolher (START), o aparelho do BG1 entra pela direita com o retrato em 148,66 e a Poké Ball girando em 226,66.
 */

const DIR = "assets/fame-checker/";
const LIST = { x: 8, y: 24, width: 64, height: 80 };
const LIST_ROWS = 5;
const ROW = 14;
const HELP = { right: 48 + 188, y: 0 };
const ICON_DESC = { x: 120, y: 80, width: 88, height: 32 };
// GetTextWindowPalette(2) (graphics/text_window/stdpal_2.pal): 1 branco, 2 cinza-escuro, 3 cinza-claro, 6 e 7 verde
const WHITE: Rgb = [255, 255, 255];
const DARK_GRAY: Rgb = [98, 98, 98];
const LIGHT_GRAY: Rgb = [213, 213, 205];
const GREEN: Rgb = [32, 156, 8];
const LIGHT_GREEN: Rgb = [148, 246, 148];

export interface FameCheckerListEntry {
  key: string;
  name: string;
  /** FCPICKSTATE_SILHOUETTE: o retrato aparece só como sombra. */
  silhouette: boolean;
}

export interface FameCheckerScreen {
  mode: "main" | "reading" | "pick";
  persons: FameCheckerListEntry[];
  /** Posição na lista (com cancel, persons.length = "Cancelar"). */
  cursor: number;
  /** true = o "Cancelar" do jogo no fim da lista; padrão sem ele (no Discord não há botão de cancelar). */
  cancel?: boolean;
  /** Os 6 fatos da pessoa: o ícone de quem contou ou null ("?"). */
  icons: (string | null)[];
  /** Lendo um fato: qual, e de onde ele veio. */
  fact?: number;
  location?: string;
  object?: string;
  /** Até 2 linhas na caixa de mensagem. */
  message?: string;
}

const CANCEL = "Cancelar";

function helpText(screen: FameCheckerScreen, hasFacts: boolean): string {
  if (screen.mode === "reading") return "{A}LER {B}VOLTAR";
  if (screen.mode === "pick" || !hasFacts) return "{START}VER {UPDOWN}MOVER {B}VOLTAR";
  return "{START}VER {UPDOWN}MOVER {A}OK";
}

function flipVertical(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  const stride = source.width * 4;
  for (let y = 0; y < source.height; y++) out.data.set(source.data.subarray(y * stride, (y + 1) * stride), (source.height - 1 - y) * stride);
  return out;
}

function silhouette(source: RgbaImage): RgbaImage {
  const out = createImage(source.width, source.height);
  out.data.set(source.data);
  for (let i = 0; i < out.data.length; i += 4) if (out.data[i + 3]) out.data.set([0, 0, 0], i);
  return out;
}

export async function composeFameChecker(world: World, screen: FameCheckerScreen): Promise<RgbaImage> {
  const assets = await loadDefaultBattleAssets();
  const fonts = await assets.fontSet("firered-leafgreen");
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  blit(target, await image(DIR + (screen.mode === "pick" ? "pick.png" : screen.mode === "reading" ? "reading.png" : "main.png")), 0, 0);
  const print = (text: string, font: string, x: number, y: number, fg: Rgb, shadow: Rgb, clip?: { x: number; y: number; width: number; height: number }) =>
    drawText(target, encodeText(text, fonts.charmap), { fonts: fonts.faces, font, x, y, colors: { fg, shadow, bg: null }, ...(clip ? { clip } : {}) });
  const width = (text: string, font: string) => measureText(encodeText(text, fonts.charmap), fonts.faces, font);

  // a lista (FC_DoMoveCursor: o escolhido em verde), com o "Cancelar" no fim só com cancel
  const labels = [...screen.persons.map((person) => person.name), ...(screen.cancel ? [CANCEL] : [])];
  const cursor = Math.max(0, Math.min(screen.cursor, labels.length - 1));
  const top = Math.max(0, Math.min(cursor - LIST_ROWS + 1, labels.length - LIST_ROWS));
  for (let row = 0; row < Math.min(LIST_ROWS, labels.length); row++) {
    const index = top + row;
    const selected = index === cursor;
    print(labels[index]!, "normal", LIST.x + 8, LIST.y + 4 + row * ROW, selected ? GREEN : DARK_GRAY, selected ? LIGHT_GREEN : LIGHT_GRAY, LIST);
    if (selected) print("▶", "normal", LIST.x, LIST.y + 4 + row * ROW, DARK_GRAY, LIGHT_GRAY, LIST);
  }
  // FC_CreateScrollIndicatorArrowPair: as setas (cima em 40,26 e baixo em 40,100) com mais de 5 nomes
  if (labels.length > LIST_ROWS) {
    const up = cropImage(await image("assets/pokedex/arrows.png"), 0, 16, 16, 16);
    if (top > 0) blit(target, up, 40 - 8, 26 - 8);
    if (top + LIST_ROWS < labels.length) blit(target, flipVertical(up), 40 - 8, 100 - 8);
  }

  const person = screen.persons[cursor];
  const hasFacts = screen.icons.some(Boolean);
  if (screen.mode === "pick" && person) {
    const pic = await image(DIR + "persons/" + person.key + ".png");
    blit(target, person.silhouette ? silhouette(pic) : pic, 148 - 32, 66 - 32);
    blit(target, await image(DIR + "pokeball.png"), 226 - 16, 66 - 16);
  } else if (person) {
    for (let i = 0; i < 6; i++) {
      const x = 114 + 47 * (i % 3);
      const icon = screen.icons[i];
      const drawn = icon ? await sprite(world, icon, "down") : undefined;
      if (drawn) blit(target, drawn, x - Math.floor(drawn.width / 2), 47 + 27 * Math.floor(i / 3) - drawn.height);
      else blit(target, await image(DIR + "question.png"), x - 8, 31 + 27 * Math.floor(i / 3) - 16);
    }
    if (screen.mode === "reading" && screen.fact !== undefined) {
      blit(target, await image(DIR + "cursor.png"), 114 + 47 * (screen.fact % 3) - 16, 34 + 27 * Math.floor(screen.fact / 3) - 16);
      for (const [line, text] of [[0, screen.location ?? ""], [10, screen.object ?? ""]] as const) {
        print(text, "small", ICON_DESC.x + Math.max(0, Math.floor((84 - width(text, "small")) / 2)), ICON_DESC.y + line, DARK_GRAY, LIGHT_GRAY, ICON_DESC);
      }
    }
  }
  await drawControls(target, helpText(screen, hasFacts), fonts, { fg: WHITE, shadow: DARK_GRAY, bg: null }, image, HELP);
  const message = screen.message ? wrapBattleText(screen.message, (line) => width(line, "normal") <= 26 * 8, 2) : "";
  await drawMessageWindow(target, assets, fonts, message);
  return target;
}

export async function renderFameChecker(world: World, screen: FameCheckerScreen, scale = 3): Promise<Buffer> {
  return encodePng(await composeFameChecker(world, screen), scale);
}
