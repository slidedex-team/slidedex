import type { TranslationSource } from "../translations.js";
import { trainerClassKey, trainerTextKey } from "./data.js";
import type { TrainersFile, TrainerVersionGroup } from "./types.js";

export interface TrainerTranslationSources {
  /** Nomes de classe + textos dos líderes (e revanches), Elite Four, Campeão e treinadores de ginásio. */
  priority: TranslationSource[];
  /** Demais textos de treinadores (rotas, cavernas, equipes vilãs...). */
  rest: TranslationSource[];
}

/** Fontes de data/translations/<locale>/trainers.json: chaves "<versionGroup>.<label>" e "<versionGroup>.<TRAINER_CLASS_*>". */
export function collectTrainerTranslationSources(file: TrainersFile): TrainerTranslationSources {
  const priority: TranslationSource[] = [];
  const rest: TranslationSource[] = [];
  for (const [versionGroup, version] of Object.entries(file.versionGroups) as [TrainerVersionGroup, TrainersFile["versionGroups"][TrainerVersionGroup]][]) {
    for (const [id, trainerClass] of Object.entries(version.classes)) {
      priority.push({ key: trainerClassKey(versionGroup, id), en: trainerClass.displayName, context: `classe de treinador (${trainerClass.name})` });
    }
    const important = new Set<string>();
    for (const gym of version.gyms) [gym.leader, ...gym.rematches, ...gym.trainers].forEach((id) => important.add(id));
    for (const member of version.league) member.variants.forEach((variant) => important.add(variant.trainer));
    const users = new Map<string, { names: Set<string>; important: boolean }>();
    for (const trainer of version.trainers) {
      for (const [kind, label] of Object.entries(trainer.texts)) {
        const entry = users.get(label) ?? { names: new Set<string>(), important: false };
        entry.names.add(`${trainer.className} ${trainer.displayName} (${kind})`.trim());
        entry.important ||= important.has(trainer.id);
        users.set(label, entry);
      }
    }
    for (const [label, { names, important: isImportant }] of users) {
      const source = { key: trainerTextKey(versionGroup, label), en: version.texts[label]!, context: [...names].slice(0, 3).join(", ") };
      (isImportant ? priority : rest).push(source);
    }
  }
  return { priority, rest };
}
