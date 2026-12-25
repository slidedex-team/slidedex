import { gfxLabel } from "../modules/campaign/engine.js";
import { formatText } from "../modules/campaign/script.js";
import { newGame } from "../modules/campaign/state.js";
import { mapLabel } from "../modules/campaign/world.js";
import { prizeMoney, trainerLastMonLevel, type TrainerCatalog, type TrainerData } from "../domain/trainers/index.js";
import type { Catalog } from "./catalog.js";
import type { MapSet } from "./map.js";

/** O tipo de cada pessoa do mapa, como nos filtros da página NPCs. */
export type NpcKind = "treinador" | "lider" | "elite" | "rival" | "loja" | "pessoa";

export const NPC_KINDS: [NpcKind, string][] = [
  ["treinador", "Treinadores"],
  ["lider", "Líderes de Ginásio"],
  ["elite", "Elite dos Quatro e Campeão"],
  ["rival", "Rival"],
  ["loja", "Lojas"],
  ["pessoa", "Pessoas"],
];

export interface NpcMon {
  slug: string;
  label: string;
  level: number;
  item?: { name: string; label: string };
  /** os golpes que ele usa: os escolhidos nos dados ou, como no jogo, os 4 últimos que aprende até o nível */
  moves: { name: string; label: string }[];
}

/** Uma das lutas com ele: o rival muda a equipe conforme o seu inicial, e a Elite Four tem a revanche. */
export interface NpcBattle {
  label?: string;
  team: NpcMon[];
  prize: number;
  /** os itens que ele usa na batalha (.items de gTrainers), na ordem, com a quantidade */
  items?: { name: string; label: string; count: number }[];
}

export interface Npc {
  /** o endereço da página dele (só treinadores têm) */
  slug?: string;
  /** os treinadores do jogo que são ele (TRAINER_*), que também abrem a página */
  trainers?: string[];
  kind: NpcKind;
  /** "Alpinista", "Líder", "Moça" */
  className: string;
  /** a classe em minúsculas sem acento, para o filtro (só treinadores) */
  classKey?: string;
  name: string;
  map: string;
  mapLabel: string;
  /** o lugar maior (a cidade, a rota, a caverna), para o filtro e os grupos */
  place: string;
  placeKey: string;
  placeOrder: number;
  /** "MAPA:objeto" do marcador no mapa do site */
  oid?: string;
  gfx?: string;
  pic?: string;
  double?: boolean;
  battles: NpcBattle[];
  shop?: { name: string; label: string; price: number }[];
  texts?: { intro?: string; defeat?: string; after?: string };
  badge?: string;
  /** só aparece em outro momento da história */
  later?: boolean;
}

