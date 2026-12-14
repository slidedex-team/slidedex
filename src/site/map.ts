import { blit, createImage, encodePng, type RgbaImage } from "../modules/battle-render/image.js";
import { signOf, speakerOf } from "../modules/campaign/engine.js";
import { image, roomBox, sprite } from "../modules/campaign/render.js";
import { formatText, sceneObjects } from "../modules/campaign/script.js";
import { newGame } from "../modules/campaign/state.js";
import { mapLabel, type World, type WorldMap } from "../modules/campaign/world.js";
import type { Catalog } from "./catalog.js";
import type { IconName } from "./icons.js";

/** Coisas clicáveis no mapa do site, em pixels da imagem (1 bloco = 16 px). */
export interface Marker {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "person" | "sign" | "door" | "item" | "pc";
  title: string;
  icon: IconName;
  lines: string[];
  go?: { view: string; x: number; y: number };
  soon?: boolean;
  shop?: { name: string; label: string; price: number }[];
  item?: { name: string; label: string };
}

export interface Area {
  map: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  soon?: boolean;
  indoor?: boolean;
  encounters: { method: string; rows: { dex: number; name: string; label: string; min: number; max: number; chance: number }[] }[];
  places: { view: string; label: string }[];
}

export interface MapView {
  id: string;
  label: string;
  width: number;
  height: number;
  png: Buffer;
  markers: Marker[];
  areas: Area[];
}

export const REGION = "kanto";
const STRIP = 8;
const PAD = 3;

interface Layer {
  id: string;
  map: { width: number; height: number; below: string; above: string };
  dx: number;
  dy: number;
  clip: { x: number; y: number; w: number; h: number };
  playable?: WorldMap;
}

function inside(layer: Layer, x: number, y: number): boolean {
  return x >= layer.dx + layer.clip.x && x < layer.dx + layer.clip.x + layer.clip.w && y >= layer.dy + layer.clip.y && y < layer.dy + layer.clip.y + layer.clip.h;
}

/** Pallet Town e tudo ligado a ela por conexões; os vizinhos ainda não jogáveis entram só como uma faixa. */
function regionLayers(world: World): Layer[] {
  const start = world.maps.MAP_PALLET_TOWN!;
  const layers: Layer[] = [{ id: start.id, map: start, dx: 0, dy: 0, clip: { x: 0, y: 0, w: start.width, h: start.height }, playable: start }];
  for (let index = 0; index < layers.length; index++) {
    const from = layers[index]!;
    if (!from.playable) continue;
    for (const connection of from.playable.connections) {
      if (layers.some((layer) => layer.id === connection.map)) continue;
      const playable = world.maps[connection.map];
      const other = playable ?? world.scenery[connection.map];
      if (!other) continue;
      const a = from.playable;
      const dx = connection.direction === "left" ? from.dx - other.width : connection.direction === "right" ? from.dx + a.width : from.dx + connection.offset;
      const dy = connection.direction === "up" ? from.dy - other.height : connection.direction === "down" ? from.dy + a.height : from.dy + connection.offset;
      let clip = { x: 0, y: 0, w: other.width, h: other.height };
      if (!playable) {
        if (connection.direction === "up") clip = { x: 0, y: other.height - STRIP, w: other.width, h: STRIP };
        if (connection.direction === "down") clip = { x: 0, y: 0, w: other.width, h: STRIP };
        if (connection.direction === "left") clip = { x: other.width - STRIP, y: 0, w: STRIP, h: other.height };
        if (connection.direction === "right") clip = { x: 0, y: 0, w: STRIP, h: other.height };
      }
      layers.push({ id: connection.map, map: other, dx, dy, clip, ...(playable ? { playable } : {}) });
    }
  }
  return layers;
}

const SHORT_LABELS: Record<string, [string, IconName]> = {
  OBJ_EVENT_GFX_ITEM_BALL: ["Item no chão", "circle-dot"],
  OBJ_EVENT_GFX_POKEDEX: ["Pokédex", "book"],
  OBJ_EVENT_GFX_TOWN_MAP: ["Town Map", "map"],
  OBJ_EVENT_GFX_CUT_TREE: ["Arvorezinha", "tree-pine"],
};

const PERSON_ICONS: Record<string, IconName> = {
  OBJ_EVENT_GFX_NURSE: "heart-pulse",
  OBJ_EVENT_GFX_PROF_OAK: "book-open",
};

/** Ícone de cada placa ou objeto (pelo emoji que o bot usa no Discord). */
const SIGN_ICONS: Record<string, IconName> = {
  "💻": "monitor",
  "📺": "tv",
  "🎮": "gamepad-2",
  "📚": "library",
  "🖼️": "presentation",
  "🗺️": "map",
  "📓": "notebook",
  "📝": "presentation",
  "📰": "newspaper",
  "🚪": "door-open",
  "🔍": "search",
};

