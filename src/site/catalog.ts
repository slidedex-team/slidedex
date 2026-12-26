import { readFileSync } from "node:fs";
import path from "node:path";
import type { AbilityData, ItemData, MoveData, SpeciesData, VersionLearnset } from "../domain/gamedata.js";
import { GameData } from "../modules/gamedata/GameData.js";
import { Translations } from "../modules/i18n/Translations.js";
import { loadWorld, mapLabel, type World } from "../modules/campaign/world.js";
import { editionDetails } from "../modules/campaign/editionDetails.js";
import { HOENN_ROAMER_LEVEL, HOENN_ROAMER_LOCATIONS } from "../modules/campaign/roamer.js";
import type { CampaignState } from "../modules/campaign/state.js";
import { baseEdition, EDITIONS, editionsOf, versionGroupOf, type EditionId, type RegionId } from "../domain/games.js";
import { withEdition } from "../modules/campaign/edition.js";
import { paths } from "../shared/paths.js";
import { EGG_HATCH_LEVEL } from "../domain/pokemon/egg.js";
import { TYPE_ICONS } from "./catalogData.js";
import { ROAMER_MAPS, scriptMons, type ScriptMon } from "./scriptSources.js";
import { beginning } from "./story.js";

/** Os ícones de tipo do bot (emojis do app no Discord), para o site usar os mesmos. */
function loadTypeIcons(): void {
  try {
    const manifest = JSON.parse(readFileSync(path.join(paths.generatedData, "emojis.json"), "utf8")) as { types?: Record<string, string> };
    for (const [type, emoji] of Object.entries(manifest.types ?? {})) {
      const id = /:(\d+)>$/.exec(emoji)?.[1];
      if (id) TYPE_ICONS[type as keyof typeof TYPE_ICONS] = id;
    }
  } catch {
    // sem o manifesto de emojis, as etiquetas de tipo continuam em texto
  }
}

/** Um jeito de conseguir um Pokémon ou item no trecho jogável do bot (Pallet Town até Vermilion City). */
export interface Source {
  map: string;
  label: string;
  detail: string;
}

/** Um Pokémon que um script dá naquele mapa (scriptMons): presente, compra, prêmio, ovo, encontro único, troca ou o cão que vaga. */
export interface MapScriptMon {
  species: SpeciesData;
  detail: string;
}

export interface Learner {
  species: SpeciesData;
  how: string;
}

type EncounterKind = keyof NonNullable<World["maps"][string]["encounters"]>;

/**
 * As faixas de cada tabela (src/wild_encounter.c do pokefirered): mato e água; a pesca divide uma tabela só entre as três
 * varas (2 da Old Rod, 3 da Good Rod e 5 da Super Rod); e o Rock Smash usa as mesmas chances da água.
 */
const ENCOUNTER_SLOTS: { method: string; table: EncounterKind; first: number; rates: number[] }[] = [
  { method: "land", table: "land", first: 0, rates: [20, 20, 10, 10, 10, 10, 5, 5, 4, 4, 1, 1] },
  { method: "water", table: "water", first: 0, rates: [60, 30, 5, 4, 1] },
  { method: "old-rod", table: "fishing", first: 0, rates: [70, 30] },
  { method: "good-rod", table: "fishing", first: 2, rates: [60, 20, 20] },
  { method: "super-rod", table: "fishing", first: 5, rates: [40, 40, 15, 4, 1] },
  { method: "rock-smash", table: "rockSmash", first: 0, rates: [60, 30, 5, 4, 1] },
];

const METHOD_DETAILS: Record<string, string> = {
  water: "Na água, com Surf",
  "old-rod": "Pescando com a Old Rod",
  "good-rod": "Pescando com a Good Rod",
  "super-rod": "Pescando com a Super Rod",
  "rock-smash": "Quebrando rochas com Rock Smash",
};

export interface EncounterRow {
  species: SpeciesData;
  min: number;
  max: number;
  chance: number;
}

