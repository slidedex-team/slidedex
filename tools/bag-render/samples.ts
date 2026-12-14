import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../src/shared/paths.js";
import { renderBagScreen, type BagMoveInfo, type BagScreen, type BagScreenItem } from "../../src/modules/bag-render/index.js";

// Gera telas da Mochila em .cache/bag-render-samples para conferência visual.
const OUT = path.join(paths.cache, "bag-render-samples");

interface ItemRow {
  name: string;
  displayName: string;
  flavorText: Record<string, string>;
}

const items = new Map((JSON.parse(await readFile(path.join(paths.gen3Data, "items.json"), "utf8")) as ItemRow[]).map((item) => [item.name, item]));
const moves = new Map((JSON.parse(await readFile(path.join(paths.gen3Data, "moves.json"), "utf8")) as (BagMoveInfo & { name: string; displayName: string })[]).map((move) => [move.name, move]));
const machines = new Map(
  (JSON.parse(await readFile(path.join(paths.gen3Data, "machines.json"), "utf8")) as Record<string, { item: string; move: string }[]>)["firered-leafgreen"]!.map((machine) => [machine.item, machine.move]),
);

// TM Case do FRLG: golpe, tipo e PODER/PRECISÃO/PP vindos de machines.json + moves.json.
function machine(name: string, quantity = 1): BagScreenItem {
  const move = moves.get(machines.get(name) ?? "");
  if (!move) throw new Error(`golpe desconhecido para ${name}`);
  return { ...item(name, quantity, move.displayName), move: { type: move.type, power: move.power, accuracy: move.accuracy, pp: move.pp } };
}

function item(name: string, quantity = 1, moveName?: string): BagScreenItem {
  const row = items.get(name);
  if (!row) throw new Error(`item desconhecido: ${name}`);
  return { name, displayName: row.displayName, quantity, ...(moveName ? { moveName } : {}) };
}

function describe(name: string | undefined, vg: "firered-leafgreen" | "emerald"): string | undefined {
  return name ? items.get(name)?.flavorText[vg] : undefined;
}

function screen(base: Omit<BagScreen, "description">): BagScreen {
  const selected = base.items[base.cursor]?.name;
  const description = describe(selected, base.versionGroup);
  return description ? { ...base, description } : base;
}

const frlgItems = [item("potion", 5), item("super-potion", 2), item("antidote", 3), item("paralyze-heal", 1), item("escape-rope", 1), item("repel", 10), item("tiny-mushroom", 2), item("nugget", 1)];
const frlgKey = [item("bicycle"), item("tm-case"), item("berry-pouch"), item("old-rod"), item("town-map")];
const frlgBalls = [item("poke-ball", 12), item("great-ball", 5), item("master-ball", 1)];
const emItems = [item("potion", 5), item("antidote", 3), item("escape-rope", 1), item("repel", 10), item("x-attack", 2), item("rare-candy", 99), item("heart-scale", 4), item("nugget", 1), item("pearl", 2)];
const emBalls = [item("poke-ball", 12), item("great-ball", 5)];
const emTms = [item("tm01", 1, "Focus Punch"), item("tm28", 2, "Dig"), item("tm50", 1, "Overheat"), item("hm01", 1, "Cut"), item("hm08", 1, "Dive")];
const emBerries = [item("cheri-berry", 3), item("oran-berry", 12), item("sitrus-berry", 1), item("enigma-berry", 1)];
const emKey = [item("mach-bike"), item("old-rod"), item("coin-case")];
// SortPocketAndPlaceHMsFirst: HMs primeiro, depois os TMs por número
const frlgTms = [machine("hm01"), machine("hm03"), machine("tm03", 1), machine("tm06", 2), machine("tm13", 1), machine("tm26", 1), machine("tm28", 3), machine("tm38", 1), machine("tm50", 1)];
const frlgBerries = [item("cheri-berry", 3), item("chesto-berry", 1), item("oran-berry", 12), item("lum-berry", 2), item("sitrus-berry", 1), item("figy-berry", 1), item("razz-berry", 5), item("liechi-berry", 1), item("enigma-berry", 1)];

