import { behaviorName } from "../engine.js";
import { continueScript, formatText, sceneObjects, type MapEntry, type ScriptHost } from "../script.js";
import type { CampaignState, PlacedDecoration, ScriptPause } from "../state.js";
import { liveCell } from "../world.js";
import { DECOR_CATEGORIES, decorationsIn, decorationsInUse, removeDecoration } from "./decorations.js";
import { DECOR_MAX_SECRET_BASE, playerBase, refreshDecorations } from "./secretBase.js";
import { baseLayer, baseTile, baseTileId, decorationOf, type Decoration } from "./secretBaseData.js";
import { televiseBase } from "./tvEvents.js";

/** O menu DECORAÇÃO do PC (src/decoration.c): decorar, guardar e jogar fora, na Secret Base e no quarto do jogador. */

export type DecorPause = Extract<ScriptPause, { kind: "decor" }>;

const DECOR_MAX_PLAYERS_HOUSE = 12;
const MOVES: Record<string, readonly [dx: number, dy: number]> = { left: [-1, 0], up: [0, -1], down: [0, 1], right: [1, 0] };

/** sDecorationContext: as decorações postas no lugar que está sendo decorado, e quantas cabem. */
function contextOf(state: CampaignState, pause: DecorPause): { placed: (PlacedDecoration | null)[]; size: number } {
  return pause.room ? { placed: (state.roomDecorations ??= []), size: DECOR_MAX_PLAYERS_HOUSE } : { placed: playerBase(state).decorations, size: DECOR_MAX_SECRET_BASE };
}

export const categoryOf = (pause: DecorPause) => DECOR_CATEGORIES[pause.category ?? 0] ?? DECOR_CATEGORIES[0]!;

/** A decoração em que está o cursor da lista. */
export const chosenDecoration = (state: CampaignState, pause: DecorPause): Decoration | undefined => decorationOf(decorationsIn(state, categoryOf(pause).id)[pause.index ?? 0] ?? "");

/** No quarto só dá para pôr bonecos e almofadas: as outras categorias ficam apagadas. */
export const isCategoryOff = (pause: DecorPause, id: string): boolean => Boolean(pause.room && !pause.toss && id !== "DOLL" && id !== "CUSHION");

/** CanPlaceDecoration: x, y é o canto de baixo à esquerda. */
export function canPlaceDecoration({ state, world }: Pick<ScriptHost, "state" | "world">, decoration: Decoration, x: number, y: number): boolean {
  const map = world.maps[state.map]!;
  const objects = sceneObjects(world, state);
  const [width, height] = decoration.shape;
  const behavior = (at: { x: number; y: number }) => {
    const cell = liveCell(map, state.session.tiles, at.x, at.y);
    return cell === undefined ? undefined : behaviorName(world, cell);
  };
  const onPlayer = (at: { x: number; y: number }) => at.x === state.player.x && at.y === state.player.y;
  const occupied = (at: { x: number; y: number }) => objects.some((object) => object.x === at.x && object.y === at.y);
  const cells = Array.from({ length: width * height }, (_, index) => ({ x: x + (index % width), y: y - height + 1 + Math.floor(index / width), top: index < width, layer: decoration.tiles ? baseLayer(decoration.tiles[index]!) : 0 }));
  switch (decoration.permission) {
    case "SOLID_FLOOR":
    case "PASS_FLOOR":
      return cells.every((cell) => {
        const name = behavior(cell);
        return (name === "MB_NORMAL" || (decoration.id === "DECOR_SOLID_BOARD" && name === "MB_SECRET_BASE_HOLE")) && !(onPlayer(cell) && cell.layer) && !occupied(cell);
      });
    case "BEHIND_FLOOR":
      // a fileira de cima pode encostar na parede do fundo; as outras podem ficar no lugar do dono da base
      return cells.every((cell) => {
        const name = behavior(cell);
        const fits = name === "MB_NORMAL" || (cell.top ? name === "MB_SECRET_BASE_NORTH_WALL" : name === "MB_SECRET_BASE_TRAINER_SPOT" && !cell.layer);
        return fits && !(onPlayer(cell) && (cell.layer || !cell.top)) && !occupied(cell);
      });
    case "NA_WALL":
      return cells.every((cell) => behavior(cell) === "MB_SECRET_BASE_NORTH_WALL" && baseTileId(state.session.tiles?.[cell.x + "," + (cell.y + 1)]?.metatile) !== baseTile("SandOrnament_BrokenBase"));
    case "SPRITE":
      return cells
        .filter((cell) => cell.y === y)
        .every((cell) => {
          const name = behavior(cell);
          return (name === "MB_HOLDS_LARGE_DECORATION" || (height === 1 && name === "MB_HOLDS_SMALL_DECORATION")) && !onPlayer(cell) && !occupied(cell);
        });
  }
}

