import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseScriptFile, type CampaignScripts } from "../../../tools/scraper/overworld/scripts.js";
import { paths } from "../../shared/paths.js";

/**
 * Textos de Hoenn dos mapas de A a M e das falas dos treinadores das rotas (data/text/trainers.inc). A comparação com o
 * inglês do jogo precisa do pokeemerald em POKEEMERALD_DIR (um clone do pret/pokeemerald); sem ele, fica pulada.
 */

const MAPS = [
  "abandoned-ship",
  "aqua-hideout",
  "cave-of-origin",
  "desert-underpass",
  "dewford-town",
  "ever-grande-city",
  "fallarbor-town",
  "faraway-island",
  "fortree-city",
  "granite-cave",
  "jagged-pass",
  "lavaridge-town",
  "lilycove-city",
  "lilycove-contest-hall",
  "lilycove-department-store",
  "lilycove-museum",
  "littleroot-town",
  "magma-hideout",
  "mauville-city",
  "meteor-falls",
  "mirage-tower",
  "mossdeep-city",
  "mossdeep-space-center",
  "mt-chimney",
  "mt-pyre",
];
const TRAINERS = ["trainers-routes-102-109", "trainers-routes-110-114", "trainers-routes-115-118", "trainers-routes-119-123", "trainers-routes-124-134"];
const MAX_LINE = 40;

type Texts = Record<string, { en: string; pt: string }>;
const load = (file: string) => JSON.parse(readFileSync(path.join(paths.root, "data", "translations", "pt-BR", "hoenn", file + ".json"), "utf8")) as Texts;
const files = new Map([...MAPS, ...TRAINERS].map((file) => [file, load(file)]));
const entries = [...files].flatMap(([file, texts]) => Object.entries(texts).map(([label, text]) => ({ file, label, ...text })));
const codes = (text: string) => [...new Set(text.match(/\{[^}]+\}/g) ?? [])].sort();

const DECOMP = process.env.POKEEMERALD_DIR ?? "";
const skip = DECOMP && existsSync(path.join(DECOMP, "data", "text", "trainers.inc")) ? false : "sem o pokeemerald; aponte POKEEMERALD_DIR para um clone";
const parse = (...file: string[]) => {
  const into: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  parseScriptFile(readFileSync(path.join(DECOMP, ...file), "utf8"), into);
  return into.texts;
};
const compare = (names: string[], source: Record<string, string>) => {
  const mine = entries.filter((entry) => names.includes(entry.file));
  const labels = new Map(mine.map((entry) => [entry.label, entry]));
  assert.equal(labels.size, mine.length, "rótulo em dois arquivos");
  assert.deepEqual(Object.keys(source).filter((label) => !labels.has(label)), [], "rótulos sem tradução");
  assert.deepEqual(mine.filter((entry) => source[entry.label] !== entry.en).map((entry) => entry.file + ": " + entry.label), [], "inglês diferente do jogo");
};

test("textos de Hoenn, mapas de A a M: os mesmos rótulos e o mesmo inglês do Emerald", { skip }, () => {
  const maps = readdirSync(path.join(DECOMP, "data", "maps")).filter((name) => /^[A-M]/.test(name) && !name.startsWith("BattleFrontier_") && existsSync(path.join(DECOMP, "data", "maps", name, "scripts.inc")));
  compare(MAPS, Object.assign({}, ...maps.map((name) => parse("data", "maps", name, "scripts.inc"))) as Record<string, string>);
});

test("textos de Hoenn, treinadores das rotas: os mesmos rótulos e o mesmo inglês do Emerald", { skip }, () => {
  compare(TRAINERS, parse("data", "text", "trainers.inc"));
});

test("textos de Hoenn, mapas de A a M e treinadores: português preenchido, com os códigos do inglês e linhas que cabem", () => {
  for (const { file, label, en, pt } of entries) {
    const where = file + ": " + label;
    assert.ok(pt.trim(), where + " sem português");
    assert.deepEqual(codes(pt), codes(en), where + " com códigos diferentes");
    for (const line of pt.split(/\\[nlp]/)) assert.ok([...line].length <= MAX_LINE, where + " com linha longa: " + line);
  }
});
