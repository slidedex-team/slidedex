import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { blit, createImage, encodePng, type RgbaImage } from "../modules/battle-render/image.js";
import { BERRY_TREE_GFX } from "../modules/campaign/emerald/berryTrees.js";
import { signOf, speakerOf } from "../modules/campaign/engine.js";
import { image, patchedLayers, roomBox, shortLabel, sprite } from "../modules/campaign/render.js";
import { DARK_RADIUS } from "../modules/campaign/render.js";
import { formatText, isDark, objectGfx, objectPosition, objectVisible, sceneObjects } from "../modules/campaign/script.js";
import type { CampaignState, Facing } from "../modules/campaign/state.js";
import { caveLadder, mapLabel, type World, type WorldMap } from "../modules/campaign/world.js";
import type { Catalog, MapScriptMon } from "./catalog.js";
import { lazyTiles, TILE_LEVELS, type TileSet } from "./tiles.js";
import type { IconName } from "./icons.js";
import { interaction, type Interaction } from "./interact.js";
import { storyState } from "./story.js";
import { litPixels } from "./client/map/dark.js";
import { editionsOf, REGIONS, type EditionId } from "../domain/games.js";
import { paths } from "../shared/paths.js";

/** Coisas clicáveis no mapa do site, em pixels da imagem (1 bloco = 16 px). */
export interface Marker {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: "person" | "sign" | "door" | "item" | "pc";
  title: string;
  /** etiqueta curta no mapa, igual à do bot ("Entrada: Centro Pokémon de Viridian" vira "Centro Pokémon") */
  tag?: string;
  icon: IconName;
  /** texto simples (placas, PC, portas) */
  lines?: string[];
  /** o que acontece ao interagir, por situação */
  info?: Interaction;
  script?: string;
  /** "MAPA:objeto", para mostrar a posição e se aparece no momento da história de quem entrou */
  oid?: string;
  /** não aparece no começo do jogo */
  hidden?: boolean;
  go?: { view: string; x: number; y: number };
  soon?: boolean;
  shop?: { name: string; label: string; price: number }[];
  item?: { name: string; label: string };
}

type AreaEncounters = { method: string; rows: { dex: number; name: string; label: string; min: number; max: number; chance: number }[] }[];

type AreaScripted = { dex: number; name: string; label: string; detail: string }[];

export interface Area {
  map: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Onde fica o bloco 0,0 do mapa do jogo, quando não é no canto do lugar (a borda cortada). */
  ox?: number;
  oy?: number;
  soon?: boolean;
  indoor?: boolean;
  encounters: AreaEncounters;
  /** as versões da região em que os selvagens daqui são outros (fora a de base, que é a de encounters) */
  versions?: Partial<Record<EditionId, AreaEncounters>>;
  /** Presentes, compras, prêmios, ovos, encontros únicos, trocas e o cão que vaga (catalog.mapScriptMons). */
  scripted: AreaScripted;
  /** o mesmo nas versões da região em que é diferente */
  scriptedVersions?: Partial<Record<EditionId, AreaScripted>>;
  places: { view: string; label: string }[];
}

export interface MapView {
  id: string;
  label: string;
  width: number;
  height: number;
  /** Cômodos: a imagem inteira. A região só vai em blocos. */
  png?: Buffer;
  /** Versão da imagem na URL (a região não tem png: vem do conteúdo dos blocos). */
  version?: string;
  /** A região inteira passa de 29 megapixels: o navegador recebe ela em blocos. */
  tiles?: TileSet;
  markers: Marker[];
  areas: Area[];
  /** Caverna escura (darkMap): os marcadores não vão para todo mundo e a imagem sai preta para quem o jogo não mostraria. */
  dark?: boolean;
  /** Os blocos animados da vista (Int32: x e y em pixels, variante * 2 + camada), na ordem em que o jogo desenha. */
  anim?: Buffer;
}

/** Onde cada mapa jogável fica: em qual imagem (a região ou o cômodo) e com qual deslocamento em pixels. */
export interface Placed {
  map: WorldMap;
  view: string;
  ox: number;
  oy: number;
}

export interface MapSet {
  /** O id da vista da região inteira ("kanto" ou "hoenn"). */
  region: string;
  views: MapView[];
  place(mapId: string): Placed | undefined;
  /** A imagem de um mapa no momento da história de alguém (sem jogo: como no começo), com as cavernas escuras pretas. */
  render(viewId: string, state: CampaignState | undefined): Promise<Buffer | undefined>;
  /** A região no momento da história de alguém (sem jogo: como no começo), já cortada em blocos. */
  renderTiles(state: CampaignState | undefined): Promise<TileSet>;
  /** O pedaço de cima de um mapa (telhados, copas, o alto das portas) no momento da história de alguém. */
  renderAbove(mapId: string, state: CampaignState | undefined): Promise<Buffer | undefined>;
  /** Desenha aos poucos, sem ninguém pedir, os blocos do nível de detalhe do zoom afastado (os mais lentos de desenhar na hora). */
  warm(): Promise<void>;
  /**
   * O círculo aceso em volta de quem está numa caverna escura (o mesmo do bot: DARK_RADIUS em volta do meio do bloco),
   * como esse jogador vê agora, transparente fora do círculo; x e y: o canto do recorte na vista. Fora de caverna
   * escura (ou numa caverna da região, que não tem), nada.
   */
  light(state: CampaignState): Promise<{ png: Buffer; view: string; x: number; y: number; raio: number } | undefined>;
}

