import { readFile } from "node:fs/promises";
import path from "node:path";
import { collectTrainerTranslationSources } from "../../../src/domain/trainers/translations.js";
import type { TrainersFile } from "../../../src/domain/trainers/types.js";
import type { TranslationFile } from "../../../src/domain/translations.js";
import { paths } from "../../../src/shared/paths.js";
import { readJson, writeFileAtomic } from "../lib/fs.js";

/**
 * Atualiza data/translations/<locale>/trainers.json: mantém as traduções cujo inglês não mudou, aplica um arquivo
 * de merge opcional ({ chave: "texto pt" }) e grava as pendências em .cache/translations/<locale>/pending/trainers.json.
 */
export async function syncTrainerTranslations(file: TrainersFile, options: { locale?: string; merge?: string } = {}): Promise<void> {
  const locale = options.locale ?? "pt-BR";
  const target = path.join(paths.translations, locale, "trainers.json");
  const current = (await readJson<TranslationFile>(target)) ?? {};
  const merge = options.merge ? (JSON.parse(await readFile(path.resolve(options.merge), "utf8")) as Record<string, string>) : {};
  const { priority, rest } = collectTrainerTranslationSources(file);
  const next: TranslationFile = {};
  const pending = { priority: [] as typeof priority, rest: [] as typeof rest };
  let unknown = 0;
  for (const [group, sources] of [
    ["priority", priority],
    ["rest", rest],
  ] as const) {
    for (const source of sources) {
      const merged = merge[source.key]?.trim();
      const existing = current[source.key];
      if (merged) next[source.key] = { en: source.en, pt: merged };
      else if (existing?.pt && existing.en === source.en) next[source.key] = existing;
      else pending[group].push(source);
    }
  }
  const known = new Set([...priority, ...rest].map((source) => source.key));
  for (const key of Object.keys(merge)) if (!known.has(key)) unknown++;
  await writeFileAtomic(target, `${JSON.stringify(next, null, 2)}\n`);
  await writeFileAtomic(path.join(paths.cache, "translations", locale, "pending", "trainers.json"), `${JSON.stringify(pending, null, 2)}\n`);
  console.log(
    `Traduções de treinadores (${locale}): ${priority.length - pending.priority.length}/${priority.length} prioritárias, ` +
      `${rest.length - pending.rest.length}/${rest.length} demais${unknown ? `, ${unknown} chave(s) desconhecida(s) no merge` : ""}`,
  );
}
