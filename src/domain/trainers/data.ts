import { BELIAL_TRAINER, belialTexts, belialTrainer } from "../belial.js";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import { EDITIONS, versionGroupOf, type EditionId } from "../games.js";
import type { TranslationFile } from "../translations.js";
import { namingTeam, rubySapphireName, withRubySapphire } from "./rubySapphire.js";
import type { GymData, LeagueMemberData, TrainerData, TrainerSet, TrainersFile, TrainerTextRefs, VersionTrainers } from "./types.js";

export const TRAINERS_DATA_FILE = path.join(paths.gen3Data, "trainers.json");

export type TrainerTextKind = keyof TrainerTextRefs;

/** Chave de tradução de um texto de treinador em data/translations/<locale>/trainers.json. */
export function trainerTextKey(versionGroup: TrainerSet, label: string): string {
  return `${versionGroup}.${label}`;
}

/** Chave de tradução do nome de uma classe de treinador. */
export function trainerClassKey(versionGroup: TrainerSet, trainerClass: string): string {
  return `${versionGroup}.${trainerClass}`;
}

/** Dados de treinadores (data/generated/gen3/trainers.json) com índices por id e por mapa. */
export class TrainerCatalog {
  private readonly byId = new Map<TrainerSet, Map<string, TrainerData>>();
  private readonly byMap = new Map<TrainerSet, Map<string, TrainerData[]>>();

  constructor(
    readonly file: TrainersFile,
    readonly translations: TranslationFile = {},
  ) {
    for (const [versionGroup, version] of Object.entries(file.versionGroups) as [TrainerSet, VersionTrainers][]) {
      this.byId.set(versionGroup, new Map(version.trainers.map((trainer) => [trainer.id, trainer])));
      const maps = new Map<string, TrainerData[]>();
      for (const trainer of version.trainers) {
        for (const map of new Set(trainer.locations.filter((entry) => entry.via !== "rematch").map((entry) => entry.map))) {
          maps.set(map, [...(maps.get(map) ?? []), trainer]);
        }
      }
      this.byMap.set(versionGroup, maps);
    }
    // o Belial só é achado pelo id, na batalha dele: não entra nas listas de treinadores
    this.byId.get("firered-leafgreen")?.set(BELIAL_TRAINER, belialTrainer());
  }

  version(versionGroup: TrainerSet): VersionTrainers {
    return this.file.versionGroups[versionGroup];
  }

  trainer(versionGroup: TrainerSet, id: string): TrainerData | undefined {
    return this.byId.get(versionGroup)?.get(id);
  }

  requireTrainer(versionGroup: TrainerSet, id: string): TrainerData {
    const trainer = this.trainer(versionGroup, id);
    if (!trainer) throw new Error(`Treinador ${id} não existe em ${versionGroup}.`);
    return trainer;
  }

  /** Treinadores que aparecem no mapa (MAP_*), sem contar as variantes de revanche. */
  trainersOnMap(versionGroup: TrainerSet, map: string): TrainerData[] {
    return this.byMap.get(versionGroup)?.get(map) ?? [];
  }

  gyms(versionGroup: TrainerSet): GymData[] {
    return this.version(versionGroup).gyms;
  }

  league(versionGroup: TrainerSet): LeagueMemberData[] {
    return this.version(versionGroup).league;
  }

  /**
   * O treinador na versão do save: em Ruby e Sapphire, o do cartucho; sem ele, o do Emerald. O nome pode vir de um script do
   * Emerald ou do pokeruby, e o mapa desfaz os nomes iguais que são batalhas diferentes.
   */
  trainerIn(edition: EditionId, id: string, map?: string): TrainerData | undefined {
    if (edition === "ruby" || edition === "sapphire") {
      const name = rubySapphireName(id, this.version("ruby-sapphire").symbols?.[edition] ?? {}, map);
      const own = name && this.trainer("ruby-sapphire", name);
      if (own) return own;
    }
    return this.trainer(versionGroupOf(EDITIONS[edition].region), id);
  }

  /** O conjunto de onde o treinador veio: numa batalha do Emerald ele pode ser de Ruby e Sapphire. */
  setOf(versionGroup: TrainerSet, trainer: TrainerData): TrainerSet {
    return this.trainer("ruby-sapphire", trainer.id) === trainer ? "ruby-sapphire" : versionGroup;
  }

  /** Texto do treinador: a tradução quando existe, senão o inglês do jogo. */
  text(versionGroup: TrainerSet, trainer: TrainerData, kind: TrainerTextKind, locale: "en" | "pt" = "pt"): string | undefined {
    const label = trainer.texts[kind];
    if (!label) return undefined;
    if (trainer.id === BELIAL_TRAINER) return belialTexts()[label]?.[locale];
    const set = this.setOf(versionGroup, trainer);
    const en = this.version(set).texts[label];
    const translated = locale === "pt" ? this.translations[trainerTextKey(set, label)] : undefined;
    const text = translated && translated.en === en ? translated.pt : en;
    return text && set === "ruby-sapphire" ? namingTeam(text, trainer) : text;
  }

  /** Nome da classe ("Leader" -> "Líder" quando traduzido). */
  className(versionGroup: TrainerSet, trainer: TrainerData, locale: "en" | "pt" = "pt"): string {
    const set = this.setOf(versionGroup, trainer);
    const trainerClass = this.version(set).classes[trainer.trainerClass];
    const en = trainerClass?.displayName ?? trainer.className;
    if (locale === "en") return en;
    const translated = this.translations[trainerClassKey(set, trainer.trainerClass)];
    return translated && translated.en === en ? translated.pt : en;
  }
}

export async function loadTrainersFile(file = TRAINERS_DATA_FILE): Promise<TrainersFile> {
  const parsed = JSON.parse(await readFile(file, "utf8")) as TrainersFile;
  if (parsed.schemaVersion !== 1) throw new Error(`${file}: schemaVersion ${parsed.schemaVersion} não suportado.`);
  return parsed;
}

export async function loadTrainerTranslations(locale = "pt-BR"): Promise<TranslationFile> {
  try {
    return JSON.parse(await readFile(path.join(paths.translations, locale, "trainers.json"), "utf8")) as TranslationFile;
  } catch {
    return {};
  }
}

/** data/translations/<locale>/ruby-sapphire: as falas dos scripts do pokeruby que o Emerald não tem. */
export async function loadRubySapphireScripts(locale = "pt-BR"): Promise<TranslationFile> {
  const folder = path.join(paths.translations, locale, "ruby-sapphire");
  const files = await readdir(folder).catch(() => []);
  const read = files.filter((file) => file.endsWith(".json")).map(async (file) => JSON.parse(await readFile(path.join(folder, file), "utf8")) as TranslationFile);
  return Object.assign({}, ...(await Promise.all(read))) as TranslationFile;
}

export async function loadTrainerCatalog(options: { file?: string; locale?: string } = {}): Promise<TrainerCatalog> {
  const [file, translations, scripts] = await Promise.all([loadTrainersFile(options.file), loadTrainerTranslations(options.locale), loadRubySapphireScripts(options.locale)]);
  return new TrainerCatalog(file, withRubySapphire(file, translations, scripts));
}
