import { blit, encodePng } from "../../battle-render/image.js";
import { drawDecorWindows, drawRegistryWindows, type DecorWindows } from "../../hoenn-render/decorating.js";
import { composeEmeraldShopScreen } from "../../hoenn-render/shop.js";
import type { World } from "../world.js";
import { lookSuffix, playerArt } from "../../look/catalog.js";
import { composeOverworld, image, playerGraphics, sprite } from "../render.js";
import { formatText, snapshot, type ScriptHost } from "../script.js";
import { baseName, registeredBases, type RegistryPause } from "./baseRegistry.js";
import { categoryOf, chosenDecoration, isCategoryOff, markedDecoration, type DecorPause } from "./decorating.js";
import { DECOR_CATEGORIES, decorationsIn, decorationsInUse } from "./decorations.js";
import { decorationOf, type Decoration } from "./secretBaseData.js";

export const DECOR_ACTIONS = [
  { op: "decorate", label: "Decorar", text: "gText_PutOutSelectedDecorItem" },
  { op: "putaway", label: "Guardar", text: "gText_StoreChosenDecorInPC" },
  { op: "toss", label: "Jogar fora", text: "gText_ThrowAwayUnwantedDecors" },
  { op: "back", label: "Cancelar", text: "gText_GoBackPrevMenu" },
] as const;

const ART = "assets/hoenn/secret-base/";

const categoryRow = (host: ScriptHost, pause: DecorPause, { id, name, size }: (typeof DECOR_CATEGORIES)[number]) => ({ name, size, count: decorationsIn(host.state, id).length, off: isCategoryOff(pause, id) });

export const decorCategories = (host: ScriptHost, pause: DecorPause) => DECOR_CATEGORIES.map((category) => categoryRow(host, pause, category));

export function decorItems({ state }: Pick<ScriptHost, "state">, pause: DecorPause): { name: string; used?: "base" | "room" }[] {
  const { id } = categoryOf(pause);
  const used = decorationsInUse(state, id);
  return decorationsIn(state, id).map((item, index) => ({ name: decorationOf(item)!.name, ...(used[index] ? { used: used[index] } : {}) }));
}

function windowsOf(host: ScriptHost, pause: DecorPause): DecorWindows | undefined {
  if (pause.at === "menu") return { kind: "menu", options: DECOR_ACTIONS.map((action) => action.label), cursor: 0 };
  if (pause.at === "categories") return { kind: "categories", rows: decorCategories(host, pause), cursor: pause.category ?? 0, cancel: "Cancelar" };
  if (pause.at !== "items") return undefined;
  const chosen = chosenDecoration(host.state, pause);
  const text = host.world.texts[chosen?.description ?? "gText_GoBackPrevMenu"] ?? "";
  return { kind: "items", category: categoryRow(host, pause, categoryOf(pause)), rows: decorItems(host, pause), cursor: pause.index ?? 0, cancel: "Cancelar", description: text.split("\\n").map((line) => formatText(host, line)).join("\n") };
}

const heldArt = (decoration: Decoration) => ART + "held/" + decoration.id.replace("DECOR_", "").toLowerCase() + ".png";

/** O texto da decoração (DecorDesc_*) numa linha só. */
export const decorDescription = (host: ScriptHost, decoration: Decoration): string => formatText(host, host.world.texts[decoration.description] ?? "");

/** AddDecorationIconObject(decor, 20, 84): o ícone próprio (24x24) ou a decoração inteira, no meio de um sprite do tamanho dela. */
function shopIcon(world: World, decoration: Decoration) {
  if (decoration.icon) return { file: decoration.icon, x: 8, y: 72 };
  const [width, height] = decoration.shape;
  const info = decoration.gfx ? world.graphics[decoration.gfx] : undefined;
  const size = info ?? { width: width > 2 ? 64 : width * 16, height: height > 2 ? 64 : width > 2 ? 32 : height * 16 };
  const lift = /_SHIELD$/.test(decoration.id) ? 4 : 0;
  return { file: info?.file ?? heldArt(decoration), x: 20 - size.width / 2, y: 84 - size.height / 2 - lift, ...(info ? { frame: { width: info.width, height: info.height } } : {}) };
}

