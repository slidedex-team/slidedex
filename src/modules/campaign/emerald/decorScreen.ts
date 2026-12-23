import { blit, encodePng } from "../../battle-render/image.js";
import { drawDecorWindows, type DecorWindows } from "../../hoenn-render/decorating.js";
import { composeOverworld, image, sprite } from "../render.js";
import { formatText, snapshot, type ScriptHost } from "../script.js";
import { categoryOf, chosenDecoration, isCategoryOff, markedDecoration, type DecorPause } from "./decorating.js";
import { DECOR_CATEGORIES, decorationsIn, decorationsInUse } from "./decorations.js";
import { decorationOf } from "./secretBaseData.js";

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

/** A tela do menu: as janelas por cima do lugar ou, colocando e guardando, a câmera no cursor (ConfigureCameraObjectForPlacingDecoration). */
export async function renderDecorating(host: ScriptHost, pause: DecorPause, options: { frame?: number; scale?: number } = {}): Promise<Buffer> {
  const { state, world } = host;
  const scene = snapshot(host, "");
  const cursor = pause.at === "place" || pause.at === "putaway" ? { x: pause.x!, y: pause.y! } : undefined;
  const at = cursor ?? state.player;
  const camera = { originX: at.x * 16 + 8 - 120, originY: at.y * 16 + 16 - 80, viewW: 240, viewH: 160 };
  const canvas = await composeOverworld(world, cursor ? { ...scene, player: { ...scene.player, ...cursor } } : scene, camera, { female: host.female, hidePlayer: Boolean(cursor) });
  if (cursor) {
    const who = host.female ? "may" : "brendan";
    const place = async (tile: { x: number; y: number }) => {
      const me = await sprite(world, "OBJ_EVENT_GFX_" + who.toUpperCase() + "_DECORATING", "down");
      if (me) blit(canvas, me, tile.x * 16 - camera.originX, (tile.y + 1) * 16 - me.height - camera.originY);
    };
    const held = pause.at === "place" ? chosenDecoration(state, pause) : undefined;
    const marked = pause.ask === "return" ? markedDecoration(state, pause) : undefined;
    if (held) {
      // a decoração na mão fica 2 pixels acima do chão (cameraY de sDecorationMovementInfo)
      const picture = held.gfx ? await sprite(world, held.gfx, "down") : await image(ART + "held/" + held.id.replace("DECOR_", "").toLowerCase() + ".png");
      if (picture) blit(canvas, picture, cursor.x * 16 + (held.gfx ? 8 - picture.width / 2 : 0) - camera.originX, (cursor.y + 1) * 16 - 2 - picture.height - camera.originY);
      await place({ x: cursor.x + held.shape[0], y: cursor.y });
    } else if (marked) await place({ x: marked.x + decorationOf(marked.id)!.shape[0], y: marked.y });
    else {
      blit(canvas, await image(ART + "cursor-" + who + ".png"), cursor.x * 16 - camera.originX, cursor.y * 16 - camera.originY);
      await place({ x: cursor.x + 1, y: cursor.y });
    }
  }
  const windows = windowsOf(host, pause);
  if (windows) await drawDecorWindows(canvas, windows, options.frame);
  return encodePng(canvas, options.scale ?? 3);
}