/** Textos que o script mostra, seguindo goto e call (no máximo alguns níveis). */
export function scriptTexts(world: World, label: string, only?: string, sign = false): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  const visit = (name: string, depth: number) => {
    if (seen.has(name) || depth > 4) return;
    seen.add(name);
    for (const [, ...args] of world.scripts.scripts[name] ?? []) {
      for (const arg of args) {
        if (world.texts[arg] !== undefined && !found.includes(arg)) found.push(arg);
        else if (world.scripts.scripts[arg] && !/Movement|_Items$/.test(arg)) visit(arg, depth + 1);
      }
    }
  };
  visit(label, 0);
  const host = { playerName: "Treinador", rivalName: "Blue", state: { ...newGame(), strVars: { STR_VAR_1: only ?? "Pokémon", STR_VAR_2: "Pokémon", STR_VAR_3: "Pokémon" } } };
  const others = only ? ["Bulbasaur", "Charmander", "Squirtle"].filter((name) => name !== only) : [];
  const lines = found
    .flatMap((name) => formatText(host, sign ? world.texts[name]!.replace(/\\n/g, "\\p") : world.texts[name]!).split("\n"))
    .filter((line) => line.length > 1 && !others.some((name) => line.includes(name)));
  return lines.filter((line, index) => lines.indexOf(line) === index).slice(0, 10);
}

function scriptCommands(world: World, label: string, wanted: string): string[][] {
  const seen = new Set<string>();
  const result: string[][] = [];
  const visit = (name: string, depth: number) => {
    if (seen.has(name) || depth > 4) return;
    seen.add(name);
    for (const command of world.scripts.scripts[name] ?? []) {
      if (command[0] === wanted) result.push(command);
      for (const arg of command.slice(1)) if (world.scripts.scripts[arg] && !/Movement|_Items$/.test(arg)) visit(arg, depth + 1);
    }
  };
  visit(label, 0);
  return result;
}

function warpTitle(world: World, from: WorldMap, dest: string): string {
  const target = world.maps[dest];
  const indoor = from.type === "MAP_TYPE_INDOOR";
  if (/_1F$|_2F$/.test(dest) && indoor && (target?.type ?? "MAP_TYPE_INDOOR") === "MAP_TYPE_INDOOR") return /_2F$/.test(dest) ? "Escada para cima" : "Escada para baixo";
  return (indoor ? "Saída para " : "Entrada: ") + mapLabel(dest);
}

interface Placed {
  map: WorldMap;
  view: string;
  ox: number;
  oy: number;
}