export interface Catalog {
  data: GameData;
  t: Translations;
  world: World;
  /** O jogo da região: o FireRed em Kanto e o Emerald em Hoenn. */
  game: ReturnType<typeof versionGroupOf>;
  /** O save de quem acabou de começar (o mapa de quem ainda não tem jogo). */
  start: CampaignState;
  species: SpeciesData[];
  moves: MoveData[];
  items: ItemData[];
  speciesBySlug: Map<string, SpeciesData>;
  moveByName: Map<string, MoveData>;
  itemByName: Map<string, ItemData>;
  abilityByName: Map<string, AbilityData>;
  itemByConstant: Map<string, ItemData>;
  speciesSources: Map<number, Source[]>;
  /** Os mesmos em todas as versões da região: o que não vale em todas diz em qual vale. */
  versionSources: Map<number, Source[]>;
  /** Os Pokémon dos scripts por mapa nas outras versões da região, se os scripts mudam. */
  versionScriptMons: Map<EditionId, Map<string, MapScriptMon[]>>;
  /** Os Pokémon dos scripts por mapa (os mesmos de speciesSources, vistos pelo mapa). */
  mapScriptMons: Map<string, MapScriptMon[]>;
  itemSources: Map<string, Source[]>;
  learners: Map<string, Learner[]>;
  machineMove: Map<string, string>;
  /** O que cada Poké Mart vende, pela lista do pokemart (o 2º andar da Celadon Dept. Store tem duas: itens e TMs). */
  martItems: Map<string, ItemData[]>;
  /** Os selvagens de um mapa na versão pedida (sem ela, na de base da região). */
  encounters(mapId: string, edition?: EditionId): { method: string; rate: number; rows: EncounterRow[] }[];
  learnset(species: SpeciesData): VersionLearnset | undefined;
  spriteSlug(species: SpeciesData): string | undefined;
  itemIcon(item: ItemData): string | undefined;
  speciesConst(constant: string): SpeciesData | undefined;
}

interface SpriteManifestLite {
  pokemon: { dex: number; slug: string }[];
}

interface BagManifestLite {
  versionGroups: Record<string, { icons: Record<string, string> }>;
}

/** Nome do mapa pelo prefixo do script (PalletTown_ProfessorOaksLab_EventScript_X -> MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB). */
export function mapOfScript(world: World, label: string): string | undefined {
  const prefix = label.split(/_EventScript_|_Text_|_Items$/)[0];
  return Object.values(world.maps).find((map) => map.name === prefix)?.id;
}

/** Os mapas com alguém ou algo que chega a um script comum a vários lugares (os Kecleon invisíveis das rotas de Hoenn). */
function mapsReaching(world: World, label: string): string[] {
  const { scripts } = world.scripts;
  const reaches = (name: string, seen: Set<string>): boolean => {
    if (name === label) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    return (scripts[name] ?? []).some((command) => command.slice(1).some((arg) => scripts[arg] && reaches(arg, seen)));
  };
  return Object.values(world.maps).flatMap((map) => map.objects.filter((object) => object.script && reaches(object.script, new Set())).map(() => map.id));
}

const ROAMING = "Vagando pelas rotas de Hoenn, nível " + HOENN_ROAMER_LEVEL;

/** Os Pokémon do Emerald que não saem de um givemon nem de uma tabela: os da mala do Birch, a Latias ou o Latios da TV e o Feebas. */
const HOENN_SPECIALS: { species: string; map: string; label?: string; detail: string; maps?: readonly string[]; /** em Ruby e Sapphire, é a versão que decide */ roamer?: true }[] = [
  ...["TREECKO", "TORCHIC", "MUDKIP"].map((name) => ({ species: "SPECIES_" + name, map: "MAP_ROUTE101", detail: "Presente, nível 5: escolha um entre Mudkip, Torchic e Treecko" })),
  ...[["LATIAS", "vermelho"], ["LATIOS", "azul"]].map(([name, color]) => ({ species: "SPECIES_" + name, map: HOENN_ROAMER_LOCATIONS[0]![0]!, label: "Rotas de Hoenn", detail: ROAMING + ", só se a cor da notícia na TV foi " + color, maps: HOENN_ROAMER_LOCATIONS.map((row) => row[0]!), roamer: true as const })),
  { species: "SPECIES_FEEBAS", map: "MAP_ROUTE119", detail: "Pescando em 6 pontos da água, que mudam com a moda de Dewford, níveis 20 a 25, 50% de chance" },
];

/** "MS. NIDO" -> "Ms. Nido": os nomes do jogo em caixa alta com a capitalização normal do glossário. */
const properCase = (text: string) => text.toLowerCase().replace(/(^|[\s.])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase());

const listPt = (names: string[]) => (names.length > 1 ? names.slice(0, -1).join(", ") + " e " + names[names.length - 1] : (names[0] ?? ""));