export const fold = (value: string) => value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();
export const slugOf = (value: string) => fold(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const VG = "firered-leafgreen" as const;
const STARTER_SUFFIX = /_(SQUIRTLE|BULBASAUR|CHARMANDER)$/;
/** O rival escolhe o inicial com vantagem sobre o seu: com o Squirtle dele, você escolheu o Charmander. */
const PLAYER_STARTER: Record<string, string> = { SQUIRTLE: "Charmander", BULBASAUR: "Squirtle", CHARMANDER: "Bulbasaur" };
const NOT_PEOPLE = /ITEM_BALL|POKEDEX|TOWN_MAP|CUT_TREE|BOULDER|ROCK_SMASH|FOSSIL|CLIPBOARD|SS_ANNE|SEAGALLOP|LAPRAS_DOLL|METEORITE|^OBJ_EVENT_GFX_VAR_|OLD_AMBER|RUBY|SAPPHIRE/;
/** Lugares sem um mapa com o nome deles (as salas da Liga, os andares da Silph Co.). */
const PLACE_LABELS: Record<string, string> = { PokemonLeague: "Liga Pokémon", SilphCo: "Silph Co.", MtEmber: "Mt. Ember" };
const KIND_ORDER: NpcKind[] = ["lider", "elite", "rival", "treinador", "loja", "pessoa"];

const host = { playerName: "Treinador", rivalName: "Blue", state: newGame() };
const speech = (text: string | undefined) => (text ? formatText(host, text).replace(/\s*\n\s*/g, " ") : undefined);

/** O lugar maior de cada mapa ("MtMoon_B1F" é do Mt. Moon, "PewterCity_Gym" é de Pewter City), na ordem do mapa. */
function placeNames(maps: MapSet, catalog: Catalog): Map<string, { label: string; order: number }> {
  const world = catalog.world;
  const prefixOf = (name: string) => name.split("_")[0]!;
  const byPrefix = new Map<string, string[]>();
  for (const map of Object.values(world.maps)) byPrefix.set(prefixOf(map.name), [...(byPrefix.get(prefixOf(map.name)) ?? []), map.id]);
  const region = maps.views.find((view) => view.id === maps.region);
  // a ordem segue o mapa (Pallet Town, Route 1, Viridian City…) e cada prédio vai junto do lugar da porta dele
  const rootOf = new Map<string, number>((region?.areas ?? []).map((area, index) => [area.map, index]));
  const queue = region ? [region] : [];
  for (let index = 0; index < queue.length; index++) {
    const view = queue[index]!;
    for (const marker of view.markers) {
      const child = marker.go?.view;
      if (!child || child === maps.region || rootOf.has(child)) continue;
      const from = view.id === maps.region ? region!.areas.find((area) => marker.x >= area.x && marker.x < area.x + area.w && marker.y >= area.y && marker.y < area.y + area.h)?.map : view.id;
      rootOf.set(child, (from !== undefined ? rootOf.get(from) : undefined) ?? 999);
      const next = maps.views.find((entry) => entry.id === child);
      if (next) queue.push(next);
    }
  }
  const result = new Map<string, { label: string; order: number }>();
  for (const [prefix, ids] of byPrefix) {
    const own = ids.find((id) => world.maps[id]!.name === prefix);
    let label = PLACE_LABELS[prefix] ?? (own ? mapLabel(own) : "");
    if (!label) {
      // o começo comum dos nomes ("Mt. Moon 1F", "Mt. Moon B1F" -> "Mt. Moon")
      const words = ids.map((id) => mapLabel(id).split(" "));
      const common: string[] = [];
      for (let i = 0; words.every((list) => list[i] !== undefined && list[i] === words[0]![i]); i++) common.push(words[0]![i]!);
      label = common.join(" ").replace(/\s+B?\d+F$/, "") || prefix.replace(/([a-z])([A-Z0-9])/g, "$1 $2");
    }
    const order = Math.min(...ids.map((id) => rootOf.get(id) ?? 999));
    for (const id of ids) result.set(id, { label, order });
  }
  return result;
}

function battleOf(catalog: Catalog, trainer: TrainerData, label?: string): NpcBattle {
  const team = trainer.party.map((mon): NpcMon => {
    const species = catalog.data.species(mon.species);
    let moves = mon.moves ?? [];
    if (!moves.length && species) {
      const learned: string[] = [];
      for (const row of catalog.learnset(species)?.levelUp ?? []) {
        if (row.level > mon.level) continue;
        const at = learned.indexOf(row.move);
        if (at >= 0) learned.splice(at, 1);
        learned.push(row.move);
      }
      moves = learned.slice(-4);
    }
    const item = mon.heldItem ? catalog.itemByName.get(mon.heldItem) : undefined;
    return {
      slug: species?.name ?? mon.speciesName,
      label: species?.displayName ?? mon.speciesName,
      level: mon.level,
      ...(item ? { item: { name: item.name, label: item.displayName } } : {}),
      moves: moves.map((name) => ({ name, label: catalog.moveByName.get(name)?.displayName ?? name })),
    };
  });
  const items: NonNullable<NpcBattle["items"]> = [];
  for (const name of trainer.items) {
    const item = catalog.itemByName.get(name);
    if (!item) continue;
    const seen = items.find((entry) => entry.name === name);
    if (seen) seen.count++;
    else items.push({ name, label: item.displayName, count: 1 });
  }
  return { ...(label ? { label } : {}), team, prize: prizeMoney(trainer, trainerLastMonLevel(trainer), VG), ...(items.length ? { items } : {}) };
}

function kindOf(trainer: TrainerData): NpcKind {
  if (trainer.trainerClass === "TRAINER_CLASS_LEADER") return "lider";
  if (/^TRAINER_CLASS_(ELITE_FOUR|CHAMPION)$/.test(trainer.trainerClass)) return "elite";
  if (/^TRAINER_CLASS_RIVAL_/.test(trainer.trainerClass)) return "rival";
  return "treinador";
}

/**
 * Todas as pessoas do mapa do site: os treinadores (equipe e prêmio dos dados do jogo), os líderes, a Elite Four, o rival
 * (uma equipe para cada inicial), as lojas e quem só conversa, cada um com o lugar e o marcador no mapa.
 */
export function buildNpcs(catalog: Catalog, maps: MapSet, trainers: TrainerCatalog): Npc[] {
  const world = catalog.world;
  const places = placeNames(maps, catalog);
  const markers = new Map(maps.views.flatMap((view) => view.markers.filter((marker) => marker.oid).map((marker) => [marker.oid!, marker] as const)));
  const gyms = new Map(trainers.gyms(VG).map((gym) => [gym.leader, gym]));
  const all = trainers.version(VG).trainers.filter((trainer) => trainer.party.length && !(trainer.rematch && trainer.rematch.tier > 0));
  const rematches = new Map<string, string[]>();
  for (const { id, rematch } of trainers.version(VG).trainers) if (rematch && rematch.tier > 0) rematches.set(rematch.base, [...(rematches.get(rematch.base) ?? []), id]);
  const byScript = new Map<string, TrainerData[]>();
  for (const trainer of all) {
    for (const location of trainer.locations) {
      if (location.via === "rematch" || !location.script || !world.maps[location.map]) continue;
      const id = location.map + "#" + location.script;
      const list = byScript.get(id) ?? [];
      if (!list.includes(trainer)) byScript.set(id, [...list, trainer]);
    }
  }
  const used = new Set<string>();
  const npcs: Npc[] = [];
  const slugs = new Set<string>();
  const uniqueSlug = (base: string) => {
    let slug = base;
    for (let n = 2; slugs.has(slug); n++) slug = base + "-" + n;
    slugs.add(slug);
    return slug;
  };
  const where = (mapId: string) => {
    const place = places.get(mapId) ?? { label: mapLabel(mapId), order: 999 };
    return { map: mapId, mapLabel: mapLabel(mapId), place: place.label, placeKey: slugOf(place.label), placeOrder: place.order };
  };
  const trainerNpc = (group: TrainerData[], mapId: string, extra: Partial<Npc>): Npc => {
    const main = group[0]!;
    const battles = group.map((trainer, index) => {
      const starter = STARTER_SUFFIX.exec(trainer.id)?.[1];
      const label = starter ? "Se você escolheu o " + PLAYER_STARTER[starter] : group.length > 1 ? (index ? "Revanche" : "Primeira luta") : undefined;
      return battleOf(catalog, trainer, label);
    });
    const gym = gyms.get(main.id);
    const original = /^TRAINER_CLASS_(RIVAL_EARLY|RIVAL_LATE|CHAMPION)$/.test(main.trainerClass) ? "Blue" : main.displayName;
    const name = main.trainerClass === "TRAINER_CLASS_TEAM_ROCKET" && original === "Grunt" ? "Recruta" : original;
    const className = trainers.className(VG, main);
    return {
      slug: uniqueSlug(slugOf(className + " " + original) || slugOf(main.id)),
      trainers: group.flatMap((trainer) => [trainer.id, ...(rematches.get(trainer.id) ?? [])]),
      kind: kindOf(main),
      className,
      classKey: slugOf(className),
      name,
      ...where(mapId),
      ...(main.picFile ? { pic: main.picFile } : {}),
      ...(main.doubleBattle ? { double: true } : {}),
      battles,
      texts: { intro: speech(trainers.text(VG, main, "intro")), defeat: speech(trainers.text(VG, main, "defeat")), after: speech(trainers.text(VG, main, "postBattle")) },
      ...(gym ? { badge: gym.badge } : {}),
      ...extra,
    };
  };

  for (const map of Object.values(world.maps)) {
    for (const object of map.objects) {
      if (object.script === "0x0" || NOT_PEOPLE.test(object.gfx)) continue;
      const [label, emoji] = gfxLabel(object.gfx, world.region);
      if (/^(pokemon|item):/.test(emoji)) continue;
      const oid = map.id + ":" + object.id;
      const marker = markers.get(oid);
      const found = byScript.get(map.id + "#" + object.script);
      if (found) {
        const fresh = found.filter((trainer) => !used.has(trainer.id));
        if (!fresh.length) continue;
        for (const trainer of fresh) used.add(trainer.id);
        npcs.push(trainerNpc(fresh, map.id, { oid, gfx: object.gfx, ...(marker?.hidden ? { later: true } : {}) }));
        continue;
      }
      // o rival aparece nas cenas da história: as lutas dele entram abaixo, pelos scripts do mapa
      if (object.gfx === "OBJ_EVENT_GFX_BLUE") continue;
      const shop = marker?.shop;
      npcs.push({
        kind: shop ? "loja" : "pessoa",
        className: label,
        name: label,
        ...where(map.id),
        oid,
        gfx: object.gfx,
        battles: [],
        ...(shop ? { shop } : {}),
        ...(marker?.hidden ? { later: true } : {}),
      });
    }
  }
  // quem luta numa cena da história (o rival, a Equipe Rocket de alguns lugares): fica no mapa da cena, sem marcador
  const scripted = new Map<string, { group: TrainerData[]; map: string }>();
  for (const trainer of all) {
    if (used.has(trainer.id)) continue;
    const location = trainer.locations.find((entry) => entry.via !== "rematch" && world.maps[entry.map]);
    if (!location) continue;
    const base = trainer.id.replace(STARTER_SUFFIX, "");
    const entry = scripted.get(base) ?? { group: [], map: location.map };
    entry.group.push(trainer);
    scripted.set(base, entry);
  }
  const STARTERS = ["BULBASAUR", "CHARMANDER", "SQUIRTLE"];
  for (const { group, map } of scripted.values()) {
    group.sort((a, b) => STARTERS.indexOf(STARTER_SUFFIX.exec(b.id)?.[1] ?? "") - STARTERS.indexOf(STARTER_SUFFIX.exec(a.id)?.[1] ?? ""));
    npcs.push(trainerNpc(group, map, /RIVAL|CHAMPION/.test(group[0]!.trainerClass) ? { gfx: "OBJ_EVENT_GFX_BLUE" } : {}));
  }
  return npcs.sort((a, b) => a.placeOrder - b.placeOrder || a.place.localeCompare(b.place) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.mapLabel.localeCompare(b.mapLabel));
}

/** O endereço do mapa com o marcador dele aberto (ou só o lugar, para quem luta numa cena). */
export const npcMapLink = (npc: Pick<Npc, "map" | "oid">) => "/mapa?local=" + encodeURIComponent(npc.map) + (npc.oid ? "&npc=" + encodeURIComponent(npc.oid) : "");
