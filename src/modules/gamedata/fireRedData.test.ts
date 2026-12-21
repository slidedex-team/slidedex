import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ItemData, MoveData } from "../../domain/gamedata.js";
import { paths } from "../../shared/paths.js";
import { GameData } from "./GameData.js";

const data = await GameData.load();

interface ReportEntry {
  kind: string;
  subject: string;
  field: string;
  pokeapi?: unknown;
  decomp?: unknown;
  note?: string;
}

/** O validation-report.json que o scraper escreve: cada divergência entre a PokéAPI, o pokeemerald e o pokefirered. */
const report = JSON.parse(readFileSync(path.join(paths.generatedData, "gen3", "validation-report.json"), "utf8")) as ReportEntry[];
const itemTexts = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "items.json"), "utf8")) as Record<string, { en: string; pt: string }>;
const itemByConstant = new Map(data.allItems.map((item) => [item.constant, item]));

test("onde o pokefirered e o pokeemerald divergem, golpes e itens ficam com o valor do FireRed", () => {
  const diverging = report.filter((entry) => entry.kind === "decomp-frlg-vs-emerald" && (entry.field === "move" || entry.field === "price"));
  for (const entry of diverging) {
    const { frlg } = JSON.parse(entry.note!) as { frlg: unknown };
    if (entry.field === "price") {
      assert.equal(itemByConstant.get(entry.subject)?.price, frlg, entry.subject);
      continue;
    }
    const fireRed = frlg as Pick<MoveData, "power" | "type" | "accuracy" | "pp" | "priority" | "effectChance" | "target" | "effect" | "flags">;
    const move = data.move(entry.subject)!;
    for (const field of ["power", "type", "accuracy", "pp", "priority", "effectChance", "target", "effect"] as const) assert.equal(move[field], fireRed[field], `${entry.subject}.${field}`);
    assert.deepEqual([...move.flags].sort(), [...fireRed.flags].sort(), `${entry.subject}.flags`);
  }
  assert.ok(diverging.some((entry) => entry.field === "move"), "o relatório traz os golpes que mudam do Emerald para o FireRed");
  assert.ok(diverging.some((entry) => entry.field === "price"), "o relatório traz os preços que mudam do Emerald para o FireRed");
});

test("o texto de mochila de FRLG é o do items.json do pokefirered, inclusive nos TMs e HMs, e tem tradução", () => {
  const replaced = report.filter((entry) => entry.kind === "item" && entry.field === "flavor-firered-leafgreen");
  const machines = replaced.filter((entry) => /^ITEM_(TM|HM)\d\d$/.test(entry.subject));
  for (const entry of replaced) assert.equal(itemByConstant.get(entry.subject)?.flavorText["firered-leafgreen"], entry.decomp, entry.subject);
  assert.ok(machines.length >= 50, "a PokéAPI traz o texto do Emerald nos TMs e HMs de FRLG, e o relatório mostra a troca");
  const fireRedItems = data.allItems.filter((item: ItemData) => item.flavorText["firered-leafgreen"]);
  for (const item of fireRedItems) {
    const text = itemTexts[item.name];
    assert.equal(text?.en, item.flavorText["firered-leafgreen"], `${item.name}: a tradução é do texto do FireRed`);
    assert.ok(text?.pt, `${item.name}: tem texto em português`);
  }
});