/** Como se consegue o Pokémon de um script, em uma linha (o começo escolhe o ícone em catalogData). */
function scriptMonDetail(mon: ScriptMon, speciesName: (constant: string) => string, itemName: (constant: string) => string): string {
  const level = mon.level === null ? "" : ", nível " + mon.level;
  switch (mon.kind) {
    case "purchase":
      return "Comprado por ₽" + mon.price!.toLocaleString("pt-BR") + level;
    case "prize":
      return "Prêmio do Game Corner por " + mon.price!.toLocaleString("pt-BR") + " fichas" + level;
    case "egg":
      return "Ovo de presente, que choca no nível " + EGG_HATCH_LEVEL;
    case "static":
      return "Encontro único" + level;
    case "trade":
      return "Troca com " + properCase(mon.trade!.ot) + ": dê um " + speciesName(mon.trade!.wanted) + " e receba " + properCase(mon.trade!.nickname) + ", no nível do Pokémon que você der";
    default:
      if (mon.exchange) return "Presente em troca do " + itemName(mon.exchange) + level;
      return "Presente" + level + (mon.choices ? ": escolha um entre " + listPt(mon.choices.map(speciesName).sort((a, b) => a.localeCompare(b))) : "");
  }
}

/** O item está na tabela do jogo (o scraper só dá o texto de FRLG a quem está no items.json do pokefirered): o Magma Emblem e o Old Sea Map são só do Emerald. */
const inGame = (item: ItemData, game: Catalog["game"]) => Boolean(item.flavorText[game]);

