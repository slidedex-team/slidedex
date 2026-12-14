import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import type { GameDataBundle } from "../../src/domain/gamedata.js";
import {
  collectTranslationSources,
  TRANSLATION_KINDS,
  type TranslationFile,
  type TranslationSource,
} from "../../src/domain/translations.js";
import { paths } from "../../src/shared/paths.js";

const readJson = async <T>(file: string, fallback: T): Promise<T> => {
  try {
    return JSON.parse(await readFile(file, "utf8")) as T;
  } catch {
    return fallback;
  }
};

async function main() {
  const { values } = parseArgs({ options: { locale: { type: "string", default: "pt-BR" }, merge: { type: "string" } } });
  const locale = values.locale;
  const load = <T>(file: string) => readJson<T>(path.join(paths.gen3Data, file), [] as T);
  const sources = collectTranslationSources({
    species: await load<GameDataBundle["species"]>("species.json"),
    moves: await load<GameDataBundle["moves"]>("moves.json"),
    items: await load<GameDataBundle["items"]>("items.json"),
    abilities: await load<GameDataBundle["abilities"]>("abilities.json"),
  });

  const localeDir = path.join(paths.translations, locale);
  const pendingDir = path.join(paths.cache, "translations", locale, "pending");
  await mkdir(localeDir, { recursive: true });
  await mkdir(pendingDir, { recursive: true });

  if (values.merge) {
    const parts = await readJson<Record<string, Record<string, string>>>(path.resolve(values.merge), {});
    for (const [kind, entries] of Object.entries(parts)) {
      if (!(TRANSLATION_KINDS as readonly string[]).includes(kind)) throw new Error(`Tipo desconhecido no merge: ${kind}`);
      const file = path.join(localeDir, `${kind}.json`);
      const current = await readJson<TranslationFile>(file, {});
      const byKey = new Map(sources[kind as keyof typeof sources].map((source) => [source.key, source]));
      for (const [key, pt] of Object.entries(entries)) {
        const source = byKey.get(key);
        if (source && pt.trim()) current[key] = { en: source.en, pt: pt.trim() };
      }
      await writeFile(file, `${JSON.stringify(sortKeys(current), null, 2)}\n`);
    }
  }

  let missingTotal = 0;
  for (const kind of TRANSLATION_KINDS) {
    const file = await readJson<TranslationFile>(path.join(localeDir, `${kind}.json`), {});
    const pending: TranslationSource[] = sources[kind].filter((source) => {
      const entry = file[source.key];
      return !entry?.pt || entry.en !== source.en;
    });
    const obsolete = Object.keys(file).filter((key) => !sources[kind].some((source) => source.key === key));
    missingTotal += pending.length;
    await writeFile(path.join(pendingDir, `${kind}.json`), `${JSON.stringify(pending, null, 2)}\n`);
    console.log(
      `${kind.padEnd(15)} ${String(sources[kind].length - pending.length).padStart(4)}/${sources[kind].length} traduzidos${obsolete.length ? `, ${obsolete.length} obsoletos` : ""}`,
    );
  }
  console.log(`${missingTotal} pendência(s) em ${path.relative(paths.root, pendingDir)}`);
}

function sortKeys(file: TranslationFile): TranslationFile {
  const numeric = (key: string) => (/^\d/.test(key) ? parseFloat(key) : Number.NaN);
  return Object.fromEntries(
    Object.entries(file).sort(([a], [b]) => {
      const [na, nb] = [numeric(a), numeric(b)];
      if (!Number.isNaN(na) && !Number.isNaN(nb) && na !== nb) return na - nb;
      return a.localeCompare(b);
    }),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
