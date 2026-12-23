import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../shared/paths.js";
import type { SpeciesData } from "./gamedata.js";
import type { TrainerData, TrainerMonData } from "./trainers/types.js";
import type { TranslationFile } from "./translations.js";

/**
 * O Collector Belial, da ROM hack "Satanic Lavender Town" (7G06, 2012). Tudo vem da ROM por tools/scraper/belial e entra
 * por cima dos dados de Kanto sem aparecer em nenhuma lista: nem na Pokédex, nem nos treinadores, nem nos mapas do site.
 */

/** O Marowak fantasma da hack: um número fora da Pokédex Nacional, só para a batalha. */
export const MAROGHOST_DEX = 10105;
export const BELIAL_TRAINER = "TRAINER_COLLECTOR_BELIAL";
export const BELIAL_CAVE = "MAP_SLIDEDEX_BELIAL_CAVE";
export const BELIAL_PIC = "collector-belial";
export const BELIAL_GFX = "OBJ_EVENT_GFX_SLIDEDEX_BELIAL";

export interface BelialMap {
  width: number;
  height: number;
  below: string;
  above: string;
  border: { width: number; height: number; below: string; above: string };
  cells: number[];
}

interface Spot {
  x: number;
  y: number;
}

interface Metatile {
  below: string;
  above: string;
  cell: number;
}

export interface BelialData {
  credit: string;
  /** Lavender Town com a parede de pedra a leste do Poké Mart, que esconde o caminho: passage é o bloco da parede por onde se entra. */
  lavender: BelialMap & { warp: Spot & { elevation: number }; passage: Spot; wall: Metatile; rocks: Metatile };
  cave: BelialMap & {
    entrance: Spot & { elevation: number };
    exit: Spot & { elevation: number };
    belial: Spot & { elevation: number; sight: number };
    sign: Spot;
    allowCycling: boolean;
    allowEscaping: boolean;
    allowRunning: boolean;
  };
  species: SpeciesData;
  picCoords: { front: number; back: number; elevation: number };
  front: { file: string; size: number; yOffset: number };
  /** O que aparece para quem perde. */
  scene: { gif: string; png: string; ms: number };
  trainer: { nameHash: number; party: TrainerMonData[] };
}

let data: BelialData | undefined;
let lines: TranslationFile | undefined;

export function belialData(): BelialData {
  return (data ??= JSON.parse(readFileSync(path.join(paths.generatedData, "belial.json"), "utf8")) as BelialData);
}

/** As falas da hack (en, como estão na ROM) e em português; o latim fica como o autor escreveu. */
export function belialTexts(): TranslationFile {
  return (lines ??= JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "belial.json"), "utf8")) as TranslationFile);
}

export function belialTrainer(): TrainerData {
  const { trainer } = belialData();
  return {
    id: BELIAL_TRAINER,
    index: 131,
    trainerClass: "TRAINER_CLASS_COLLECTOR",
    className: "COLLECTOR",
    name: "BELIAL",
    displayName: "Belial",
    gender: "male",
    encounterMusic: "TRAINER_ENCOUNTER_MUSIC_ELITE_FOUR",
    pic: "TRAINER_PIC_COLLECTOR",
    picFile: BELIAL_PIC,
    // o quarto item da ROM é o TM62, que a IA não sabe usar
    items: ["full-restore", "full-restore", "full-restore"],
    aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"],
    doubleBattle: true,
    partyType: "ItemCustomMoves",
    party: trainer.party,
    nameHash: trainer.nameHash,
    baseMoney: 15,
    locations: [],
    texts: { intro: "SlideDex_Text_BelialIntro", defeat: "SlideDex_Text_BelialDefeat", postBattle: "SlideDex_Text_BelialPostBattle" },
  };
}
