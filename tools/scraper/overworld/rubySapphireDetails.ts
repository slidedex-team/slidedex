import { readFile } from "node:fs/promises";
import path from "node:path";
import type { EditionDetails } from "../../../src/modules/campaign/editionDetails.js";
import { paths } from "../../../src/shared/paths.js";
import { DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { RUBY_NAMES } from "./editions.js";
import { readRubyScripts, renames, RS, STORY_MAPS } from "./rubySapphire.js";
import type { OverworldManifest } from "./scrapeOverworld.js";
import type { CampaignScripts } from "./scripts.js";

type RawEvent = Record<string, any>;
interface Spot {
  item: string;
  x: number;
  y: number;
  /** o script da Poké Ball ou a flag do item escondido */
  key: string;
}

const slug = (constant: string) => constant.replace(/^[A-Z]+_/, "").toLowerCase().replace(/_/g, "-");
const plain = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

/** Os nomes que valem uma coisa em cada versão (constants/version.inc). */
function versionNames(text: string, sapphire: boolean): Map<string, string> {
  const names = new Map<string, string>();
  for (const [, first, second] of text.matchAll(/\.ifdef SAPPHIRE([\s\S]*?)\.else([\s\S]*?)\.end/g)) for (const [, name, value] of (sapphire ? first! : second!).matchAll(/\.set (\w+), (\w+)/g)) names.set(name!, value!);
  return names;
}

/** gIngameTrades (trade.c), a parte em inglês, com o nome da troca do Emerald que fica no mesmo lugar. */
function tradesOf(source: string, ids: string[]): EditionDetails["trades"] {
  const english = /gIngameTrades\[\] = \{\s*#if ENGLISH([\s\S]*?)#elif/.exec(source)![1]!;
  const entries = [...english.matchAll(/\{\s*(_\("[\s\S]*?)\n    \}/g)].map((match) => match[1]!.split(",").map((field) => field.trim().replace(/^_\("(.*)"\)$/, "$1")));
  return Object.fromEntries(
    entries.map((fields, index) => {
      const [nickname, given, ...rest] = fields as [string, string, ...string[]];
      const [cool, beauty, cute, smart, tough] = rest.slice(8, 13).map(Number) as [number, number, number, number, number];
      const [personality, item, , ot, gender, sheen, wanted] = rest.slice(13) as [string, string, string, string, string, string, string];
      return [ids[index]!, { wanted, given, nickname, ot, otGender: gender === "FEMALE" ? "female" : "male", ivs: rest.slice(0, 6).map(Number) as [number, number, number, number, number, number], abilityNum: rest[6] === "TRUE" ? 1 : 0, otId: Number(rest[7]), personality: Number(personality), heldItem: slug(item), condition: { cool, beauty, cute, smart, tough, sheen: Number(sheen) } }];
    }),
  );
}

/** gPokeOutbreakSpeciesList (tv.c). */
const outbreaksOf = (source: string): EditionDetails["outbreaks"] =>
  [...source.matchAll(/\.species = (SPECIES_\w+),\s*\.moves = \{([^}]*)\},\s*\.level = (\d+),\s*\.location = MAPSEC_ROUTE_(\d+)/g)].map(([, species, moves, level, route]) => ({
    species: species!,
    moves: moves!.split(",").map((move) => move.trim()).filter((move) => move !== "MOVE_NONE").map(slug),
    level: Number(level),
    map: "MAP_ROUTE" + route,
  }));

/** Os que sobram de um lado: o mesmo item, primeiro no mesmo lugar e depois em qualquer outro do mapa, é o mesmo. */
function unmatched(ours: Spot[], theirs: Spot[]): { extra: Spot[]; missing: Spot[] } {
  const left = [...theirs];
  const take = (same: (spot: Spot) => boolean) => ((index) => index >= 0 && left.splice(index, 1).length > 0)(left.findIndex(same));
  const moved = ours.filter((spot) => !take((other) => other.item === spot.item && other.x === spot.x && other.y === spot.y));
  return { extra: moved.filter((spot) => !take((other) => other.item === spot.item)), missing: left };
}

/** As paletas do caça-níqueis com um arquivo por versão (graphics.c e slot_machine.c), pelo nome que o Emerald dá a cada uma. */
const SLOT_PALETTES: Record<string, { ruby: string; sapphire: string }> = {
  gSlotMachineMenu_Pal: { ruby: "slot_machine/ruby", sapphire: "slot_machine/sapphire" },
  gSlotMachineReelTimeMisc_Pal: { ruby: "slot_machine/spr2_ruby", sapphire: "slot_machine/spr2_sapphire" },
  gSlotMachineReelTimeMachine_Pal: { ruby: "slot_machine/spr3_ruby", sapphire: "slot_machine/spr3_sapphire" },
  "graphics/slot_machine/flashing_lights_inside.pal|.gbapal|": { ruby: "unknown/ruby_83EDD3E", sapphire: "unknown/sapphire_83EDD96" },
  "graphics/slot_machine/flashing_lights_middle.pal|.gbapal|": { ruby: "unknown/ruby_83EDD5E", sapphire: "unknown/sapphire_83EDDB6" },
  "graphics/slot_machine/flashing_lights_outside.pal|.gbapal|": { ruby: "unknown/ruby_83EDD7E", sapphire: "unknown/sapphire_83EDDD6" },
};

/** Só as cores que uma versão tem diferentes da outra: as demais são da arte de Ruby e Sapphire, que não é a do Emerald. */
async function slotColors(ruby: DecompSource<"pokeruby">, edition: "ruby" | "sapphire"): Promise<EditionDetails["slots"]> {
  const colors = async (file: string) => [...(await ruby.read("graphics/" + file + ".pal")).matchAll(/^(\d+) (\d+) (\d+)\s*$/gm)].map(([, r, g, b]) => (Number(r) >> 3) | ((Number(g) >> 3) << 5) | ((Number(b) >> 3) << 10));
  const slots: EditionDetails["slots"] = {};
  for (const [name, files] of Object.entries(SLOT_PALETTES)) {
    const [own, other] = [await colors(files[edition]), await colors(files[edition === "ruby" ? "sapphire" : "ruby"])];
    slots[name] = own.flatMap((color, index) => (color === other[index] ? [] : [[index, color] as [number, number]]));
  }
  return slots;
}

/**
 * data/generated/hoenn/ruby-sapphire-details.json: o que muda em Ruby e Sapphire fora da história. Os mapas são os do
 * Emerald, então o item que só mudou de lugar fica onde o mapa do Emerald o põe; o que Ruby e Sapphire não têm sai.
 */
export async function scrapeRubySapphireDetails(): Promise<void> {
  const cache = path.join(paths.cache, "decomp");
  const folder = path.join(paths.generatedData, "hoenn");
  const [ruby, emerald] = [await DecompSource.open("pokeruby", cache), await DecompSource.open("pokeemerald", cache)];
  const names = await renames(ruby, emerald);
  const base = JSON.parse(await readFile(path.join(folder, "overworld.json"), "utf8")) as OverworldManifest;
  const ours = JSON.parse(await readFile(path.join(folder, "campaign-scripts.json"), "utf8")) as CampaignScripts;
  const version = await ruby.read("constants/version.inc");
  const species = await ruby.read("include/constants/species.h");
  const ids = [...(await emerald.read("include/constants/trade.h")).matchAll(/#define (INGAME_TRADE_\w+)\s+\d+/g)].map((match) => match[1]!);
  const trades = tradesOf(plain(await ruby.read("src/trade.c")), ids);
  const outbreaks = outbreaksOf(await ruby.read("src/tv.c"));

  const theirName = new Map(Object.entries(RUBY_NAMES).map(([theirs, name]) => [name, theirs]));
  const groups = JSON.parse(await ruby.read("data/maps/map_groups.json")) as Record<string, string[]>;
  const folders = Object.values(groups).flat();
  const both = Object.values(base.maps).flatMap((map) => {
    const old = theirName.get(map.id);
    const folder = old ? folders.find((name) => "MAP_" + name.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase() === old) : folders.find((name) => name === map.name && !Object.hasOwn(RUBY_NAMES, map.id));
    return folder && !STORY_MAPS.includes(folder) ? [{ map, folder }] : [];
  });
  const all = await readRubyScripts(ruby, "RUBY", both.map(({ folder }) => folder));
  const found = (scripts: CampaignScripts, script: unknown) => (([op, item]) => (op === "finditem" ? (names.get(item!) ?? item!) : undefined))(scripts.scripts[String(script)]?.[0] ?? []);
  const items: EditionDetails["items"] = {};
  const scripts: EditionDetails["scripts"] = {};
  for (const { map, folder } of both) {
    const raw = JSON.parse(await ruby.read("data/maps/" + folder + "/map.json")) as RawEvent;
    const theirs = (raw.object_events ?? []) as RawEvent[];
    const balls = unmatched(
      map.objects.flatMap(({ script, x, y }) => ((item) => (item ? [{ item, x, y, key: script! }] : []))(found(ours, script))),
      theirs.flatMap(({ script, x, y }) => ((item) => (item ? [{ item, x: Number(x), y: Number(y), key: String(script) }] : []))(found(all, script))),
    );
    const hidden = unmatched(
      map.bgs.flatMap(({ item, flag, x, y }) => (item && flag ? [{ item, x, y, key: flag }] : [])),
      ((raw.bg_events ?? []) as RawEvent[]).filter((bg) => bg.type === "hidden_item").map((bg) => ({ item: names.get(String(bg.item)) ?? String(bg.item), x: Number(bg.x), y: Number(bg.y), key: String(bg.flag) })),
    );
    if (hidden.missing.length) throw new Error("Item escondido de Ruby e Sapphire sem lugar em " + map.id + ": " + hidden.missing.map((spot) => spot.item).join(", "));
    const added = balls.missing.map((spot) => {
      // à vista em Ruby e Sapphire, escondido no Emerald: fica no lugar em que o mapa do Emerald o alcança
      const place = hidden.extra.find((other) => other.item === spot.item);
      if (!place) throw new Error("Item de Ruby e Sapphire sem lugar em " + map.id + ": " + spot.item);
      const object = theirs.find((entry) => entry.script === spot.key)!;
      scripts[RS + spot.key] = [["finditem", spot.item], ["end"]];
      return { gfx: "OBJ_EVENT_GFX_ITEM_BALL", x: place.x, y: place.y, elevation: Number(object.elevation), movement: String(object.movement_type), script: RS + spot.key, flag: names.get(String(object.flag)) ?? String(object.flag), trainerType: String(object.trainer_type), sight: "0" };
    });
    const drop = [...balls.extra, ...hidden.extra].map((spot) => spot.key);
    if (drop.length || added.length) items[map.id] = { drop, ...(added.length ? { add: added } : {}) };
  }

  const slots = { ruby: await slotColors(ruby, "ruby"), sapphire: await slotColors(ruby, "sapphire") };
  const details = Object.fromEntries(
    (["ruby", "sapphire"] as const).map((edition) => {
      const names = versionNames(version, edition === "sapphire");
      const [, whenSapphire, whenRuby] = /#ifdef SAPPHIRE\s+#define ROAMER_SPECIES (\w+)\s+#else\s+#define ROAMER_SPECIES (\w+)/.exec(species)!;
      return [edition, { team: names.get("MUS_EVIL_TEAM") === "MUS_ENCOUNTER_AQUA" ? "aqua" : "magma", legend: names.get("SPECIES_GROUDON_OR_KYOGRE")!, roamer: edition === "sapphire" ? whenSapphire! : whenRuby!, trades, outbreaks, items, scripts, slots: slots[edition] } satisfies EditionDetails];
    }),
  );
  await writeFileAtomic(path.join(folder, "ruby-sapphire-details.json"), JSON.stringify(details));
  console.log("Ruby e Sapphire: " + Object.keys(trades).length + " trocas, " + outbreaks.length + " surtos, " + Object.values(items).reduce((sum, { drop }) => sum + drop.length, 0) + " itens a menos em " + Object.keys(items).length + " mapas");
}
