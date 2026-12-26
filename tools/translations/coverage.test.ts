import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { GameDataBundle } from "../../src/domain/gamedata.js";
import { loadTrainerCatalog } from "../../src/domain/trainers/data.js";
import { collectTrainerTranslationSources } from "../../src/domain/trainers/translations.js";
import type { TrainersFile } from "../../src/domain/trainers/types.js";
import { collectTranslationSources, TRANSLATION_KINDS, type TranslationFile } from "../../src/domain/translations.js";
import { MULTICHOICES, STD_STRINGS } from "../../src/modules/campaign/script.js";
import { loadWorld, MAP_LABELS } from "../../src/modules/campaign/world.js";
import { paths } from "../../src/shared/paths.js";

/**
 * Nada do que o bot e o site mostram sai em inglês sem querer: todo texto do jogo que o bot usa (falas dos scripts,
 * treinadores, Fame Checker, Ajuda, Trainer Tower, Pokédex, golpes, itens e habilidades) tem a tradução do inglês de
 * agora, todo mapa tem nome em português e os textos que os scripts montam (bufferstdstring, multichoice) existem.
 * Ficam em inglês só os nomes próprios (GLOSSARY.md): Pokémon, golpes, itens, habilidades, insígnias e lugares.
 */

const DIR = path.join(paths.translations, "pt-BR");
const translations = (file: string) => JSON.parse(readFileSync(path.join(DIR, file), "utf8")) as TranslationFile;
const generated = <T>(file: string) => JSON.parse(readFileSync(path.join(paths.generatedData, file), "utf8")) as T;
/** Tem o português, e ele é do inglês de agora (Translations.get cai no inglês quando o original mudou). */
const missing = (file: TranslationFile, key: string, en: string) => !file[key]?.pt?.trim() || file[key]!.en !== en;

interface Scripts {
  scripts: Record<string, string[][]>;
  texts: Record<string, string>;
}
const scripts = generated<Scripts>("campaign-scripts.json");

test("toda fala, placa e mensagem dos scripts da campanha tem tradução (campaign.json)", () => {
  const campaign = translations("campaign.json");
  const labels = Object.keys(scripts.texts);
  assert.ok(labels.length > 3000);
  assert.deepEqual(labels.filter((label) => missing(campaign, label, scripts.texts[label]!)), []);
});

test("Pokédex, golpes, itens, habilidades e efeitos têm tradução de tudo o que o bot usa", () => {
  const load = <K extends keyof GameDataBundle>(file: string) => JSON.parse(readFileSync(path.join(paths.gen3Data, file), "utf8")) as GameDataBundle[K];
  const sources = collectTranslationSources({ species: load<"species">("species.json"), moves: load<"moves">("moves.json"), items: load<"items">("items.json"), abilities: load<"abilities">("abilities.json") });
  const pending = TRANSLATION_KINDS.flatMap((kind) => {
    const file = translations(kind + ".json");
    return sources[kind].filter((source) => missing(file, source.key, source.en)).map((source) => kind + " " + source.key);
  });
  assert.deepEqual(pending, []);
});

test("as classes e as falas dos treinadores do FireRed têm tradução (trainers.json)", () => {
  const file = JSON.parse(readFileSync(path.join(paths.gen3Data, "trainers.json"), "utf8")) as TrainersFile;
  const fireRed = { ...file, versionGroups: { "firered-leafgreen": file.versionGroups["firered-leafgreen"] } } as TrainersFile;
  const { priority, rest } = collectTrainerTranslationSources(fireRed);
  const trainers = translations("trainers.json");
  assert.ok(priority.length + rest.length > 500);
  assert.deepEqual([...priority, ...rest].filter((source) => missing(trainers, source.key, source.en)).map((source) => source.key), []);
});

/** As falas novas de Ruby e Sapphire: historia-*.json e mundo-*.json. */
const rubySapphire = existsSync(path.join(DIR, "ruby-sapphire")) ? readdirSync(path.join(DIR, "ruby-sapphire")) : [];
const pending = ["historia-", "mundo-"].filter((area) => !rubySapphire.some((file) => file.startsWith(area)));

test("as classes e as falas dos treinadores de Ruby e Sapphire têm português", { skip: pending.length ? "faltam as traduções de " + pending.join(" e ") : false }, async () => {
  const catalog = await loadTrainerCatalog();
  const { classes, texts } = catalog.version("ruby-sapphire");
  const keys = [...Object.keys(classes), ...Object.keys(texts)].map((key) => "ruby-sapphire." + key);
  assert.ok(keys.length > 1300);
  assert.deepEqual(keys.filter((key) => !catalog.translations[key]?.pt.trim()), []);
});

test("Fame Checker, Ajuda e Trainer Tower têm tradução de cada texto", () => {
  const found: string[] = [];
  const fame = translations("fame-checker.json");
  for (const person of generated<{ key: string; name: string; quote: string; facts: { question: string; text: string; location: string; object: string }[] }[]>("fame-checker.json")) {
    const check = (key: string, en: string) => missing(fame, key, en) && found.push("fame-checker " + key);
    check(person.key + ".name", person.name);
    check(person.key + ".quote", person.quote);
    person.facts.forEach((fact, index) => {
      check(person.key + "." + index + ".question", fact.question);
      check(person.key + "." + index + ".text", fact.text);
      check("location." + fact.location, fact.location);
      check("object." + fact.object, fact.object);
    });
  }
  const help = translations("help-system.json");
  for (const [label, en] of Object.entries(generated<{ texts: Record<string, string> }>("help-system.json").texts)) if (missing(help, label, en)) found.push("help-system " + label);
  const tower = JSON.parse(readFileSync(path.join(DIR, "trainer-tower.json"), "utf8")) as Record<string, string>;
  const speeches = Object.values(generated<{ floors: Record<string, { trainers: { speech?: Record<string, string> }[] }> }>("trainer-tower.json").floors).flatMap((floor) => floor.trainers.flatMap((trainer) => Object.values(trainer.speech ?? {})));
  assert.ok(speeches.length > 100);
  for (const speech of speeches) if (speech && !tower[speech]) found.push("trainer-tower " + speech);
  assert.deepEqual(found, []);
});

test("todo mapa tem nome em português (MAP_LABELS): nada de \"Navel Rock 1f\" montado da constante", async () => {
  const world = await loadWorld();
  assert.deepEqual(Object.keys(world.maps).filter((id) => !MAP_LABELS[id]), []);
});

test("o que os scripts montam existe: cada bufferstdstring tem o texto e cada multichoice tem as opções", () => {
  const std = new Set<string>();
  const menus = new Set<string>();
  for (const commands of Object.values(scripts.scripts)) {
    for (const [command, ...args] of commands) {
      if (command === "bufferstdstring" && args[1]) std.add(args[1]);
      if (command?.includes("multichoice")) for (const arg of args) if (arg.startsWith("MULTICHOICE_")) menus.add(arg);
    }
  }
  assert.ok(std.has("STDSTRING_ITEMS_POCKET") && menus.size > 40);
  assert.deepEqual([...std].filter((id) => !STD_STRINGS[id]?.trim()), []);
  assert.deepEqual([...menus].filter((id) => !MULTICHOICES[id]?.length), []);
});