/** base: o catálogo de Kanto, para Hoenn dividir com ele os dados iguais nos dois jogos. */
export async function loadCatalog(region: RegionId = "kanto", base?: Catalog): Promise<Catalog> {
  const [data, t] = base ? [base.data, base.t] : await Promise.all([GameData.load(), Translations.load()]);
  const world = loadWorld(region);
  const game = versionGroupOf(region);
  const start = await beginning(world);
  const species = [...data.allSpecies].sort((a, b) => a.dex - b.dex);
  const moves = [...data.allMoves].sort((a, b) => a.displayName.localeCompare(b.displayName));
  const items = data.allItems.filter((item) => inGame(item, game)).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const speciesBySlug = new Map(species.map((entry) => [entry.name, entry]));
  const moveByName = new Map(moves.map((entry) => [entry.name, entry]));
  const itemByName = new Map(items.map((entry) => [entry.name, entry]));
  const itemByConstant = new Map(items.map((entry) => [entry.constant, entry]));
  const abilityByName = new Map(data.allAbilities.map((entry) => [entry.name, entry]));
  const sprites = JSON.parse(readFileSync(paths.spriteManifest, "utf8")) as SpriteManifestLite;
  const slugs = new Map(sprites.pokemon.map((entry) => [entry.dex, entry.slug]));
  const bag = JSON.parse(readFileSync(path.join(paths.generatedData, "bag-assets.json"), "utf8")) as BagManifestLite;
  const icons = { ...bag.versionGroups["emerald"]?.icons, ...bag.versionGroups["firered-leafgreen"]?.icons };
  loadTypeIcons();

  const machineMove = new Map<string, string>();
  for (const machine of data.machines(game)) machineMove.set(machine.item, machine.move);

  const speciesConst = (constant: string) => data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));

  const editions = editionsOf(region);
  const worldOf = new Map(editions.map((edition) => [edition, withEdition(world, edition)]));
  const encounterCache = new Map<string, ReturnType<Catalog["encounters"]>>();
  const encounters = (mapId: string, edition: EditionId = baseEdition(region)) => {
    const map = worldOf.get(edition)?.maps[mapId];
    // o mapa igual ao da versão de base é o mesmo objeto: uma lista só
    const key = (map === world.maps[mapId] ? "" : edition + ":") + mapId;
    const cached = encounterCache.get(key);
    if (cached) return cached;
    const result: ReturnType<Catalog["encounters"]> = [];
    for (const { method, table: kind, first, rates } of ENCOUNTER_SLOTS) {
      const table = map?.encounters?.[kind];
      if (!table) continue;
      const rows = new Map<number, EncounterRow>();
      table.mons.slice(first, first + rates.length).forEach((mon, index) => {
        const entry = speciesConst(mon.species);
        if (!entry) return;
        const row = rows.get(entry.dex) ?? { species: entry, min: mon.min, max: mon.max, chance: 0 };
        row.min = Math.min(row.min, mon.min);
        row.max = Math.max(row.max, mon.max);
        row.chance += rates[index] ?? 0;
        rows.set(entry.dex, row);
      });
      result.push({ method, rate: table.rate, rows: [...rows.values()].sort((a, b) => b.chance - a.chance || a.species.dex - b.species.dex) });
    }
    encounterCache.set(key, result);
    return result;
  };

  /** Onde está cada Pokémon nas versões pedidas: por espécie e, os dos scripts, por mapa. */
  const collect = (list: readonly EditionId[]) => {
    const bySpecies = new Map<number, Source[]>();
    const addSpecies = (dex: number, source: Source) => bySpecies.set(dex, [...(bySpecies.get(dex) ?? []), source]);
    /** Um jeito que não vale em todas as versões diz em quais vale. */
    const tagged = (detail: string, has: ReadonlySet<EditionId>) => (has.size === list.length ? detail : detail + " · " + list.filter((edition) => has.has(edition)).map((edition) => EDITIONS[edition].label).join(" e "));
    for (const map of Object.values(world.maps)) {
      const ways = new Map<string, { dex: number; detail: string; has: Set<EditionId> }>();
      for (const edition of list) {
        for (const table of encounters(map.id, edition)) {
          for (const row of table.rows) {
            const levels = row.min === row.max ? "nível " + row.min : "níveis " + row.min + " a " + row.max;
            const detail = (table.method === "land" ? (map.type === "MAP_TYPE_UNDERGROUND" ? "Na caverna" : "No mato") : METHOD_DETAILS[table.method]) + ", " + levels + ", " + row.chance + "% de chance";
            const way = ways.get(row.species.dex + detail) ?? { dex: row.species.dex, detail, has: new Set<EditionId>() };
            way.has.add(edition);
            ways.set(row.species.dex + detail, way);
          }
        }
      }
      for (const { dex, detail, has } of ways.values()) addSpecies(dex, { map: map.id, label: mapLabel(map.id), detail: tagged(detail, has) });
    }
    const scripted = new Map<string, { dex: number; source: Source; count: number; maps: readonly string[]; has?: Set<EditionId>; varies?: boolean }>();
    // em Hoenn os presentes são os do Emerald nas três versões, e as trocas são de cada uma
    const base = baseEdition(region);
    const scriptEditions = region === "kanto" ? list : [...new Set([base, ...list])];
    for (const [mon, edition] of scriptEditions.flatMap((edition) => scriptMons(worldOf.get(edition)!.scripts, edition).map((mon) => [mon, edition] as const))) {
      const varies = region === "kanto" || mon.kind === "trade";
      if (!varies && edition !== base) continue;
      const entry = speciesConst(mon.species);
      // o InitRoamer do Emerald solta a Latias ou o Latios (HOENN_SPECIALS), e não os cães
      if (region === "hoenn" && mon.kind === "roamer") continue;
      const map = mapOfScript(world, mon.script);
      if (entry && !map && region === "hoenn") {
        for (const place of mapsReaching(world, mon.script)) {
          const source = { map: place, label: mapLabel(place), detail: scriptMonDetail(mon, speciesName, (constant) => constant) };
          const key = entry.dex + "|" + source.map + "|" + source.detail;
          const seen = scripted.get(key);
          if (seen) seen.count++;
          else scripted.set(key, { dex: entry.dex, source, count: 1, maps: [place] });
        }
      }
      if (!entry || !map) continue;
      const source =
        mon.kind === "roamer"
          ? { map: ROAMER_MAPS[0]!, label: "Rotas de Kanto", detail: "Vagando pelas rotas de Kanto, nível " + mon.level + ", só se o inicial foi o " + speciesName(mon.starter!) }
          : { map, label: mapLabel(map), detail: scriptMonDetail(mon, speciesName, (constant) => itemByConstant.get(constant)?.displayName ?? constant) };
      const key = entry.dex + "|" + source.map + "|" + source.detail;
      const seen = scripted.get(key);
      if (!seen) scripted.set(key, { dex: entry.dex, source, count: 1, maps: mon.kind === "roamer" ? ROAMER_MAPS : [map], has: new Set([edition]), varies });
      else if (seen.has && !seen.has.has(edition)) seen.has.add(edition);
      else if (!seen.has || seen.has.size === 1) seen.count++;
    }
    for (const special of region === "hoenn" ? HOENN_SPECIALS : []) {
      const entry = speciesConst(special.species)!;
      if (special.roamer && list.length > 1) {
        const free = list.filter((edition) => editionDetails(edition)?.roamer === special.species).map((edition) => EDITIONS[edition].label);
        addSpecies(entry.dex, { map: special.map, label: special.label!, detail: special.detail + " · Emerald" });
        if (free.length) addSpecies(entry.dex, { map: special.map, label: special.label!, detail: ROAMING + " · " + free.join(" e ") });
        continue;
      }
      scripted.set(entry.dex + "|" + special.map, { dex: entry.dex, source: { map: special.map, label: special.label ?? mapLabel(special.map), detail: special.detail }, count: 1, maps: special.maps ?? [special.map] });
    }
    const byMap = new Map<string, MapScriptMon[]>();
    for (const { dex, source: found, count, maps, has, varies } of scripted.values()) {
      const source = has && varies ? { ...found, detail: tagged(found.detail, has) } : found;
      const shown = count > 1 ? { ...source, detail: source.detail + " (são " + count + " no mapa)" } : source;
      addSpecies(dex, shown);
      // o cão que vaga aparece em todas as rotas por onde ele passa (sRoamerLocations)
      for (const map of maps) byMap.set(map, [...(byMap.get(map) ?? []), { species: data.species(dex)!, detail: shown.detail }]);
    }
    return { bySpecies, byMap };
  };
  const speciesName = (constant: string) => speciesConst(constant)?.displayName ?? constant;
  const { bySpecies: speciesSources, byMap: mapScriptMons } = collect([baseEdition(region)]);
  const { bySpecies: versionSources } = collect(editions);
  const versionScriptMons = new Map((region === "kanto" ? editions : []).filter((edition) => edition !== baseEdition(region)).map((edition) => [edition, collect([edition]).byMap]));

  const itemSources = new Map<string, Source[]>();
  const martItems = new Map<string, ItemData[]>();
  const addItem = (name: string, source: Source) => {
    const list = itemSources.get(name) ?? [];
    if (!list.some((entry) => entry.map === source.map && entry.detail === source.detail)) list.push(source);
    itemSources.set(name, list);
  };
  for (const [label, commands] of Object.entries(world.scripts.scripts)) {
    const map = mapOfScript(world, label);
    if (!map) continue;
    for (const [command, ...args] of commands) {
      const constant = args.find((arg) => arg.startsWith("ITEM_"));
      if (command === "pokemart" && args[0]) {
        const list = (world.scripts.scripts[args[0]] ?? []).map((row) => row[1]).filter((value): value is string => Boolean(value) && value !== "ITEM_NONE").map((value) => itemByConstant.get(value)).filter((value): value is ItemData => Boolean(value));
        martItems.set(args[0], list);
        for (const item of list) addItem(item.name, { map, label: mapLabel(map), detail: "À venda por ₽" + item.price });
      }
      if (!constant) continue;
      const item = itemByConstant.get(constant);
      if (!item) continue;
      if (command === "finditem") addItem(item.name, { map, label: mapLabel(map), detail: "Encontrado numa Poké Ball no chão" });
      if (command === "giveitem" || command === "giveitem_msg" || command === "additem") addItem(item.name, { map, label: mapLabel(map), detail: "Ganho de presente durante a história" });
    }
  }

  const learnsetOf = (entry: SpeciesData) => data.learnset(entry.name, game) ?? data.learnset(entry.name, "emerald");
  const learners = new Map<string, Learner[]>();
  const addLearner = (move: string, learner: Learner) => learners.set(move, [...(learners.get(move) ?? []), learner]);
  for (const entry of species) {
    const set = learnsetOf(entry);
    if (!set) continue;
    const levels = new Map<string, number[]>();
    for (const row of set.levelUp) levels.set(row.move, [...(levels.get(row.move) ?? []), row.level]);
    for (const [move, list] of levels) addLearner(move, { species: entry, how: list.map((level) => (level <= 1 ? "Início" : "Nv. " + level)).join(", ") });
    const machineOf = new Map([...machineMove].map(([item, move]) => [move, item]));
    for (const move of set.machine) addLearner(move, { species: entry, how: (machineOf.get(move) ?? "TM").toUpperCase() });
    for (const move of set.tutor) addLearner(move, { species: entry, how: "Tutor" });
    for (const move of set.egg) addLearner(move, { species: entry, how: "Ovo" });
  }

  return {
    data,
    t,
    world,
    game,
    start,
    species,
    moves,
    items,
    speciesBySlug,
    moveByName,
    itemByName,
    abilityByName,
    itemByConstant,
    speciesSources,
    versionSources,
    mapScriptMons,
    versionScriptMons,
    itemSources,
    learners,
    machineMove,
    martItems,
    encounters,
    learnset: learnsetOf,
    spriteSlug: (entry) => slugs.get(entry.dex),
    itemIcon: (item) => {
      if (icons[item.name]) return icons[item.name];
      const move = machineMove.get(item.name);
      const type = move ? moveByName.get(move)?.type : undefined;
      return type ? "assets/bag/firered-leafgreen/icons/tm_hm--" + type + "_tm_hm.png" : undefined;
    },
    speciesConst,
  };
}
