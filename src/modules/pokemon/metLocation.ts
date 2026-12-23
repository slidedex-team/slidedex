import { readFileSync } from "node:fs";
import path from "node:path";
import type { SpriteVersionGroup } from "../../domain/games.js";
import { paths } from "../../shared/paths.js";
import { loadWorld, mapLabel, type World } from "../campaign/world.js";

/**
 * O lugar de encontro (MON_DATA_MET_LOCATION) é a MAPSEC, a região do mapa no map header (region_map_section do map.json),
 * não o mapa: o CreateBoxMon (pokemon.c:1817) e o ovo que choca (daycare.c:1668) gravam GetCurrentRegionMapSectionId, e o
 * Laboratório do Oak e a casa da Daisy são os dois MAPSEC_PALLET_TOWN. Os valores especiais continuam em texto: "Presente"
 * (METLOC_FATEFUL_ENCOUNTER), "Troca" (METLOC_IN_GAME_TRADE), os ovos ainda não chocados e as regiões dos encontros do chat.
 */
export const IN_GAME_TRADE = "Troca";

/** GetCurrentRegionMapSectionId: a MAPSEC do mapa onde o jogador está. */
export function currentMapsec(world: World, map: string): string {
  return world.maps[map]?.mapsec ?? "MAPSEC_NONE";
}

let byLabel: Map<string, string | null> | undefined;

/**
 * Leitura dos registros de antes, que guardavam o nome do mapa (mapLabel): o nome vira a MAPSEC do map header, sem mexer
 * no banco. Um nome de dois mapas em seções diferentes, ou que não é de mapa, fica como estava.
 */
export function metLocationOf(value: string): string {
  if (value.startsWith("MAPSEC_")) return value;
  if (!byLabel) {
    byLabel = new Map();
    for (const map of Object.values(loadWorld().maps)) {
      if (!map.mapsec) continue;
      const label = mapLabel(map.id);
      const seen = byLabel.get(label);
      byLabel.set(label, seen === undefined || seen === map.mapsec ? map.mapsec : null);
    }
  }
  return byLabel.get(value) ?? value;
}

interface Section {
  id: string;
  value: number;
  name: string;
}

let sections: Map<string, Section> | undefined;
function sectionOf(mapsec: string): Section | undefined {
  sections ??= readSections("region-map.json");
  return sections.get(mapsec);
}

let hoennSections: Map<string, Section> | undefined;
/** As seções do Emerald, que tem o nome das duas regiões. */
function hoennSectionOf(mapsec: string): Section | undefined {
  hoennSections ??= readSections("hoenn/screens/region.json");
  return hoennSections.get(mapsec);
}

/** O region.json do Emerald guarda as seções na ordem do jogo: a posição é o número dela. */
const readSections = (file: string) => new Map((JSON.parse(readFileSync(path.join(paths.generatedData, file), "utf8")) as { sections: (Omit<Section, "value"> & { value?: number })[] }).sections.map((entry, index) => [entry.id, { ...entry, value: entry.value ?? index }]));

/** KANTO_MAPSEC_START (region_map_sections.constants): as seções antes dela são de Hoenn e não têm nome no FireRed. */
const KANTO_MAPSEC_START = "MAPSEC_PALLET_TOWN";

/**
 * O lugar no memo do resumo (PokeSum_PrintTrainerMemo_Mon_HeldByOT): em Kanto e Sevii (MapSecIsInKantoOrSevii), o nome
 * da seção como o GetMapNameGeneric_ ("PALLET TOWN"); fora delas, null, que o memo escreve "uma troca".
 */
export function summaryMetPlace(value: string): string | null {
  const section = sectionOf(metLocationOf(value));
  const start = sectionOf(KANTO_MAPSEC_START)!.value;
  return section && section.value >= start && section.name ? section.name : null;
}

/** O byte do metLocation no jogo (region_map_sections.h): a MAPSEC, ou um dos METLOC_* para o que não é um lugar. */
const METLOC_SPECIAL_EGG = 0xfd;
const METLOC_IN_GAME_TRADE = 0xfe;
const METLOC_FATEFUL_ENCOUNTER = 0xff;

/**
 * O lugar de encontro em número, para o .pk3. O ovo da Day-Care nasce na de Four Island, a única de Kanto e Sevii que dá
 * ovo; o encontro do chat, que não tem lugar no jogo, sai como encontro do destino. Sete seções (as submarinas e as ilhas
 * de evento) têm um número no FRLG e outro no Emerald: vale o do jogo em que ele foi encontrado.
 */
export function metLocationNumber(value: string, game: SpriteVersionGroup = "firered-leafgreen"): number {
  if (value === IN_GAME_TRADE) return METLOC_IN_GAME_TRADE;
  if (value === "Ovo especial") return METLOC_SPECIAL_EGG;
  const mapsec = value === "Day-Care" ? "MAPSEC_FOUR_ISLAND" : metLocationOf(value);
  const section = game === "emerald" ? (hoennSectionOf(mapsec) ?? sectionOf(mapsec)) : (sectionOf(mapsec) ?? hoennSectionOf(mapsec));
  return section?.value ?? METLOC_FATEFUL_ENCOUNTER;
}

/** BufferMonTrainerMemo do Emerald: o nome de qualquer seção antes de MAPSEC_NONE, das duas regiões. */
export const emeraldMetPlace = (value: string): string | null => {
  const mapsec = metLocationOf(value);
  // GetMapNameHandleAquaHideout
  return mapsec === "MAPSEC_AQUA_HIDEOUT_OLD" ? "ESCONDERIJO" : hoennSectionOf(mapsec)?.name || sectionOf(mapsec)?.name || null;
};

/** "PALLET TOWN" -> "Pallet Town", "POKéMON TOWER" -> "Pokémon Tower", "S.S. ANNE" -> "S.S. Anne". */
function properCase(name: string): string {
  return name
    .toLowerCase()
    .split(" ")
    .map((word) => (/^(\w\.)+$/.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}

/** O lugar para as mensagens do chat e o site: o nome da seção com a capitalização normal; o que não é MAPSEC fica como está. */
export function metPlaceLabel(value: string): string {
  const mapsec = metLocationOf(value);
  if (!mapsec.startsWith("MAPSEC_")) return value;
  const name = sectionOf(mapsec)?.name || hoennSectionOf(mapsec)?.name;
  return name ? properCase(name) : value;
}