/** Caverna escura (requiresFlash, como o Rock Tunnel): o site nunca mostra o desenho dela a quem o jogo não mostraria. */
export const darkMap = (map: Pick<WorldMap, "requiresFlash"> | undefined): boolean => Boolean(map?.requiresFlash);

/**
 * A caverna escura aparece clara só para quem está nela agora com o Flash usado (isDark do bot). Para todo o resto
 * (sem Flash, em outro mapa, sem jogo, ou olhando o mapa de outra pessoa) ela sai preta do servidor.
 */
export function litFor(map: WorldMap, state: CampaignState | undefined): boolean {
  return !darkMap(map) || Boolean(state && state.map === map.id && !isDark(map, state));
}

const keyOf = (value: unknown) => createHash("sha1").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** Guarda as últimas limit promessas (a mais velha sai primeiro). */
function lru<T>(limit: number) {
  const cache = new Map<string, Promise<T>>();
  return (key: string, make: () => Promise<T>): Promise<T> => {
    let hit = cache.get(key);
    if (hit) {
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    hit = make();
    cache.set(key, hit);
    hit.catch(() => cache.delete(key));
    if (cache.size > limit) cache.delete(cache.keys().next().value!);
    return hit;
  };
}

/** Os mapas com blocos trocados por setmetatile: a cópia de cada um só é montada quando um bloco dele é desenhado. */
type Patched = Map<string, () => Promise<{ below: RgbaImage; above: RgbaImage }>>;

const STRIP = 8;
const PAD = 3;

interface Layer {
  id: string;
  map: { width: number; height: number; below: string; above: string };
  dx: number;
  dy: number;
  clip: { x: number; y: number; w: number; h: number };
  playable?: WorldMap;
  /** Entrou no lugar de um mapa de conexão (CONNECTION_VIEWS): não espalha pelas conexões próprias. */
  viaConnection?: boolean;
}


function inside(layer: Layer, x: number, y: number): boolean {
  return x >= layer.dx + layer.clip.x && x < layer.dx + layer.clip.x + layer.clip.w && y >= layer.dy + layer.clip.y && y < layer.dy + layer.clip.y + layer.clip.h;
}

/**
 * Mapas de conexão: as rotas 5 a 8 ligam numa Saffron só de cenário (SaffronCity_Connection, 48x40); a cidade de verdade
 * (66x55) é a mesma coisa com uma borda de muro, deslocada em (10, 7).
 */
const CONNECTION_VIEWS: Record<string, { map: string; x: number; y: number }> = {
  MAP_SAFFRON_CITY_CONNECTION: { map: "MAP_SAFFRON_CITY", x: 10, y: 7 },
};

/** O nome do rival nas falas de quem ainda não escolheu (em Hoenn, o do Brendan: a May). */
export const rivalOf = (world: Pick<World, "region">): string => (world.region === "hoenn" ? "May" : "Blue");

/** Onde a região começa: a cidade de quem joga. */
export const HOME_TOWN: Record<World["region"], string> = { kanto: "MAP_PALLET_TOWN", hoenn: "MAP_LITTLEROOT_TOWN" };

/** A cidade inicial e tudo ligado a ela por conexões; os vizinhos ainda não jogáveis entram só como uma faixa. */
function regionLayers(world: World): Layer[] {
  const start = world.maps[HOME_TOWN[world.region]]!;
  const layers: Layer[] = [{ id: start.id, map: start, dx: 0, dy: 0, clip: { x: 0, y: 0, w: start.width, h: start.height }, playable: start }];
  for (let index = 0; index < layers.length; index++) {
    const from = layers[index]!;
    // a Saffron de verdade entra pela vista de conexão; as rotas em volta já vêm pelos outros lados
    if (from.viaConnection) continue;
    for (const connection of from.playable?.connections ?? []) {
      if (layers.some((layer) => layer.id === connection.map)) continue;
      const view = CONNECTION_VIEWS[connection.map];
      const real = view && world.maps[view.map];
      const scenery = world.scenery[connection.map];
      if (view && real && scenery) {
        if (layers.some((layer) => layer.id === real.id)) continue;
        const a = from.playable!;
        const dx = connection.direction === "left" ? from.dx - scenery.width : connection.direction === "right" ? from.dx + a.width : from.dx + connection.offset;
        const dy = connection.direction === "up" ? from.dy - scenery.height : connection.direction === "down" ? from.dy + a.height : from.dy + connection.offset;
        layers.push({ id: real.id, map: real, dx: dx - view.x, dy: dy - view.y, clip: { x: view.x, y: view.y, w: scenery.width, h: scenery.height }, playable: real, viaConnection: true });
        continue;
      }
      const playable = world.maps[connection.map];
      const other = playable ?? world.scenery[connection.map];
      if (!other) continue;
      const a = from.playable!;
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
    if (from.playable) continue;
    // um mapa ainda não jogável no meio (Saffron entre a Route 5 e a Route 6): segue pelos jogáveis do outro lado
    for (const map of Object.values(world.maps)) {
      if (layers.some((layer) => layer.id === map.id)) continue;
      const connection = map.connections.find((entry) => entry.map === from.id);
      if (!connection) continue;
      const other = from.map;
      const dx = connection.direction === "left" ? from.dx + other.width : connection.direction === "right" ? from.dx - map.width : from.dx - connection.offset;
      const dy = connection.direction === "up" ? from.dy + other.height : connection.direction === "down" ? from.dy - map.height : from.dy - connection.offset;
      const strip =
        connection.direction === "up"
          ? { x: 0, y: other.height - STRIP, w: other.width, h: STRIP }
          : connection.direction === "down"
            ? { x: 0, y: 0, w: other.width, h: STRIP }
            : connection.direction === "left"
              ? { x: other.width - STRIP, y: 0, w: STRIP, h: other.height }
              : { x: 0, y: 0, w: STRIP, h: other.height };
      const x = Math.min(from.clip.x, strip.x);
      const y = Math.min(from.clip.y, strip.y);
      from.clip = { x, y, w: Math.max(from.clip.x + from.clip.w, strip.x + strip.w) - x, h: Math.max(from.clip.y + from.clip.h, strip.y + strip.h) - y };
      layers.push({ id: map.id, map, dx, dy, clip: { x: 0, y: 0, w: map.width, h: map.height }, playable: map });
    }
  }
  // no Emerald a Route 116 passa por cima das 2 primeiras linhas de Verdanturf (a entrada do Rusturf Tunnel): a cidade é
  // desenhada depois
  const covered = layers.findIndex((layer) => layer.id === "MAP_VERDANTURF_TOWN");
  if (covered >= 0) layers.push(...layers.splice(covered, 1));
  return layers;
}

const SHORT_LABELS: Record<string, [string, IconName]> = {
  OBJ_EVENT_GFX_ITEM_BALL: ["Item no chão", "circle-dot"],
  OBJ_EVENT_GFX_POKEDEX: ["Pokédex", "book"],
  OBJ_EVENT_GFX_TOWN_MAP: ["Town Map", "map"],
  OBJ_EVENT_GFX_CUT_TREE: ["Arvorezinha", "tree-pine"],
  OBJ_EVENT_GFX_FOSSIL: ["Fóssil", "circle-dot"],
  OBJ_EVENT_GFX_BERRY_TREE: ["Árvore de Berry", "cherry"],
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
export function scriptTexts({ world, start }: Pick<Catalog, "world" | "start">, label: string, only?: string, sign = false): string[] {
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
  const host = { playerName: "Treinador", rivalName: rivalOf(world), state: { ...start, strVars: { STR_VAR_1: only ?? "Pokémon", STR_VAR_2: "Pokémon", STR_VAR_3: "Pokémon" } } };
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
  // MAP_DYNAMIC: volta para onde a pessoa estava (a Secret Base, o elevador)
  if (dest === "MAP_DYNAMIC" && world.region === "hoenn") return "Saída";
  const target = world.maps[dest];
  const indoor = from.type === "MAP_TYPE_INDOOR";
  if (/_1F$|_2F$/.test(dest) && indoor && (target?.type ?? "MAP_TYPE_INDOOR") === "MAP_TYPE_INDOOR") return /_2F$/.test(dest) ? "Escada para cima" : "Escada para baixo";
  const ladder = caveLadder(world, from, dest);
  if (ladder) return ladder === "up" ? "Escada para cima" : "Escada para baixo";
  return (indoor || from.type === "MAP_TYPE_UNDERGROUND" ? "Saída para " : "Entrada: ") + mapLabel(dest);
}

/** Estado do começo do jogo num mapa (quem aparece e onde). */
export function startState(catalog: Pick<Catalog, "start">, mapId: string): CampaignState {
  return { ...structuredClone(catalog.start), map: mapId };
}

function markersFor(catalog: Catalog, placed: Placed, locate: (map: string) => Placed | undefined): Marker[] {
  const { world } = catalog;
  const { map, ox, oy } = placed;
  const markers: Marker[] = [];
  const start = startState(catalog, map.id);
  for (const template of map.objects) {
    if (template.script === "0x0") continue;
    const position = objectPosition(start, template);
    const gfx = objectGfx(start, template);
    const speaker = template.gfx === BERRY_TREE_GFX ? undefined : speakerOf(gfx, rivalOf(world), world.region);
    const [title, icon]: [string, IconName] = speaker ? [speaker.name, PERSON_ICONS[gfx] ?? "user-round"] : (SHORT_LABELS[template.gfx] ?? SHORT_LABELS[gfx] ?? ["Pessoa", "user-round"]);
    const marker: Marker = {
      x: ox + position.x * 16,
      y: oy + position.y * 16,
      w: 16,
      h: 16,
      kind: speaker ? "person" : "item",
      title,
      icon,
      info: interaction(catalog, template.script),
      script: template.script,
      oid: map.id + ":" + template.id,
      ...(objectVisible(start, template) ? {} : { hidden: true }),
    };
    const found = scriptCommands(world, template.script, "finditem")[0]?.[1];
    const item = found ? catalog.itemByConstant.get(found) : undefined;
    if (item) {
      marker.title = "Item: " + item.displayName;
      marker.item = { name: item.name, label: item.displayName };
    }
    if (/_BALL$/.test(template.id) && map.id === "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB") {
      const entry = catalog.data.species(template.id.replace(/^LOCALID_|_BALL$/g, "").toLowerCase());
      marker.title = "Poké Ball com " + (entry?.displayName ?? "um Pokémon");
      marker.icon = "circle-dot";
      marker.kind = "item";
    }
    const mart = scriptCommands(world, template.script, "pokemart")[0]?.[1];
    const shop = mart ? catalog.martItems.get(mart) : undefined;
    if (shop) {
      marker.icon = "store";
      marker.shop = shop.map((entry) => ({ name: entry.name, label: entry.displayName, price: entry.price }));
    }
    markers.push(marker);
  }
  for (const bg of map.bgs) {
    if (bg.type !== "sign" || !bg.script) continue;
    const sign = signOf(bg.script, world.region);
    const plain = /^Placa/.test(sign.name);
    markers.push({
      x: ox + bg.x * 16,
      y: oy + bg.y * 16,
      w: 16,
      h: 16,
      kind: "sign",
      title: sign.name,
      icon: SIGN_ICONS[sign.emoji] ?? "signpost",
      ...(plain ? { lines: scriptTexts(catalog, bg.script, undefined, true) } : { info: interaction(catalog, bg.script), script: bg.script }),
    });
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
    // a porta escondida na parede de Lavender: o site não conta onde ela leva
    if (warp.dest === map.maze?.dest) continue;
    const key = warp.dest + "#" + warp.destWarp;
    groups.set(key, [...(groups.get(key) ?? []), { x: warp.x, y: warp.y }]);
  }
  for (const [key, tiles] of groups) {
    const [dest, warpIndex] = key.split("#") as [string, string];
    const xs = tiles.map((tile) => tile.x);
    const ys = tiles.map((tile) => tile.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    const title = warpTitle(world, map, dest);
    const marker: Marker = { x: ox + x * 16, y: oy + y * 16, w: (Math.max(...xs) - x + 1) * 16, h: (Math.max(...ys) - y + 1) * 16, kind: "door", title, icon: /Escada/.test(title) ? "chevrons-up-down" : "door-open" };
    const target = world.maps[dest];
    const there = locate(dest);
    if (target && there) {
      const arrive = target.warps[Number(warpIndex)] ?? target.warps[0];
      if (arrive) marker.go = { view: there.view, x: there.ox + arrive.x * 16 + 8, y: there.oy + arrive.y * 16 + 8 };
    } else {
      marker.soon = true;
      marker.lines = ["Esse lugar ainda não está no jogo do SlideDex."];
    }
    markers.push(marker);
  }
  return markers;
}

function areaFor(catalog: Catalog, map: WorldMap, box: { x: number; y: number; w: number; h: number }, views: Map<string, Placed>): Area {
  const origin = views.get(map.id);
  const tables = (edition?: EditionId): AreaEncounters =>
    catalog.encounters(map.id, edition).map((table) => ({
      // nas cavernas o encontro "land" é no chão da caverna, não no mato
      method: table.method === "land" && map.type === "MAP_TYPE_UNDERGROUND" ? "cave" : table.method,
      rows: table.rows.map((row) => ({ dex: row.species.dex, name: row.species.name, label: row.species.displayName, min: row.min, max: row.max, chance: row.chance })),
    }));
  const base = tables();
  const others = editionsOf(catalog.world.region)
    .filter((edition) => catalog.encounters(map.id, edition) !== catalog.encounters(map.id))
    .map((edition) => [edition, tables(edition)] as const)
    .filter(([, own]) => JSON.stringify(own) !== JSON.stringify(base));
  const scriptedOf = (mons: Map<string, MapScriptMon[]>): AreaScripted => (mons.get(map.id) ?? []).map((mon) => ({ dex: mon.species.dex, name: mon.species.name, label: mon.species.displayName, detail: mon.detail }));
  const scripted = scriptedOf(catalog.mapScriptMons);
  const otherScripted = [...catalog.versionScriptMons].map(([edition, mons]) => [edition, scriptedOf(mons)] as const).filter(([, own]) => JSON.stringify(own) !== JSON.stringify(scripted));
  return {
    map: map.id,
    label: mapLabel(map.id),
    ...box,
    ...(origin && (origin.ox !== box.x || origin.oy !== box.y) ? { ox: origin.ox, oy: origin.oy } : {}),
    ...(map.type === "MAP_TYPE_INDOOR" ? { indoor: true } : {}),
    encounters: base,
    ...(others.length ? { versions: Object.fromEntries(others) } : {}),
    scripted,
    ...(otherScripted.length ? { scriptedVersions: Object.fromEntries(otherScripted) } : {}),
    places: map.warps
      .map((warp) => warp.dest)
      .filter((dest, index, list) => list.indexOf(dest) === index && views.get(dest)?.view === dest)
      .map((dest) => ({ view: dest, label: mapLabel(dest) })),
  };
}

interface Actor {
  gfx: string;
  x: number;
  y: number;
  facing: Facing;
}

async function drawActors(world: World, canvas: RgbaImage, actors: Actor[], ox: number, oy: number): Promise<void> {
  for (const actor of [...actors].sort((a, b) => a.y - b.y)) {
    const picture = await sprite(world, actor.gfx, actor.facing);
    if (!picture) continue;
    blit(canvas, picture, ox + actor.x * 16 + (picture.width > 16 ? 0 : 8 - picture.width / 2), oy + actor.y * 16 + 16 - picture.height);
  }
}

/**
 * O mapa no momento da história de alguém (storyState: a cena do mapa em que ele está, os scripts de entrada nos outros)
 * ou, para todo mundo, como no começo do jogo.
 */
async function mapState(catalog: Catalog, mapId: string, state: CampaignState | undefined): Promise<CampaignState> {
  return state ? storyState(catalog.world, state, mapId) : startState(catalog, mapId);
}

/**
 * Quem aparece no mapa (o estado já é o do mapa, de mapState). O próprio jogador não entra na imagem: o site o desenha
 * por cima, ao vivo (a pé, de Bicycle, surfando ou andando na viagem), e a imagem só muda quando muda a história, não a
 * cada passo.
 */
function actorsOf(world: World, there: CampaignState): Actor[] {
  return sceneObjects(world, there);
}

/** As duas camadas do mapa com os blocos trocados por setmetatile (portas abertas ou trancadas), como a tela do bot. */
async function layersOf(map: WorldMap, there: CampaignState): Promise<{ below: RgbaImage; above: RgbaImage }> {
  return patchedLayers(map, there.session.tiles);
}

/** O mesmo texto curto que o bot escreve em cima de cada coisa no mapa. */
export function markerTag(marker: Pick<Marker, "title" | "kind">): string {
  if (marker.kind === "pc") return "PC";
  return shortLabel(marker.title.replace(/^Entrada: /, "Entrar: ").replace(/^Saída para /, "Sair para ").replace(/^Item: /, "").replace(/ \(\d+\)$/, ""));
}

/** Roda o trabalho de cada item com até limit ao mesmo tempo e devolve os resultados na ordem dos itens. */
async function inParallel<T, R>(items: T[], work: (item: T) => Promise<R>, limit = 8): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * O mapa da região e cada lugar por dentro, prontos para o site. Em Hoenn os cômodos (são 454) só são desenhados quando
 * alguém abre, e a versão de cada um vem dos arquivos do mapa.
 */
export async function buildMapViews(catalog: Catalog): Promise<MapSet> {
  const { world } = catalog;
  const REGION = world.region;
  const later = REGION === "hoenn";
  const layers = regionLayers(world);
  const minX = Math.min(...layers.map((layer) => layer.dx + layer.clip.x)) - PAD;
  const minY = Math.min(...layers.map((layer) => layer.dy + layer.clip.y)) - PAD;
  const maxX = Math.max(...layers.map((layer) => layer.dx + layer.clip.x + layer.clip.w)) + PAD;
  const maxY = Math.max(...layers.map((layer) => layer.dy + layer.clip.y + layer.clip.h)) + PAD;
  const placed = new Map<string, Placed>();
  for (const layer of layers) if (layer.playable) placed.set(layer.id, { map: layer.playable, view: REGION, ox: (layer.dx - minX) * 16, oy: (layer.dy - minY) * 16 });

  const interiors = new Map<string, { map: WorldMap; box: { x: number; y: number; width: number; height: number } }>();
  // as imagens abrem várias ao mesmo tempo (o sharp decodifica fora da thread do JavaScript); a ordem fica a do mundo
  const rooms = Object.values(world.maps).filter((map) => !placed.has(map.id));
  const boxes = await inParallel(rooms, (map) => image(map.below).then(roomBox), later ? 2 : 8);
  rooms.forEach((map, index) => {
    const box = boxes[index]!;
    interiors.set(map.id, { map, box });
    placed.set(map.id, { map, view: map.id, ox: -box.x, oy: -box.y });
  });
  const locate = (id: string) => placed.get(id);
  const playable = layers.filter((layer) => layer.playable);
  const width = (maxX - minX) * 16;
  const height = (maxY - minY) * 16;

  const cols = maxX - minX;
  const rows = maxY - minY;
  // fora dos mapas, cada bloco de 16 px mostra a borda do mapa mais perto (pedra na Route 22); longe de tudo, as
  // árvores de Pallet. -1 = dentro de um mapa.
  const nearGrid = new Int16Array(cols * rows);
  for (let ty = minY; ty < maxY; ty++) {
    for (let tx = minX; tx < maxX; tx++) {
      let near = -1;
      if (!layers.some((layer) => inside(layer, tx, ty))) {
        let best = { index: 0, distance: Infinity };
        playable.forEach((layer, index) => {
          const cx = Math.max(layer.dx, Math.min(tx, layer.dx + layer.clip.w - 1));
          const cy = Math.max(layer.dy, Math.min(ty, layer.dy + layer.clip.h - 1));
          const distance = Math.abs(cx - tx) + Math.abs(cy - ty);
          if (distance < best.distance) best = { index, distance };
        });
        // em Hoenn quase tudo em volta é mar: longe dos mapas segue a borda do mais perto, e não as árvores de Littleroot
        near = best.distance <= 4 || later ? best.index : 0;
      }
      nearGrid[(ty - minY) * cols + (tx - minX)] = near;
    }
  }

  /**
   * Pinta só a janela pedida da região (em pixels): a imagem inteira tem mais de 170 MB crua. As pessoas não entram: o
   * site desenha cada uma por cima (paradas, andando, sumindo), entre as duas camadas do mapa.
   * patched: os mapas com blocos trocados por setmetatile no momento da história de quem entrou.
   */
  const paintWindow = async (patched: Patched, dark: Set<string>, left: number, top: number, w: number, h: number): Promise<RgbaImage> => {
    const canvas = createImage(w, h);
    for (let i = 3; i < canvas.data.length; i += 4) canvas.data[i] = 255;
    const c0 = Math.floor(left / 16), c1 = Math.min(cols, Math.ceil((left + w) / 16));
    const r0 = Math.floor(top / 16), r1 = Math.min(rows, Math.ceil((top + h) / 16));
    const borders = async (which: "below" | "above") => {
      for (let cy = r0; cy < r1; cy++) {
        for (let cx = c0; cx < c1; cx++) {
          const index = nearGrid[cy * cols + cx]!;
          if (index < 0) continue;
          const near = playable[index]!.playable!;
          const tx = cx + minX, ty = cy + minY;
          const sx = (((tx % near.border.width) + near.border.width) % near.border.width) * 16;
          const sy = (((ty % near.border.height) + near.border.height) % near.border.height) * 16;
          blit(canvas, await image(near.border[which]), cx * 16 - left, cy * 16 - top, { sx, sy, width: 16, height: 16 });
        }
      }
    };
    const visible = layers.filter((layer) => {
      const x = (layer.dx + layer.clip.x - minX) * 16, y = (layer.dy + layer.clip.y - minY) * 16;
      return x < left + w && x + layer.clip.w * 16 > left && y < top + h && y + layer.clip.h * 16 > top;
    });
    const drawLayer = async (layer: Layer, which: "below" | "above") =>
      blit(canvas, (await patched.get(layer.id)?.())?.[which] ?? (await image(layer.map[which])), (layer.dx + layer.clip.x - minX) * 16 - left, (layer.dy + layer.clip.y - minY) * 16 - top, { sx: layer.clip.x * 16, sy: layer.clip.y * 16, width: layer.clip.w * 16, height: layer.clip.h * 16 });
    await borders("below");
    for (const layer of visible) await drawLayer(layer, "below");
    for (const layer of visible) await drawLayer(layer, "above");
    await borders("above");
    // caverna escura da região (se um dia houver): preta, como a tela do bot sem Flash
    for (const layer of visible) {
      if (!dark.has(layer.id)) continue;
      const x0 = (layer.dx + layer.clip.x - minX) * 16 - left, y0 = (layer.dy + layer.clip.y - minY) * 16 - top;
      for (let y = Math.max(0, y0); y < Math.min(h, y0 + layer.clip.h * 16); y++) {
        for (let x = Math.max(0, x0); x < Math.min(w, x0 + layer.clip.w * 16); x++) {
          const i = (y * w + x) * 4;
          canvas.data[i] = canvas.data[i + 1] = canvas.data[i + 2] = 0;
        }
      }
    }
    return canvas;
  };
  /**
   * O que a região mostra no estado dado (os blocos trocados e as cavernas pretas) e uma chave desse conteúdo: quem
   * está no mesmo ponto da história divide os mesmos blocos (um jogo inteiro tem uns 25 MB deles).
   */
  const patches = lru<{ below: RgbaImage; above: RgbaImage }>(4);
  const regionScene = async (state: CampaignState | undefined) => {
    const patched: Patched = new Map();
    const tiles: Record<string, unknown> = {};
    const dark = new Set<string>();
    /** O que cada mapa tem de diferente do desenho de sempre (para dividir os blocos onde nada mudou). */
    const changes = new Map<string, string>();
    for (const layer of playable) {
      if (!litFor(layer.playable!, state)) {
        dark.add(layer.id);
        changes.set(layer.id, "escuro");
        continue;
      }
      const there = await mapState(catalog, layer.id, state);
      if (there.session.tiles && Object.keys(there.session.tiles).length) {
        const change = JSON.stringify(there.session.tiles);
        patched.set(layer.id, () => patches(layer.id + ":" + change, () => layersOf(layer.playable!, there)));
        tiles[layer.id] = there.session.tiles;
        changes.set(layer.id, change);
      }
    }
    return { patched, dark, changes, key: keyOf([tiles, [...dark]]) };
  };
  const regionCache = lru<TileSet>(12);
  const regionTilesFor = async (state: CampaignState | undefined, keep = 300): Promise<TileSet> => {
    const scene = await regionScene(state);
    return regionCache(scene.key, async () => lazyTiles(width, height, (left, top, w, h) => paintWindow(scene.patched, scene.dark, left, top, w, h), keep));
  };
  /**
   * Os blocos do jogo de alguém: só os que pegam um mapa diferente do começo do jogo são desenhados para ele; os outros
   * são os mesmos de todo mundo (já prontos nos níveis afastados), sem desenhar nem guardar uma cópia por pessoa.
   */
  const sharedTiles = (own: TileSet, common: TileSet, layersChanged: Layer[]): TileSet => {
    const boxes = layersChanged.map((layer) => ({ x: (layer.dx + layer.clip.x - minX) * 16, y: (layer.dy + layer.clip.y - minY) * 16, w: layer.clip.w * 16, h: layer.clip.h * 16 }));
    return {
      ...own,
      tile(level, x, y) {
        const side = own.size * 2 ** level;
        const [left, top] = [x * side, y * side];
        const touched = boxes.some((box) => box.x < left + side && box.x + box.w > left && box.y < top + side && box.y + box.h > top);
        return (touched ? own : common).tile(level, x, y);
      },
    };
  };

  /**
   * Um cômodo no estado dado, sem as pessoas (o site desenha por cima); a caverna escura sai preta. lit: clara e com as
   * pessoas, para o recorte do círculo de quem está nela (lá o site não desenha ninguém).
   */
  const paintRoom = async (mapId: string, state: CampaignState | undefined, lit = false): Promise<{ room: RgbaImage; box: { x: number; y: number } } | undefined> => {
    const interior = interiors.get(mapId);
    if (!interior) return undefined;
    const { map, box } = interior;
    const room = createImage(box.width, box.height);
    for (let i = 3; i < room.data.length; i += 4) room.data[i] = 255;
    if (!lit && !litFor(map, state)) return { room, box };
    const there = await mapState(catalog, map.id, state);
    const { below, above } = await layersOf(map, there);
    blit(room, below, 0, 0, { sx: box.x, sy: box.y, width: box.width, height: box.height });
    if (lit) await drawActors(world, room, actorsOf(world, there), -box.x, -box.y);
    blit(room, above, 0, 0, { sx: box.x, sy: box.y, width: box.width, height: box.height });
    return { room, box };
  };
  const roomCache = lru<Buffer | undefined>(200);
  const drawRoom = async (mapId: string, state: CampaignState | undefined): Promise<Buffer | undefined> => {
    const interior = interiors.get(mapId);
    if (!interior) return undefined;
    const there = litFor(interior.map, state) ? await mapState(catalog, mapId, state) : undefined;
    const key = mapId + ":" + keyOf(there ? [there.session.tiles ?? null] : "escuro");
    return roomCache(key, async () => {
      const painted = await paintRoom(mapId, state);
      return painted && encodePng(painted.room);
    });
  };
  const PATCH = litPixels(DARK_RADIUS);
  const light = async (state: CampaignState) => {
    const map = world.maps[state.map];
    const where = placed.get(state.map);
    if (!map || !darkMap(map) || !interiors.has(state.map) || !where) return undefined;
    const painted = await paintRoom(state.map, state, true);
    if (!painted) return undefined;
    const size = 2 * DARK_RADIUS + 1;
    const left = state.player.x * 16 + 8 - DARK_RADIUS - painted.box.x;
    const top = state.player.y * 16 + 8 - DARK_RADIUS - painted.box.y;
    const patch = createImage(size, size);
    blit(patch, painted.room, -left, -top);
    for (let i = 0; i < PATCH.length; i++) if (!PATCH[i]) patch.data[i * 4 + 3] = 0;
    return { png: await encodePng(patch), view: where.view, x: where.ox + state.player.x * 16 + 8 - DARK_RADIUS, y: where.oy + state.player.y * 16 + 8 - DARK_RADIUS, raio: DARK_RADIUS };
  };

  // os blocos animados da região: de cada mapa, só onde ele é o desenhado por cima (como em paintWindow), e a borda
  const regionAnim: number[] = [];
  {
    const owner = new Int16Array(cols * rows).fill(-1);
    layers.forEach((layer, index) => {
      for (let y = layer.clip.y; y < layer.clip.y + layer.clip.h; y++) for (let x = layer.clip.x; x < layer.clip.x + layer.clip.w; x++) owner[(layer.dy + y - minY) * cols + layer.dx + x - minX] = index;
    });
    layers.forEach((layer, index) => {
      const list = (layer.map as { anim?: number[] }).anim ?? [];
      for (let i = 0; i < list.length; i += 4) {
        const gx = layer.dx + list[i]! - minX;
        const gy = layer.dy + list[i + 1]! - minY;
        if (owner[gy * cols + gx] === index) regionAnim.push(gx * 16, gy * 16, list[i + 2]! * 2 + list[i + 3]!);
      }
    });
    const borders = playable.map((layer) => {
      const cells = new Map<number, number[]>();
      const list = layer.playable!.border.anim ?? [];
      for (let i = 0; i < list.length; i += 4) {
        const key = list[i + 1]! * 256 + list[i]!;
        cells.set(key, [...(cells.get(key) ?? []), list[i + 2]! * 2 + list[i + 3]!]);
      }
      return cells;
    });
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const index = nearGrid[cy * cols + cx]!;
        if (index < 0 || !borders[index]!.size) continue;
        const border = playable[index]!.playable!.border;
        const tx = cx + minX, ty = cy + minY;
        const key = (((ty % border.height) + border.height) % border.height) * 256 + (((tx % border.width) + border.width) % border.width);
        for (const packed of borders[index]!.get(key) ?? []) regionAnim.push(cx * 16, cy * 16, packed);
      }
    }
  }
  const packAnim = (list: number[]) => (list.length ? Buffer.from(new Int32Array(list).buffer) : undefined);
  const roomAnim = (map: WorldMap, box: { x: number; y: number; width: number; height: number }) => {
    if (darkMap(map)) return undefined;
    const list: number[] = [];
    const anim = map.anim ?? [];
    for (let i = 0; i < anim.length; i += 4) {
      const x = anim[i]! * 16 - box.x;
      const y = anim[i + 1]! * 16 - box.y;
      if (x + 16 > 0 && y + 16 > 0 && x < box.width && y < box.height) list.push(x, y, anim[i + 2]! * 2 + anim[i + 3]!);
    }
    return packAnim(list);
  };

  const regionMarkers = playable.flatMap((layer) => markersFor(catalog, placed.get(layer.id)!, locate));
  const regionAreas = layers.map((layer) => {
    const box = { x: (layer.dx + layer.clip.x - minX) * 16, y: (layer.dy + layer.clip.y - minY) * 16, w: layer.clip.w * 16, h: layer.clip.h * 16 };
    return layer.playable ? areaFor(catalog, layer.playable, box, placed) : { map: layer.id, label: mapLabel(layer.id), ...box, soon: true, encounters: [], scripted: [], places: [] };
  });
  const regionTiles = await regionTilesFor(undefined, 2000);
  const startScene = await regionScene(undefined);
  // os blocos mais afastados já ficam prontos (são poucos e são os primeiros que o navegador pede)
  // a versão na URL dos blocos (guardados por um ano no navegador) vem do conteúdo desses blocos
  const hash = createHash("sha1").update(width + "x" + height);
  for (let level = TILE_LEVELS - 1; level >= TILE_LEVELS - 2; level--) {
    const { w, h } = regionTiles.levels[level]!;
    for (let y = 0; y * regionTiles.size < h; y++) for (let x = 0; x * regionTiles.size < w; x++) hash.update((await regionTiles.tile(level, x, y)) ?? "");
  }
  const regionAnimBuffer = packAnim(regionAnim);
  const views: MapView[] = [{ id: REGION, label: REGIONS[REGION].label, width, height, version: hash.digest("hex").slice(0, 10), tiles: regionTiles, markers: regionMarkers, areas: regionAreas, ...(regionAnimBuffer ? { anim: regionAnimBuffer } : {}) }];
  const roomPngs = later ? [] : await inParallel([...interiors.values()], ({ map }) => drawRoom(map.id, undefined));
  const roomVersions = later
    ? await inParallel([...interiors.values()], async ({ map }) => {
        const hash = createHash("sha1");
        for (const file of [map.below, map.above]) hash.update(await readFile(paths.resolve(file)).catch(() => file));
        return hash.digest("hex").slice(0, 10);
      })
    : [];
  for (const [index, { map, box }] of [...interiors.values()].entries()) {
    views.push({
      id: map.id,
      label: mapLabel(map.id),
      width: box.width,
      height: box.height,
      ...(later ? { version: roomVersions[index]! } : { png: roomPngs[index]! }),
      markers: markersFor(catalog, placed.get(map.id)!, locate),
      areas: [areaFor(catalog, map, { x: 0, y: 0, w: box.width, h: box.height }, placed)],
      ...(darkMap(map) ? { dark: true } : {}),
    });
    const anim = roomAnim(map, box);
    if (anim) views[views.length - 1]!.anim = anim;
  }
  for (const view of views) for (const marker of view.markers) marker.tag = markerTag(marker);
  return {
    region: REGION,
    views,
    place: locate,
    render: (viewId, state) => (viewId === REGION ? Promise.resolve(undefined) : drawRoom(viewId, state)),
    renderTiles: async (state) => {
      const scene = await regionScene(state);
      if (scene.key === startScene.key) return regionTiles;
      const changed = playable.filter((layer) => scene.changes.get(layer.id) !== startScene.changes.get(layer.id));
      return sharedTiles(await regionTilesFor(state), regionTiles, changed);
    },
    async renderAbove(mapId, state) {
      const map = placed.get(mapId)?.map;
      return map && litFor(map, state) ? encodePng((await layersOf(map, await mapState(catalog, mapId, state))).above) : undefined;
    },
    light,
    async warm() {
      const level = TILE_LEVELS - 3;
      const { w, h } = regionTiles.levels[level]!;
      for (let y = 0; y * regionTiles.size < h; y++)
        for (let x = 0; x * regionTiles.size < w; x++) {
          await regionTiles.tile(level, x, y);
          // folga entre um e outro: os pedidos de quem está no site passam na frente
          await new Promise((resolve) => setTimeout(resolve, 40));
        }
    },
  };
}
