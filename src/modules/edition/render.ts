import { drawText, encodeText, measureText } from "../battle-render/font.js";
import { blit, createImage, cropImage, encodePng, fillRect, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { image } from "../campaign/render.js";
import type { EditionId } from "../../domain/games.js";

/**
 * As imagens do menu de versões: a tela de título de cada jogo (assets/editions, de tools/scraper/overworld/editionArt.ts)
 * com os Pokémon do que está aberto embaixo, em ícones.
 */
export interface EditionIcon {
  file: string;
  /** embaixo do ícone (o preço do prêmio) */
  label?: string;
  selected?: boolean;
}

export type EditionPanel =
  | { kind: "grid"; title: string; groups: { /** o nome da parte, quando há mais de uma */ title?: string; icons: EditionIcon[] }[] }
  | { kind: "trades"; title: string; rows: { give: string; get: string; place: string }[] };

const WIDTH = 240;
const TITLE_HEIGHT = 152;
const ICON = 32;
const COLUMNS = 7;
/** A linha com o nome de cada parte da lista. */
const HEADING = 14;
const WHITE: Rgb = [255, 255, 255];
const INK: Rgb = [98, 98, 98];
const SHADE: Rgb = [213, 213, 205];
const PICK: Rgb = [255, 238, 148];
const PICK_EDGE: Rgb = [230, 172, 49];

/** A cor de cada versão na faixa do título e a faixa de trás da tela de abertura. */
const TONES: Record<EditionId, { strip: Rgb; shadow: Rgb; band: Rgb; /** Hoenn: o meio do lendário na tela, que é o fundo inteiro */ focus?: number }> = {
  firered: { strip: [205, 65, 41], shadow: [115, 24, 16], band: [65, 180, 164] },
  leafgreen: { strip: [57, 148, 82], shadow: [16, 82, 41], band: [230, 123, 90] },
  emerald: { strip: [24, 139, 98], shadow: [8, 74, 49], band: [16, 82, 57], focus: 120 },
  ruby: { strip: [189, 32, 49], shadow: [98, 8, 24], band: [82, 8, 16], focus: 80 },
  sapphire: { strip: [41, 90, 189], shadow: [16, 41, 106], band: [8, 32, 90], focus: 120 },
};

const art = (edition: EditionId, layer: "screen" | "mon" | "brand" | "name") => image("assets/editions/" + edition + "/" + layer + ".png");

/** A parte desenhada de uma camada, sem a sobra transparente. */
function trimmed(source: RgbaImage): RgbaImage {
  let [left, right, first, last] = [source.width, 0, source.height, 0];
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      if (!source.data[(y * source.width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      first = Math.min(first, y);
      last = Math.max(last, y);
    }
  }
  return right < left ? createImage(1, 1) : cropImage(source, left, first, right - left + 1, last - first + 1);
}

async function writer(target: RgbaImage) {
  const set = await loadDefaultBattleAssets().then((assets) => assets.fontSet("firered-leafgreen"));
  const width = (text: string, font: string) => measureText(encodeText(text, set.charmap), set.faces, font);
  return (text: string, x: number, y: number, fg: Rgb, shadow: Rgb, options: { font?: string; center?: boolean } = {}) => {
    const font = options.font ?? "normal";
    drawText(target, encodeText(text, set.charmap), { fonts: set.faces, font, x: options.center ? Math.round(x - width(text, font) / 2) : x, y, colors: { fg, shadow, bg: null } });
  };
}

/** As versões da região lado a lado: a primeira tela do menu. */
export async function renderEditionChoice(editions: EditionId[]): Promise<Buffer> {
  // três nomes não cabem nos 240 da tela do jogo
  const full = editions.length > 2 ? 312 : WIDTH;
  const target = createImage(full, 200);
  fillRect(target, 0, 0, full, 200, [0, 0, 0]);
  const slot = full / editions.length;
  for (const [index, edition] of editions.entries()) fillRect(target, Math.round(index * slot), 46, Math.ceil(slot), 116, TONES[edition].band);
  for (const [index, edition] of editions.entries()) {
    const cx = Math.round((index + 0.5) * slot);
    const { focus } = TONES[edition];
    const mon = await art(edition, "mon");
    if (focus !== undefined) blit(target, cropImage(mon, Math.round(focus - slot / 2), 0, Math.floor(slot), 154), Math.round(index * slot), 46);
    else {
      const cut = trimmed(mon);
      blit(target, cut, Math.round(cx - cut.width / 2), 196 - cut.height);
    }
    const name = trimmed(await art(edition, "name"));
    blit(target, name, Math.round(cx - name.width / 2), 58);
  }
  const brand = trimmed(await art(editions[0]!, "brand"));
  blit(target, brand, Math.round((full - brand.width) / 2), 2);
  return encodePng(target, 3);
}

function box(target: RgbaImage, x: number, y: number): void {
  fillRect(target, x, y, ICON, ICON, PICK_EDGE);
  fillRect(target, x + 1, y + 1, ICON - 2, ICON - 2, PICK);
}

/** A tela de título da versão com o painel do que está aberto. */
export async function renderEdition(edition: EditionId, panel: EditionPanel): Promise<Buffer> {
  const labelled = panel.kind === "grid" && panel.groups.some((group) => group.icons.some((icon) => icon.label));
  const columns = panel.kind === "grid" ? Math.min(COLUMNS, Math.max(1, labelled ? 5 : COLUMNS)) : 1;
  const cell = { width: labelled ? 44 : ICON, height: ICON + (labelled ? 12 : 0) };
  const body = panel.kind === "grid" ? panel.groups.reduce((sum, group) => sum + (group.title ? HEADING : 0) + Math.ceil(group.icons.length / columns) * cell.height, 0) : panel.rows.length * 34;
  const height = TITLE_HEIGHT + 16 + 8 + body;
  const target = createImage(WIDTH, height);
  const tone = TONES[edition];
  blit(target, cropImage(await art(edition, "screen"), 0, 0, WIDTH, TITLE_HEIGHT), 0, 0);
  fillRect(target, 0, TITLE_HEIGHT, WIDTH, height - TITLE_HEIGHT, tone.strip);
  fillRect(target, 4, TITLE_HEIGHT + 16, WIDTH - 8, height - TITLE_HEIGHT - 20, WHITE);
  const write = await writer(target);
  write(panel.title, WIDTH / 2, TITLE_HEIGHT + 1, WHITE, tone.shadow, { center: true });
  const top = TITLE_HEIGHT + 18;
  if (panel.kind === "grid") {
    let start = top;
    for (const { title, icons } of panel.groups) {
      if (title) {
        write(title, WIDTH / 2, start, INK, SHADE, { center: true });
        start += HEADING;
      }
      for (const [index, icon] of icons.entries()) {
        const row = Math.floor(index / columns);
        const inRow = Math.min(columns, icons.length - row * columns);
        const x = Math.round((WIDTH - inRow * cell.width) / 2 + (index % columns) * cell.width + (cell.width - ICON) / 2);
        const y = start + row * cell.height;
        if (icon.selected) box(target, x, y);
        blit(target, await image(icon.file), x, y);
        if (icon.label) write(icon.label, x + ICON / 2, y + ICON - 2, INK, SHADE, { font: "small", center: true });
      }
      start += Math.ceil(icons.length / columns) * cell.height;
    }
  } else {
    for (const [index, trade] of panel.rows.entries()) {
      const y = top + index * 34;
      write("Dê", 10, y + 10, INK, SHADE);
      blit(target, await image(trade.give), 26, y);
      write("e receba", 62, y + 10, INK, SHADE);
      blit(target, await image(trade.get), 108, y);
      write(trade.place, 144, y + 12, INK, SHADE, { font: "small" });
    }
  }
  return encodePng(target, 3);
}