export const SAMPLES: Record<string, BagScreen> = {
  "frlg-male-items": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "items", items: frlgItems, cursor: 0, scroll: 0 }),
  "frlg-male-items-scrolled": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "items", items: frlgItems, cursor: 5, scroll: 2 }),
  "frlg-female-items-cancel": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "items", items: frlgItems, cursor: 8, scroll: 3 }),
  "frlg-male-key-items": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "key-items", items: frlgKey, cursor: 1, scroll: 0 }),
  "frlg-female-key-items": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "key-items", items: frlgKey, cursor: 2, scroll: 0 }),
  "frlg-male-poke-balls": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "poke-balls", items: frlgBalls, cursor: 1, scroll: 0 }),
  "frlg-female-poke-balls": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "poke-balls", items: frlgBalls, cursor: 0, scroll: 0 }),
  "emerald-male-items": screen({ versionGroup: "emerald", gender: "male", pocket: "items", items: emItems, cursor: 0, scroll: 0 }),
  "emerald-female-items-scrolled": screen({ versionGroup: "emerald", gender: "female", pocket: "items", items: emItems, cursor: 9, scroll: 2 }),
  "emerald-male-poke-balls": screen({ versionGroup: "emerald", gender: "male", pocket: "poke-balls", items: emBalls, cursor: 1, scroll: 0 }),
  "emerald-male-tm-hm": screen({ versionGroup: "emerald", gender: "male", pocket: "tm-hm", items: emTms, cursor: 3, scroll: 0 }),
  "emerald-female-berries": screen({ versionGroup: "emerald", gender: "female", pocket: "berries", items: emBerries, cursor: 1, scroll: 0 }),
  "frlg-male-items-selling": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "items", items: frlgItems, cursor: 2, scroll: 0, money: 3150 }),
  "emerald-male-items-selling": screen({ versionGroup: "emerald", gender: "male", pocket: "items", items: emItems, cursor: 1, scroll: 0, money: 3150 }),
  "emerald-female-key-items": screen({ versionGroup: "emerald", gender: "female", pocket: "key-items", items: emKey, cursor: 0, scroll: 0 }),
  "frlg-male-tm-case": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "tm-hm", items: frlgTms, cursor: 2, scroll: 0 }),
  "frlg-female-tm-case-hm": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "tm-hm", items: frlgTms, cursor: 0, scroll: 0 }),
  "frlg-male-tm-case-scrolled": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "tm-hm", items: frlgTms, cursor: 8, scroll: 5 }),
  "frlg-female-tm-case-close": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "tm-hm", items: frlgTms, cursor: 9, scroll: 5 }),
  "frlg-male-tm-case-empty": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "tm-hm", items: [], cursor: 0, scroll: 0 }),
  "frlg-female-tm-case-empty": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "tm-hm", items: [], cursor: 0, scroll: 0 }),
  "frlg-male-berry-pouch": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "berries", items: frlgBerries, cursor: 2, scroll: 0 }),
  "frlg-female-berry-pouch": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "berries", items: frlgBerries, cursor: 8, scroll: 3 }),
  "frlg-female-berry-pouch-close": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "berries", items: frlgBerries, cursor: 9, scroll: 3 }),
  "frlg-male-berry-pouch-empty": screen({ versionGroup: "firered-leafgreen", gender: "male", pocket: "berries", items: [], cursor: 0, scroll: 0 }),
  "frlg-female-berry-pouch-empty": screen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "berries", items: [], cursor: 0, scroll: 0 }),
};

await mkdir(OUT, { recursive: true });
for (const [name, sample] of Object.entries(SAMPLES)) {
  const started = performance.now();
  const png = await renderBagScreen(sample);
  await writeFile(path.join(OUT, `${name}.png`), png);
  console.log(`${name}: ${png.length} bytes em ${(performance.now() - started).toFixed(1)} ms`);
}