/** CB2_InitBuyMenu com MART_TYPE_DECOR: a loja de decorações. */
export async function renderDecorShop(host: ScriptHost, items: readonly Decoration[], cursor: number, money: number, scale = 3): Promise<Buffer> {
  const chosen = items[cursor];
  return encodePng(
    await composeEmeraldShopScreen({
      world: host.world, scene: snapshot(host, ""), ...playerArt(host), money, cursor,
      items: items.map((item) => ({ name: item.id, displayName: item.name, price: item.price, description: decorDescription(host, item) })),
      ...(chosen ? { icon: shopIcon(host.world, chosen) } : {}),
    }),
    scale,
  );
}

/** A tela do menu: as janelas por cima do lugar ou, colocando e guardando, a câmera no cursor (ConfigureCameraObjectForPlacingDecoration). */
export async function renderDecorating(host: ScriptHost, pause: DecorPause, options: { frame?: number; scale?: number } = {}): Promise<Buffer> {
  const { state, world } = host;
  const scene = snapshot(host, "");
  const cursor = pause.at === "place" || pause.at === "putaway" ? { x: pause.x!, y: pause.y! } : undefined;
  const at = cursor ?? state.player;
  const camera = { originX: at.x * 16 + 8 - 120, originY: at.y * 16 + 16 - 80, viewW: 240, viewH: 160 };
  const canvas = await composeOverworld(world, cursor ? { ...scene, player: { ...scene.player, ...cursor } } : scene, camera, { ...playerArt(host), hidePlayer: Boolean(cursor) });
  if (cursor) {
    const place = async (tile: { x: number; y: number }) => {
      const me = await sprite(world, playerGraphics(host.female) + lookSuffix(host.female, state.look), "down");
      if (me) blit(canvas, me, tile.x * 16 - camera.originX, (tile.y + 1) * 16 - me.height - camera.originY);
    };
    const held = pause.at === "place" ? chosenDecoration(state, pause) : undefined;
    const marked = pause.ask === "return" ? markedDecoration(state, pause) : undefined;
    if (held) {
      // a decoração na mão fica 2 pixels acima do chão (cameraY de sDecorationMovementInfo)
      const picture = held.gfx ? await sprite(world, held.gfx, "down") : await image(heldArt(held));
      if (picture) blit(canvas, picture, cursor.x * 16 + (held.gfx ? 8 - picture.width / 2 : 0) - camera.originX, (cursor.y + 1) * 16 - 2 - picture.height - camera.originY);
      await place({ x: cursor.x + held.shape[0], y: cursor.y });
    } else if (marked) await place({ x: marked.x + decorationOf(marked.id)!.shape[0], y: marked.y });
    else {
      blit(canvas, await image(ART + "cursor-" + (host.female ? "may" : "brendan") + ".png"), cursor.x * 16 - camera.originX, cursor.y * 16 - camera.originY);
      await place({ x: cursor.x + 1, y: cursor.y });
    }
  }
  const windows = windowsOf(host, pause);
  if (windows) await drawDecorWindows(canvas, windows, options.frame);
  return encodePng(canvas, options.scale ?? 3);
}

/** O registro das Secret Bases por cima da base; a pergunta e o aviso ficam sem as janelas (ShowRegistryMenuDeleteConfirmation). */
export async function renderRegistry(host: ScriptHost, pause: RegistryPause, options: { frame?: number; scale?: number } = {}): Promise<Buffer> {
  const { state, world } = host;
  const camera = { originX: state.player.x * 16 + 8 - 120, originY: state.player.y * 16 + 16 - 80, viewW: 240, viewH: 160 };
  const canvas = await composeOverworld(world, snapshot(host, ""), camera, playerArt(host));
  const rows = registeredBases(state);
  if (!pause.ask) await drawRegistryWindows(canvas, { names: [...rows.map((row) => baseName(row.base)), "Cancelar"], cursor: Math.max(0, rows.findIndex((row) => row.index === pause.base)), ...(pause.base === undefined ? {} : { actions: ["Apagar", "Cancelar"] }) }, options.frame);
  return encodePng(canvas, options.scale ?? 3);
}
