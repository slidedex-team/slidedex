import type { SpeciesData } from "../../domain/gamedata.js";
import { emeraldDexData } from "../hoenn-render/dex.js";
import { hoennRegion, visibleSection } from "../hoenn-render/region.js";
import { NATIONAL_DEX_COUNT, type AreaContext, type DexFlags, type DexRow } from "./dex.js";

/** As regras da Pokédex do Emerald (pokedex.c e pokedex_area_screen.c): as listas, a busca e onde cada Pokémon aparece. */

/** HOENN_DEX_COUNT. */
export const HOENN_DEX_COUNT = 202;

export type EmeraldDexMode = "hoenn" | "national";
export type EmeraldDexOrder = "numerical" | "alphabetical" | "heaviest" | "lightest" | "tallest" | "smallest";
export const EMERALD_DEX_ORDERS: EmeraldDexOrder[] = ["numerical", "alphabetical", "heaviest", "lightest", "tallest", "smallest"];

type Species = (dex: number) => SpeciesData | undefined;

/** O número que a tela mostra: o de Hoenn no modo HOENN (NationalToHoennOrder), o nacional no NACIONAL. */
export const emeraldDexNumber = (dex: number, mode: EmeraldDexMode, species: Species): number => (mode === "hoenn" ? (species(dex)?.pokedex.hoenn ?? dex) : dex);

/** GetHoennPokedexCount. */
export function hoennCount(set: ReadonlySet<number>, species: Species): number {
  return [...set].filter((dex) => species(dex)?.pokedex.hoenn).length;
}

/**
 * CreatePokedexList: a numérica de Hoenn vai do 001 até o último visto e a nacional do primeiro ao último visto (os não
 * vistos ficam "----------"); a alfabética mostra os vistos, e as de peso e altura só os capturados.
 */
export function emeraldDexRows(mode: EmeraldDexMode, order: EmeraldDexOrder, flags: DexFlags, species: Species): DexRow[] {
  const national = mode === "national" && flags.national === true;
  const row = (dex: number): DexRow => ({ dex, seen: flags.seen.has(dex), caught: flags.caught.has(dex) });
  const inDex = (dex: number) => national || Boolean(species(dex)?.pokedex.hoenn);
  const { alphabetical, weight, height } = emeraldDexData().orders;
  const caught = (list: number[]) => list.filter((dex) => inDex(dex) && flags.caught.has(dex)).map(row);
  switch (order) {
    case "numerical": {
      const all = Array.from({ length: NATIONAL_DEX_COUNT }, (_, index) => index + 1).filter(inDex);
      if (!national) all.sort((a, b) => species(a)!.pokedex.hoenn! - species(b)!.pokedex.hoenn!);
      const rows = all.map(row);
      return rows.slice(national ? Math.max(0, rows.findIndex((entry) => entry.seen)) : 0, rows.findLastIndex((entry) => entry.seen) + 1);
    }
    case "alphabetical":
      return alphabetical.filter((dex) => inDex(dex) && flags.seen.has(dex)).map(row);
    case "heaviest":
      return caught([...weight].reverse());
    case "lightest":
      return caught(weight);
    case "tallest":
      return caught([...height].reverse());
    case "smallest":
      return caught(height);
  }
}

export interface EmeraldDexSearch {
  mode: EmeraldDexMode;
  order: EmeraldDexOrder;
  /** As letras do grupo ("ABC"). */
  letters?: string | undefined;
  /** A cor do corpo ("red"). */
  color?: string | undefined;
  types?: readonly string[] | undefined;
}

/** DoPokedexSearch: só os vistos; pelo tipo, só os capturados, com os dois tipos em qualquer ordem. */
export function searchEmeraldDex(search: EmeraldDexSearch, flags: DexFlags, species: Species): DexRow[] {
  const types = search.types ?? [];
  return emeraldDexRows(search.mode, search.order, flags, species).filter(({ dex, seen, caught }) => {
    const info = species(dex);
    if (!seen || !info) return false;
    if (search.letters && !search.letters.includes(info.displayName[0]!.toUpperCase())) return false;
    if (search.color && info.color !== search.color) return false;
    if (!types.length) return true;
    if (!caught) return false;
    return types.length === 1 ? info.types.some((type) => type === types[0]) : types.every((type) => info.types.some((other) => other === type)) && (types[0] !== types[1] || info.types.length === 1);
  });
}

/** sSpeciesHiddenFromAreaScreen (Wynaut, da Mirage Island) e sFeebasData (os tiles da Route 119). */
const HIDDEN = 360;
const FEEBAS = 349;
const FEEBAS_MAP = "MAP_ROUTE119";
/** sMovingRegionMapSections: as cavernas do Kyogre e do Groudon mudam de lugar e não aparecem. */
const MOVING = ["MAPSEC_MARINE_CAVE", "MAPSEC_UNDERWATER_MARINE_CAVE", "MAPSEC_TERRA_CAVE"];
/** sLandmarkData: os lugares que só aparecem depois de descobertos (FLAG_LANDMARK_*). */
const LANDMARKS = ["SKY_PILLAR", "SEAFLOOR_CAVERN", "ALTERING_CAVE", "MIRAGE_TOWER", "DESERT_UNDERPASS", "ARTISAN_CAVE"];