function markersFor(catalog: Catalog, placed: Placed, locate: (map: string) => Placed | undefined): Marker[] {
  const { world } = catalog;
  const { map, ox, oy } = placed;
  const markers: Marker[] = [];
  const state = { ...newGame(), map: map.id };
  for (const object of sceneObjects(world, state)) {
    const template = map.objects.find((entry) => entry.id === object.id);
    if (!template || template.script === "0x0") continue;
    const speaker = speakerOf(object.gfx, "Blue");
    const [title, icon]: [string, IconName] = speaker ? [speaker.name, PERSON_ICONS[object.gfx] ?? "user-round"] : (SHORT_LABELS[object.gfx] ?? ["Pessoa", "user-round"]);
    const marker: Marker = { x: ox + object.x * 16, y: oy + object.y * 16, w: 16, h: 16, kind: speaker ? "person" : "item", title, icon, lines: scriptTexts(world, template.script) };
    const found = scriptCommands(world, template.script, "finditem")[0]?.[1];
    const item = found ? catalog.itemByConstant.get(found) : undefined;
    if (item) {
      marker.title = "Item: " + item.displayName;
      marker.item = { name: item.name, label: item.displayName };
      marker.lines = [];
    }
    if (/_BALL$/.test(object.id) && map.id === "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB") {
      const starter = object.id.replace(/^LOCALID_|_BALL$/g, "").toLowerCase();
      const entry = catalog.data.species(starter);
      marker.title = "Poké Ball com " + (entry?.displayName ?? "um Pokémon");
      if (entry) marker.lines = scriptTexts(world, template.script, entry.displayName);
      marker.icon = "circle-dot";
      marker.kind = "item";
    }
    const mart = scriptCommands(world, template.script, "pokemart")[0]?.[1];
    const shop = mart ? catalog.martItems.get(map.id) : undefined;
    if (shop) marker.icon = "store";
    if (shop) marker.shop = shop.map((entry) => ({ name: entry.name, label: entry.displayName, price: entry.price }));
    markers.push(marker);
  }
  for (const bg of map.bgs) {
    if (bg.type !== "sign" || !bg.script) continue;
    const sign = signOf(bg.script);
    markers.push({ x: ox + bg.x * 16, y: oy + bg.y * 16, w: 16, h: 16, kind: "sign", title: sign.name, icon: SIGN_ICONS[sign.emoji] ?? "signpost", lines: scriptTexts(world, bg.script, undefined, /^Placa/.test(sign.name)) });
  }
  map.cells.forEach((cell, index) => {
    if ((cell & 0x1ff) !== world.behaviors.MB_PC) return;
    const x = index % map.width;
    const y = Math.floor(index / map.width);
    if (map.bgs.some((bg) => bg.x === x && bg.y === y)) return;
    markers.push({ x: ox + x * 16, y: oy + y * 16, w: 16, h: 16, kind: "pc", title: "PC", icon: "monitor", lines: ["Guarde e retire Pokémon da sua caixa. Com a equipe cheia, os Pokémon capturados vão direto para o PC."] });
  });
  const groups = new Map<string, { x: number; y: number }[]>();
  for (const warp of map.warps) {
    const key = warp.dest + "#" + warp.destWarp;
    groups.set(key, [...(groups.get(key) ?? []), { x: warp.x, y: warp.y }]);
  }
  for (const [key, tiles] of groups) {
    const [dest, warpIndex] = key.split("#") as [string, string];
    const xs = tiles.map((tile) => tile.x);
    const ys = tiles.map((tile) => tile.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const marker: Marker = { x: ox + x * 16, y: oy + y * 16, w: (Math.max(...xs) - x + 1) * 16, h: (Math.max(...ys) - y + 1) * 16, kind: "door", title: warpTitle(world, map, dest), icon: /Escada/.test(warpTitle(world, map, dest)) ? "chevrons-up-down" : "door-open", lines: [] };
    const target = world.maps[dest];
    const there = locate(dest);
    if (target && there) {
      const arrive = target.warps[Number(warpIndex)] ?? target.warps[0];
      if (arrive) marker.go = { view: there.view, x: there.ox + arrive.x * 16 + 8, y: there.oy + arrive.y * 16 + 8 };
    } else {
      marker.soon = true;
      marker.lines = ["Esse lugar ainda não está no jogo. Por enquanto a aventura vai de Pallet Town até Viridian City."];
    }
    markers.push(marker);
  }
  return markers;
}

function areaFor(catalog: Catalog, map: WorldMap, box: { x: number; y: number; w: number; h: number }, views: Map<string, Placed>): Area {
  return {
    map: map.id,
    label: mapLabel(map.id),
    ...box,
    ...(map.type === "MAP_TYPE_INDOOR" ? { indoor: true } : {}),
    encounters: catalog.encounters(map.id).map((table) => ({
      method: table.method,
      rows: table.rows.map((row) => ({ dex: row.species.dex, name: row.species.name, label: row.species.displayName, min: row.min, max: row.max, chance: row.chance })),
    })),
    places: map.warps
      .map((warp) => warp.dest)
      .filter((dest, index, list) => list.indexOf(dest) === index && views.get(dest)?.view === dest)
      .map((dest) => ({ view: dest, label: mapLabel(dest) })),
  };
}

async function drawActors(world: World, canvas: RgbaImage, actors: { gfx: string; x: number; y: number; facing: "up" | "down" | "left" | "right" }[], ox: number, oy: number): Promise<void> {
  for (const actor of [...actors].sort((a, b) => a.y - b.y)) {
    const picture = await sprite(world, actor.gfx, actor.facing);
    if (!picture) continue;
    blit(canvas, picture, ox + actor.x * 16 + (picture.width > 16 ? 0 : 8 - picture.width / 2), oy + actor.y * 16 + 16 - picture.height);
  }
}

/** O mapa de Kanto (de Pallet Town até Viridian City) e cada lugar por dentro, prontos para o site. */
export async function buildMapViews(catalog: Catalog): Promise<MapView[]> {
  const { world } = catalog;
  const layers = regionLayers(world);
  const minX = Math.min(...layers.map((layer) => layer.dx + layer.clip.x)) - PAD;
  const minY = Math.min(...layers.map((layer) => layer.dy + layer.clip.y)) - PAD;
  const maxX = Math.max(...layers.map((layer) => layer.dx + layer.clip.x + layer.clip.w)) + PAD;
  const maxY = Math.max(...layers.map((layer) => layer.dy + layer.clip.y + layer.clip.h)) + PAD;
  const placed = new Map<string, Placed>();
  for (const layer of layers) if (layer.playable) placed.set(layer.id, { map: layer.playable, view: REGION, ox: (layer.dx - minX) * 16, oy: (layer.dy - minY) * 16 });

  const interiors: { map: WorldMap; box: { x: number; y: number; width: number; height: number } }[] = [];
  for (const map of Object.values(world.maps)) {
    if (map.type !== "MAP_TYPE_INDOOR") continue;
    const box = roomBox(await image(map.below));
    interiors.push({ map, box });
    placed.set(map.id, { map, view: map.id, ox: -box.x, oy: -box.y });
  }
  const locate = (id: string) => placed.get(id);

  const width = (maxX - minX) * 16;
  const height = (maxY - minY) * 16;
  const canvas = createImage(width, height);
  for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
  const playable = layers.filter((layer) => layer.playable);
  for (let ty = minY; ty < maxY; ty++) {
    for (let tx = minX; tx < maxX; tx++) {
      if (layers.some((layer) => inside(layer, tx, ty))) continue;
      // perto de um mapa, a borda dele (pedra na Route 22); longe de tudo, as árvores de Pallet
      const closest = playable.reduce((best, layer) => {
        const cx = Math.max(layer.dx, Math.min(tx, layer.dx + layer.clip.w - 1));
        const cy = Math.max(layer.dy, Math.min(ty, layer.dy + layer.clip.h - 1));
        const distance = Math.abs(cx - tx) + Math.abs(cy - ty);
        return distance < best.distance ? { layer, distance } : best;
      }, { layer: playable[0]!, distance: Infinity });
      const near = (closest.distance <= 4 ? closest.layer : playable[0]!).playable!;
      const border = await image(near.border.below);
      const borderAbove = await image(near.border.above);
      const sx = (((tx % near.border.width) + near.border.width) % near.border.width) * 16;
      const sy = (((ty % near.border.height) + near.border.height) % near.border.height) * 16;
      blit(canvas, border, (tx - minX) * 16, (ty - minY) * 16, { sx, sy, width: 16, height: 16 });
      blit(canvas, borderAbove, (tx - minX) * 16, (ty - minY) * 16, { sx, sy, width: 16, height: 16 });
    }
  }
  const draw = async (layer: Layer, file: string) =>
    blit(canvas, await image(file), (layer.dx + layer.clip.x - minX) * 16, (layer.dy + layer.clip.y - minY) * 16, { sx: layer.clip.x * 16, sy: layer.clip.y * 16, width: layer.clip.w * 16, height: layer.clip.h * 16 });
  for (const layer of layers) await draw(layer, layer.map.below);
  const actors = playable.flatMap((layer) => sceneObjects(world, { ...newGame(), map: layer.id }).map((object) => ({ ...object, x: object.x + layer.dx - minX, y: object.y + layer.dy - minY })));
  await drawActors(world, canvas, actors, 0, 0);
  for (const layer of layers) await draw(layer, layer.map.above);

  const regionMarkers = playable.flatMap((layer) => markersFor(catalog, placed.get(layer.id)!, locate));
  const regionAreas = layers.map((layer) => {
    const box = { x: (layer.dx + layer.clip.x - minX) * 16, y: (layer.dy + layer.clip.y - minY) * 16, w: layer.clip.w * 16, h: layer.clip.h * 16 };
    return layer.playable ? areaFor(catalog, layer.playable, box, placed) : { map: layer.id, label: mapLabel(layer.id), ...box, soon: true, encounters: [], places: [] };
  });
  const views: MapView[] = [{ id: REGION, label: "Kanto: de Pallet Town a Viridian City", width, height, png: await encodePng(canvas), markers: regionMarkers, areas: regionAreas }];

  for (const { map, box } of interiors) {
    const room = createImage(box.width, box.height);
    for (let i = 3; i < room.data.length; i += 4) room.data[i] = 255;
    blit(room, await image(map.below), 0, 0, { sx: box.x, sy: box.y, width: box.width, height: box.height });
    await drawActors(world, room, sceneObjects(world, { ...newGame(), map: map.id }), -box.x, -box.y);
    blit(room, await image(map.above), 0, 0, { sx: box.x, sy: box.y, width: box.width, height: box.height });
    views.push({
      id: map.id,
      label: mapLabel(map.id),
      width: box.width,
      height: box.height,
      png: await encodePng(room),
      markers: markersFor(catalog, placed.get(map.id)!, locate),
      areas: [areaFor(catalog, map, { x: 0, y: 0, w: box.width, h: box.height }, placed)],
    });
  }
  return views;
}
