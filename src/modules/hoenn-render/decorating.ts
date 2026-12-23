import { DECOR_MENU_COLORS } from "../campaign/emerald/secretBaseData.js";
import { blit, type RgbaImage } from "../battle-render/image.js";
import { drawArrows, drawMenu, drawWindow, emeraldKit, fitFont, hoennImage, ink, listTop, print, rightX, windowInk, type EmeraldKit, type TileWindow } from "./kit.js";

/** As janelas do menu DECORAÇÃO (sDecorationWindowTemplates de decoration.c). */
const MAIN: TileWindow = { left: 1, top: 1, width: 18, height: 8 };
const LIST: TileWindow = { left: 1, top: 1, width: 13, height: 18 };
const SUMMARY: TileWindow = { left: 17, top: 1, width: 12, height: 2 };
const DETAIL: TileWindow = { left: 16, top: 13, width: 13, height: 6 };
const SHOWN = 8;
/** sRegistryWindowTemplates de secret_base.c: a lista e "DEL REGIST." / "CANCEL". */
const REGISTRY: TileWindow = { left: 18, top: 1, width: 11, height: 18 };
const REGISTRY_ACTIONS = { left: 2, top: 1 };

export interface DecorCategoryRow {
  name: string;
  count: number;
  size: number;
  /** Apagada: no quarto só entram bonecos e almofadas. */
  off?: boolean;
}

export type DecorWindows =
  | { kind: "menu"; options: string[]; cursor: number }
  | { kind: "categories"; rows: DecorCategoryRow[]; cursor: number; cancel: string }
  | { kind: "items"; category: DecorCategoryRow; rows: { name: string; used?: "base" | "room" }[]; cursor: number; description: string; cancel: string };

const color = (off?: boolean) => ink(DECOR_MENU_COLORS, off ? 4 : 2, off ? 5 : 3);

/** PrintDecorationCategoryMenuItem: o nome e "quantas/quantas cabem" encostado na direita. */
function categoryRow(target: RgbaImage, kit: EmeraldKit, row: DecorCategoryRow, x: number, y: number, width: number): void {
  const count = String(row.count).padStart(2) + "/" + String(row.size).padStart(2);
  print(target, kit, "normal", row.name, x, y, color(row.off));
  print(target, kit, "normal", count, x + rightX(kit, "normal", count, width), y, color(row.off));
}

/** Task_ShowSecretBaseRegistryMenu: os nomes das bases registradas e, com uma escolhida, o que fazer com ela. */
export async function drawRegistryWindows(target: RgbaImage, view: { names: string[]; cursor: number; actions?: string[] }, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  await drawWindow(target, kit, REGISTRY, frame);
  const [left, top, width] = [REGISTRY.left * 8, REGISTRY.top * 8, REGISTRY.width * 8];
  const first = listTop(view.cursor, view.names.length, Math.min(SHOWN, view.names.length));
  for (const [line, name] of view.names.slice(first, first + SHOWN).entries()) {
    const y = top + 9 + line * 16;
    print(target, kit, fitFont(kit, name, width - 8, ["normal", "narrow"]), name, left + 8, y, windowInk(kit), { clip: { x: left, y: top, width, height: REGISTRY.height * 8 } });
    if (first + line === view.cursor) print(target, kit, "normal", "▶", left, y, windowInk(kit));
  }
  if (view.actions) await drawMenu(target, kit, { ...REGISTRY_ACTIONS, options: view.actions, cursor: 0 }, frame);
  else await drawArrows(target, first > 0, first + SHOWN < view.names.length, { x: 188, top: 12, bottom: 148 });
}

export async function drawDecorWindows(target: RgbaImage, view: DecorWindows, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  if (view.kind === "menu") {
    await drawMenu(target, kit, { ...MAIN, options: view.options, cursor: view.cursor }, frame);
    return;
  }
  const left = LIST.left * 8;
  const top = LIST.top * 8;
  await drawWindow(target, kit, LIST, frame);
  if (view.kind === "categories") {
    view.rows.forEach((row, index) => categoryRow(target, kit, row, left + 8, top + index * 16 + 1, 96));
    print(target, kit, "normal", view.cancel, left + 8, top + view.rows.length * 16 + 1, color());
    print(target, kit, "normal", "▶", left, top + view.cursor * 16 + 1, color());
    return;
  }
  const names = [...view.rows, { name: view.cancel, used: undefined }];
  const first = listTop(view.cursor, names.length, Math.min(SHOWN, names.length));
  for (const [line, row] of names.slice(first, first + SHOWN).entries()) {
    const y = top + 9 + line * 16;
    print(target, kit, "narrow", row.name, left + 8, y, color(view.category.off && first + line < view.rows.length));
    if (row.used) blit(target, await hoennImage("secret-base/in-" + row.used + ".png"), left + 92, y + 2);
    if (first + line === view.cursor) print(target, kit, "narrow", "▶", left, y, color());
  }
  await drawArrows(target, first > 0, first + SHOWN < names.length, { x: 60, top: 12, bottom: 148 });
  await drawWindow(target, kit, SUMMARY, frame);
  categoryRow(target, kit, { ...view.category, off: false }, SUMMARY.left * 8, SUMMARY.top * 8 + 1, 96);
  await drawWindow(target, kit, DETAIL, frame);
  const width = DETAIL.width * 8;
  view.description.split("\n").forEach((line, index) => print(target, kit, fitFont(kit, line, width), line, DETAIL.left * 8, DETAIL.top * 8 + 1 + index * 16, windowInk(kit)));
}