/** FindMapsWithMon: as cidades e rotas que acendem no mapa e os lugares especiais marcados com o círculo. */
export function emeraldSpeciesAreas(dex: number, context: AreaContext): { sections: string[]; markers: string[] } {
  const { towns, dungeons, special } = hoennRegion().groups;
  const mapsec = (map: string) => context.maps[map]?.mapsec ?? "MAPSEC_NONE";
  if (context.roamer?.species === dex) return { sections: context.roamer.active ? [visibleSection(mapsec(context.roamer.map))] : [], markers: [] };
  if (dex === HIDDEN) return { sections: [], markers: [] };
  const has = (map: string) => (dex === FEEBAS && map === FEEBAS_MAP) || Object.values(context.maps[map]?.encounters ?? {}).some((table) => table?.mons.some((mon) => context.dexOf(mon.species) === dex));
  const hidden = (id: string) => id === "MAPSEC_NONE" || MOVING.includes(id) || LANDMARKS.some((place) => id === "MAPSEC_" + place && !context.flags.includes("FLAG_LANDMARK_" + place));
  return {
    sections: [...new Set(towns.filter(has).map((map) => visibleSection(mapsec(map))))],
    markers: [...new Set([...dungeons, ...special].filter(has).map(mapsec))].filter((id) => !hidden(id)),
  };
}

export interface DexOption<T> {
  value: T;
  title: string;
  description: string;
}

const option = <T>(value: T, title: string, description = ""): DexOption<T> => ({ value, title, description });

/** Os textos da busca (strings.c), na ordem das listas do jogo. */
export const EMERALD_DEX_SEARCH = {
  search: "Busca POKéMON pelos parâmetros escolhidos.",
  shift: "Troca a lista da POKéDEX.",
  fields: {
    name: "Lista pela primeira letra do nome.\nSó POKéMON vistos.",
    color: "Lista pela cor do corpo.\nSó POKéMON vistos.",
    type1: "Lista pelo tipo.\nSó POKéMON capturados.",
    type2: "Lista pelo tipo.\nSó POKéMON capturados.",
    order: "Escolhe a ordem da lista da POKéDEX.",
    mode: "Escolhe o modo da POKéDEX.",
    ok: "Faz a busca ou a troca.",
  },
  searching: "Buscando…\nAguarde.",
  completed: "Busca concluída.",
  notFound: "Nenhum POKéMON encontrado.",
  names: [option(undefined, "NÃO ESPECIFICAR"), ...["ABC", "DEF", "GHI", "JKL", "MNO", "PQR", "STU", "VWX", "YZ"].map((letters) => option(letters, letters))],
  colors: [
    option(undefined, "NÃO ESPECIFICAR"),
    ...Object.entries({ red: "VERMELHO", blue: "AZUL", yellow: "AMARELO", green: "VERDE", black: "PRETO", brown: "MARROM", purple: "ROXO", gray: "CINZA", white: "BRANCO", pink: "ROSA" }).map(([color, title]) => option(color, title)),
  ],
  types: [
    option(undefined, "NENHUM"),
    ...Object.entries({ normal: "NORMAL", fighting: "LUTADOR", flying: "VOADOR", poison: "VENENOSO", ground: "TERRESTRE", rock: "PEDRA", bug: "INSETO", ghost: "FANTASMA", steel: "AÇO", fire: "FOGO", water: "ÁGUA", grass: "PLANTA", electric: "ELÉTRICO", psychic: "PSÍQUICO", ice: "GELO", dragon: "DRAGÃO", dark: "SOMBRIO" }).map(([type, title]) => option(type, title)),
  ],
  orders: [
    option<EmeraldDexOrder>("numerical", "ORDEM NUMÉRICA", "Os POKéMON aparecem na ordem do número."),
    option<EmeraldDexOrder>("alphabetical", "ORDEM DE A A Z", "Os POKéMON vistos e capturados em ordem alfabética."),
    option<EmeraldDexOrder>("heaviest", "MAIS PESADOS", "Os POKéMON capturados, do mais pesado ao mais leve."),
    option<EmeraldDexOrder>("lightest", "MAIS LEVES", "Os POKéMON capturados, do mais leve ao mais pesado."),
    option<EmeraldDexOrder>("tallest", "MAIS ALTOS", "Os POKéMON capturados, do mais alto ao mais baixo."),
    option<EmeraldDexOrder>("smallest", "MAIS BAIXOS", "Os POKéMON capturados, do mais baixo ao mais alto."),
  ],
  modes: [option<EmeraldDexMode>("hoenn", "POKéDEX DE HOENN", "A POKéDEX da região de HOENN."), option<EmeraldDexMode>("national", "POKéDEX NACIONAL", "A POKéDEX da edição nacional.")],
} as const;
