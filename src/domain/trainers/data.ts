import { BELIAL_TRAINER, belialTexts, belialTrainer } from "../belial.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { TranslationFile } from "../translations.js";
import type { GymData, LeagueMemberData, TrainerData, TrainersFile, TrainerTextRefs, TrainerVersionGroup, VersionTrainers } from "./types.js";

export const TRAINERS_DATA_FILE = path.join(paths.gen3Data, "trainers.json");

export type TrainerTextKind = keyof TrainerTextRefs;

/** Chave de tradução de um texto de treinador em data/translations/<locale>/trainers.json. */
export function trainerTextKey(versionGroup: TrainerVersionGroup, label: string): string {
  return `${versionGroup}.${label}`;
}

/** Chave de tradução do nome de uma classe de treinador. */
export function trainerClassKey(versionGroup: TrainerVersionGroup, trainerClass: string): string {
  return `${versionGroup}.${trainerClass}`;
}

/** Dados de treinadores (data/generated/gen3/trainers.json) com índices por id e por mapa. */
export class TrainerCatalog {
  private readonly byId = new Map<TrainerVersionGroup, Map<string, TrainerData>>();
  private readonly byMap = new Map<TrainerVersionGroup, Map<string, TrainerData[]>>();

  constructor(
    readonly file: TrainersFile,
    readonly translations: TranslationFile = {},
  ) {
    for (const [versionGroup, version] of Object.entries(file.versionGroups) as [TrainerVersionGroup, VersionTrainers][]) {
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

  version(versionGroup: TrainerVersionGroup): VersionTrainers {
    return this.file.versionGroups[versionGroup];
  }

  trainer(versionGroup: TrainerVersionGroup, id: string): TrainerData | undefined {
    return this.byId.get(versionGroup)?.get(id);
  }

  requireTrainer(versionGroup: TrainerVersionGroup, id: string): TrainerData {
    const trainer = this.trainer(versionGroup, id);
    if (!trainer) throw new Error(`Treinador ${id} não existe em ${versionGroup}.`);
    return trainer;
  }

  /** Treinadores que aparecem no mapa (MAP_*), sem contar as variantes de revanche. */
  trainersOnMap(versionGroup: TrainerVersionGroup, map: string): TrainerData[] {
    return this.byMap.get(versionGroup)?.get(map) ?? [];
  }

  gyms(versionGroup: TrainerVersionGroup): GymData[] {
    return this.version(versionGroup).gyms;
  }

  league(versionGroup: TrainerVersionGroup): LeagueMemberData[] {
    return this.version(versionGroup).league;
  }

  /** Texto do treinador: a tradução quando existe, senão o inglês do jogo. */
  text(versionGroup: TrainerVersionGroup, trainer: TrainerData, kind: TrainerTextKind, locale: "en" | "pt" = "pt"): string | undefined {
    const label = trainer.texts[kind];
    if (!label) return undefined;
    if (trainer.id === BELIAL_TRAINER) return belialTexts()[label]?.[locale];
    const en = this.version(versionGroup).texts[label];
    if (locale === "en") return en;
    const translated = this.translations[trainerTextKey(versionGroup, label)];
    return translated && translated.en === en ? translated.pt : en;
  }

  /** Nome da classe ("Leader" -> "Líder" quando traduzido). */
  className(versionGroup: TrainerVersionGroup, trainer: TrainerData, locale: "en" | "pt" = "pt"): string {
    const trainerClass = this.version(versionGroup).classes[trainer.trainerClass];
    const en = trainerClass?.displayName ?? trainer.className;
    if (locale === "en") return en;
    const translated = this.translations[trainerClassKey(versionGroup, trainer.trainerClass)];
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

export async function loadTrainerCatalog(options: { file?: string; locale?: string } = {}): Promise<TrainerCatalog> {
  const [file, translations] = await Promise.all([loadTrainersFile(options.file), loadTrainerTranslations(options.locale)]);
  return new TrainerCatalog(file, translations);
}