/** AttemptMarkDecorUnderCursorForRemoval: a decoração embaixo do cursor (primeiro os bonecos e almofadas) e, com ela, os que estão em cima. */
export function decorationsUnderCursor(state: CampaignState, pause: DecorPause): number[] {
  const { placed } = contextOf(state, pause);
  const spots = placed.flatMap((spot, index) => {
    const decoration = spot ? decorationOf(spot.id) : undefined;
    if (!spot || !decoration) return [];
    const broken = spot.id === "DECOR_SAND_ORNAMENT" && baseTileId(state.session.tiles?.[spot.x + "," + spot.y]?.metatile) === baseTile("SandOrnament_BrokenBase");
    return [{ index, spot, sprite: decoration.permission === "SPRITE", width: decoration.shape[0], full: decoration.shape[1], height: decoration.shape[1] - (broken ? 1 : 0) }];
  });
  const { x = 0, y = 0 } = pause;
  const under = (entry: (typeof spots)[number]) => x >= entry.spot.x && x < entry.spot.x + entry.width && y > entry.spot.y - entry.height && y <= entry.spot.y;
  const found = spots.find((entry) => entry.sprite && under(entry)) ?? spots.find((entry) => !entry.sprite && under(entry));
  if (!found) return [];
  if (found.sprite) return [found.index];
  const on = spots.filter(({ sprite, spot }) => sprite && spot.x >= found.spot.x && spot.x < found.spot.x + found.width && spot.y > found.spot.y - found.full && spot.y <= found.spot.y);
  return [found.index, ...on.map((entry) => entry.index)];
}

/** A decoração marcada para voltar ao PC (o boneco fica do lado dela). */
export const markedDecoration = (state: CampaignState, pause: DecorPause): PlacedDecoration | undefined => contextOf(state, pause).placed[decorationsUnderCursor(state, pause)[0] ?? -1] ?? undefined;

/** A fala do menu agora. */
export const decorText = (host: ScriptHost, pause: DecorPause): string | undefined => (pause.text ? formatText(host, host.world.texts[pause.text] ?? "") : undefined);

function say(pause: DecorPause, text: string, ask?: DecorPause["ask"]): void {
  pause.text = "gText_" + text;
  if (ask) pause.ask = ask;
}

/** ApplyCursorMovement_IsInvalid: a decoração inteira tem que ficar no mapa. */
function moveCursor(host: ScriptHost, pause: DecorPause, direction: string): void {
  const [dx, dy] = MOVES[direction] ?? [0, 0];
  const { width, height } = host.world.maps[host.state.map]!;
  const [w, h] = (pause.at === "place" && chosenDecoration(host.state, pause)?.shape) || [1, 1];
  const x = pause.x! + dx;
  const y = pause.y! + dy;
  if ((dx < 0 && x < 0) || (dx > 0 && x + w > width) || (dy < 0 && y - h + 1 < 0) || (dy > 0 && y >= height)) return;
  Object.assign(pause, { x, y });
}

async function answer(host: ScriptHost, pause: DecorPause, yes: boolean): Promise<void> {
  const { state } = host;
  const ask = pause.ask!;
  delete pause.ask;
  if (!yes) return;
  const { placed, size } = contextOf(state, pause);
  switch (ask) {
    case "place": {
      const decoration = chosenDecoration(state, pause);
      const free = Array.from({ length: size }, (_, index) => index).find((index) => !placed[index]);
      if (decoration && free !== undefined && canPlaceDecoration(host, decoration, pause.x!, pause.y!)) {
        placed[free] = { id: decoration.id, x: pause.x!, y: pause.y! };
        refreshDecorations(host);
        if (!pause.room) await televiseBase(host, placed.flatMap((entry) => (entry ? [entry.id] : [])));
      }
      pause.at = "items";
      return;
    }
    case "cancel":
      pause.at = "items";
      return;
    case "return":
      for (const index of decorationsUnderCursor(state, pause)) placed[index] = null;
      refreshDecorations(host);
      return say(pause, "DecorationReturnedToPC");
    case "stop":
      pause.at = "menu";
      return;
    case "toss": {
      const { id } = categoryOf(pause);
      removeDecoration(state, chosenDecoration(state, pause)?.id);
      pause.index = Math.max(0, Math.min(pause.index ?? 0, decorationsIn(state, id).length - 1));
      return say(pause, "DecorationThrownAway");
    }
  }
}

/** DecorationItemsMenuAction_AttemptPlace e _AttemptToss */
function chooseItem(state: CampaignState, pause: DecorPause): void {
  const category = categoryOf(pause);
  const decoration = chosenDecoration(state, pause);
  if (!decoration) return;
  const inUse = decorationsInUse(state, category.id)[pause.index ?? 0];
  if (pause.toss) {
    state.strVars.STR_VAR_1 = decoration.name;
    return inUse ? say(pause, "CantThrowAwayInUse") : say(pause, "DecorationWillBeDiscarded", "toss");
  }
  if (isCategoryOff(pause, category.id)) return say(pause, "CantPlaceInRoom");
  if (inUse) return say(pause, "InUseAlready");
  const { placed, size } = contextOf(state, pause);
  if (placed.filter(Boolean).length >= size) {
    state.strVars.STR_VAR_1 = String(size);
    return say(pause, "NoMoreDecorations");
  }
  Object.assign(pause, { at: "place", x: state.player.x, y: state.player.y });
}

/** Um botão do menu. */
export async function decorInput(host: ScriptHost, pause: DecorPause, op: string, arg: string | undefined, entry: MapEntry): Promise<void> {
  const { state, world } = host;
  if (pause.ask) {
    if (op !== "yes" && op !== "no") return;
    delete pause.text;
    return answer(host, pause, op === "yes");
  }
  delete pause.text;
  switch (pause.at) {
    case "menu":
      if (op === "decorate" || op === "toss") {
        if (!state.decorations?.length) return say(pause, "NoDecorations");
        Object.assign(pause, { at: "categories", category: 0 });
        if (op === "toss") pause.toss = true;
        else delete pause.toss;
      } else if (op === "putaway") {
        if (!contextOf(state, pause).placed.some(Boolean)) return say(pause, "NoDecorationsInUse");
        Object.assign(pause, { at: "putaway", x: state.player.x, y: state.player.y });
      } else if (op === "back") {
        // DecorationMenuAction_Cancel: volta ao menu do PC da base ou do quarto
        if (pause.room) state.script!.pause = { kind: "pc", where: "bedroom" };
        else {
          state.script!.stack = [{ label: "SecretBase_EventScript_PCCancel", pc: 0 }];
          await continueScript(host, entry);
        }
      }
      return;
    case "categories": {
      if (op === "back") pause.at = "menu";
      const category = op === "category" ? DECOR_CATEGORIES[Number(arg)] : undefined;
      if (!category) return;
      pause.category = DECOR_CATEGORIES.indexOf(category);
      if (!decorationsIn(state, category.id).length) return say(pause, "NoDecorations");
      Object.assign(pause, { at: "items", index: 0 });
      return;
    }
    case "items":
      if (op === "back") pause.at = "categories";
      else if (op === "ok") chooseItem(state, pause);
      else if (op === "item" && decorationsIn(state, categoryOf(pause).id)[Number(arg)]) pause.index = Number(arg);
      return;
    case "place": {
      const decoration = chosenDecoration(state, pause);
      if (op === "move") moveCursor(host, pause, arg ?? "");
      else if (op === "back") say(pause, "CancelDecorating", "cancel");
      else if (op === "ok" && decoration) canPlaceDecoration(host, decoration, pause.x!, pause.y!) ? say(pause, "PlaceItHere", "place") : say(pause, "CantBePlacedHere");
      return;
    }
    case "putaway": {
      if (op === "move") return moveCursor(host, pause, arg ?? "");
      if (op === "back") return say(pause, "StopPuttingAwayDecorations", "stop");
      if (op !== "ok") return;
      if (decorationsUnderCursor(state, pause).length) return say(pause, "ReturnDecorationToPC", "return");
      const cell = liveCell(world.maps[state.map]!, state.session.tiles, pause.x!, pause.y!);
      const name = cell === undefined ? undefined : behaviorName(world, cell);
      return name === "MB_SECRET_BASE_PC" || name === "MB_PLAYER_ROOM_PC_ON" ? say(pause, "StopPuttingAwayDecorations", "stop") : say(pause, "NoDecorationHere");
    }
  }
}
