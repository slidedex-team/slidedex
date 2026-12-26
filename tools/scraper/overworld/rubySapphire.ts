import { readFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { DecompSource, type SourceRepo } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import type { OverworldEncounters, OverworldManifest, OverworldMap, OverworldObject } from "./scrapeOverworld.js";
import { parseScriptFile, type CampaignScripts, type ScriptCommand } from "./scripts.js";

/** O que vem do pokeruby entra no mundo com este prefixo, para não bater com os rótulos do Emerald. */
export const RS = "RS_";

type Source = DecompSource<SourceRepo>;

/** Os layouts de Ruby e Sapphire que o Emerald não tem (ou tem com outro desenho), pelo nome com que ficam gravados. */
export const RUBY_LAYOUTS: [name: string, layout: string][] = [
  ["CaveOfOrigin_B1F", "LAYOUT_CAVE_OF_ORIGIN_B1F"],
  ["CaveOfOrigin_B2F", "LAYOUT_CAVE_OF_ORIGIN_B2F"],
  ["CaveOfOrigin_B3F", "LAYOUT_CAVE_OF_ORIGIN_B3F"],
  ["CaveOfOrigin_B4F", "LAYOUT_CAVE_OF_ORIGIN_B4F"],
  ["CaveOfOrigin_B4F_Lava", "LAYOUT_UNKNOWN_MAP_082FF894"],
  ["SeafloorCavern_Room2", "LAYOUT_SEAFLOOR_CAVERN_ROOM2"],
  ["SeafloorCavern_Room3", "LAYOUT_SEAFLOOR_CAVERN_ROOM3"],
  ["SeafloorCavern_Room9_Lava", "LAYOUT_UNKNOWN_MAP_083041B4"],
  ["MagmaHideout_1F", "LAYOUT_MAGMA_HIDEOUT_1F"],
  ["MagmaHideout_B1F", "LAYOUT_MAGMA_HIDEOUT_B1F"],
  ["MagmaHideout_B2F", "LAYOUT_MAGMA_HIDEOUT_B2F"],
];

export type RubyLayout = Pick<OverworldMap, "width" | "height" | "below" | "above" | "border" | "cells" | "anim">;

/** Os mapas em que Ruby e Sapphire contam a história de outro jeito: pessoas, gatilhos, placas, passagens e scripts vêm do pokeruby. */
export const STORY_MAPS = [
  "PetalburgWoods", "RusturfTunnel", "SlateportCity_OceanicMuseum_1F", "SlateportCity_OceanicMuseum_2F", "SlateportCity_Harbor", "MeteorFalls_1F_1R", "MtChimney", "JaggedPass",
  "Route119_WeatherInstitute_1F", "Route119_WeatherInstitute_2F", "MtPyre_Summit", "AquaHideout_1F", "AquaHideout_B1F", "AquaHideout_B2F", "MagmaHideout_1F", "MagmaHideout_B1F", "MagmaHideout_B2F",
  "MossdeepCity_SpaceCenter_1F", "MossdeepCity_SpaceCenter_2F", "MossdeepCity_StevensHouse", "Route128", "Underwater_SeafloorCavern", "SeafloorCavern_Entrance", "SeafloorCavern_Room1", "SeafloorCavern_Room2",
  "SeafloorCavern_Room3", "SeafloorCavern_Room4", "SeafloorCavern_Room5", "SeafloorCavern_Room6", "SeafloorCavern_Room7", "SeafloorCavern_Room8", "SeafloorCavern_Room9", "SootopolisCity",
  "CaveOfOrigin_Entrance", "CaveOfOrigin_1F", "CaveOfOrigin_B1F", "CaveOfOrigin_B2F", "CaveOfOrigin_B3F", "CaveOfOrigin_B4F", "SkyPillar_Outside", "SkyPillar_Entrance", "SkyPillar_Top",
  "EverGrandeCity_ChampionsRoom", "EverGrandeCity_HallOfFame",
];


/** Os #define numéricos de um header, já com as contas resolvidas (FLAG_X (SYSTEM_FLAGS + 0x4)). */
function constantsOf(text: string, prefix: string): Map<string, number> {
  const raw = new Map([...text.matchAll(/^#define[ \t]+(\w+)[ \t]+(.+?)[ \t]*(?:\/\/.*|\/\*.*)?$/gm)].map((match) => [match[1]!, match[2]!]));
  const value = (expression: string, depth = 0): number => {
    if (depth > 20) return NaN;
    const code = expression.replace(/0x[0-9a-fA-F]+|[A-Za-z_]\w*/g, (word) => (word.startsWith("0x") ? String(Number(word)) : raw.has(word) ? "(" + value(raw.get(word)!, depth + 1) + ")" : "NaN"));
    return /^[\d\s()+*<|&-]+$/.test(code) ? (Function('"use strict"; return (' + code + ");")() as number) : NaN;
  };
  const constants = new Map<string, number>();
  for (const [name, expression] of raw) {
    const number = name.startsWith(prefix) ? value(expression) : NaN;
    if (Number.isFinite(number)) constants.set(name, number);
  }
  return constants;
}

/**
 * Flags com o mesmo número e outro dono no Emerald: a de Ruby e Sapphire fica com nome próprio, para um jogo não mexer na
 * do outro.
 */
const OWN_FLAGS = new Set([
  "FLAG_MT_PYRE_ORB_STOLEN", "FLAG_HIDE_WALLACE_SOOTOPOLIS_GYM", "FLAG_HIDE_CAVE_OF_ORIGIN_ENTRANCE_WOMAN_1", "FLAG_HIDE_CAVE_OF_ORIGIN_ENTRANCE_WOMAN_2",
  "FLAG_HIDE_CONTEST_REPORTER_FALLARBOR", "FLAG_HIDE_CONTEST_REPORTER_VERDANTURF", "FLAG_HIDE_AWARD_MAN_BATTLE_TOWER", "FLAG_ITEM_CAVE_OF_ORIGIN_B3F_1",
  "FLAG_ROUTE104_PROTOTYPE_COMPLETED_1", "FLAG_ROUTE104_PROTOTYPE_COMPLETED_2",
]);

/** Os nomes que só trocaram de um jogo para o outro: a mesma flag, var ou boneco tem o mesmo número nos dois. */
export async function renames(ruby: Source, emerald: Source): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const [file, prefix] of [["flags.h", "FLAG_"], ["vars.h", "VAR_"], ["event_objects.h", "OBJ_EVENT_GFX_"], ["songs.h", "MUS_"], ["songs.h", "SE_"]] as const) {
    const [theirs, ours] = [constantsOf(await ruby.read("include/constants/" + file), prefix), constantsOf(await emerald.read("include/constants/" + file), prefix)];
    const byValue = new Map<number, string>();
    for (const [name, value] of ours) if (!byValue.has(value)) byValue.set(value, name);
    for (const [name, value] of theirs) {
      if (OWN_FLAGS.has(name)) names.set(name, name.replace(/^FLAG_/, "FLAG_RS_"));
      else if (ours.get(name) !== value && !(prefix === "SE_" && ours.has(name))) {
        const same = byValue.get(value);
        if (same && !/UNUSED/.test(same)) names.set(name, same);
      }
    }
  }
  for (const [name] of constantsOf(await ruby.read("include/constants/items.h"), "ITEM_")) {
    const machine = /^ITEM_((?:TM|HM)\d\d)_/.exec(name);
    if (machine) names.set(name, "ITEM_" + machine[1]);
  }
  names.set("OBJ_EVENT_GFX_GROUDON_1", "OBJ_EVENT_GFX_GROUDON_FRONT").set("OBJ_EVENT_GFX_KYOGRE_1", "OBJ_EVENT_GFX_KYOGRE_FRONT");
  return names;
}

const MOVES: Record<string, string> = { walk_fastest: "walk_faster", walk_in_place_fastest: "walk_in_place_faster" };
const COMMANDS: Record<string, string> = { setobjectpriority: "setobjectsubpriority", resetobjectpriority: "resetobjectsubpriority", moveobjectoffscreen: "copyobjectxytoperm", setflashradius: "setflashlevel", checkcoins: "checkcoins" };
const CONDITIONS = /^(goto|call)_if_(eq|ne|lt|gt|le|ge)$/;

/** O script do pokeruby no jeito das macros do Emerald: "compare" vira os argumentos do goto_if/call_if que vem depois. */
export function modernize(commands: ScriptCommand[]): ScriptCommand[] {
  const out: ScriptCommand[] = [];
  let compared: string[] | undefined;
  for (const [name, ...args] of commands) {
    if (name === "nop") continue;
    if (name === "compare") {
      compared = args;
      continue;
    }
    if (CONDITIONS.test(name) && args.length === 1 && compared) {
      out.push([name, ...compared, args[0]!]);
      continue;
    }
    const direction = /^(.+?)_(up|down|left|right)$/.exec(name);
    const move = direction && MOVES[direction[1]!];
    out.push([move ? move + "_" + direction[2]! : (COMMANDS[name] ?? name), ...args]);
  }
  return out;
}

/** Todos os scripts e textos do pokeruby em uma versão. */
export async function readRubyScripts(ruby: Source, version: "RUBY" | "SAPPHIRE", maps: string[]): Promise<CampaignScripts> {
  const all: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  const defined = new Set([version, "ENGLISH"]);
  // constants/version.inc: os nomes que valem uma coisa em cada versão (SPECIES_GROUDON_OR_KYOGRE)
  const names = await ruby.read("constants/version.inc");
  const events = await ruby.read("data/event_scripts.s");
  const parse = (text: string) => parseScriptFile((names + "\n" + text).replace(/\.endc\b/g, ".endif"), all, defined);
  parse(events);
  const includesOf = (text: string) => [...text.matchAll(/\.include "(data\/(?:(?:scripts|text)\/[^"]+|(?:item_ball|field_move)_scripts\.inc))"/g)].map((match) => match[1]!);
  const files = new Set([...includesOf(events), ...maps.flatMap((map) => ["data/maps/" + map + "/scripts.inc", "data/maps/" + map + "/text.inc"])]);
  for (const file of files) {
    const text = await ruby.read(file).catch(() => "");
    if (/^data\/text\/(braille|easy_chat)/.test(file)) continue;
    parse(text);
    for (const nested of includesOf(text)) files.add(nested);
  }
  for (const [label, text] of Object.entries(all.texts)) if (text.includes("$")) all.texts[label] = text.slice(0, text.indexOf("$"));
  return all;
}

/** Os lugares que só trocaram de nome no Emerald. */
const PLACES: Record<string, string> = { MAP_SOOTOPOLIS_CITY_HOUSE8: "MAP_SOOTOPOLIS_CITY_LOTAD_AND_SEEDOT_HOUSE", MAP_EVER_GRANDE_CITY_CORRIDOR4: "MAP_EVER_GRANDE_CITY_HALL4", MAP_UNDERWATER4: "MAP_UNDERWATER_ROUTE128" };

/** Os scripts de campo com outro nome no pokeruby (e o golpe escrito em número): valem os do Emerald, que o motor conhece. */
const FIELD: Record<string, string> = { S_PushableBoulder: "EventScript_StrengthBoulder", S_BreakableRock: "EventScript_RockSmash", S_CuttableTree: "EventScript_CutTree" };

/** O que no pokeruby faz menos: ficam os do Emerald, que também abrem a Battle Frontier, a Pokédex Nacional, a parte nova da Safari Zone e o Desert Underpass. */
const EMERALD = new Set(["EverGrandeCity_HallOfFame_EventScript_SetGameClearFlags", "SlateportCity_Harbor_EventScript_FerryAttendant"]);
/** As pessoas de Ruby e Sapphire que um script do Emerald chama pelo nome. */
const PEOPLE: Record<string, string> = { "SlateportCity_Harbor 5": "LOCALID_SLATEPORT_HARBOR_SS_TIDAL" };
/** O que o Emerald faz a mais no fim da mesma cena (o Scott e o Match Call do Birch). */
const EXTRAS: Record<string, ScriptCommand[]> = {
  SlateportCity_OceanicMuseum_2F_EventScript_CaptStern: [
    ["call_if_eq", "VAR_REGISTER_BIRCH_STATE", "0", "SlateportCity_OceanicMuseum_2F_EventScript_ReadyRegisterBirch"],
    ["setvar", "VAR_SLATEPORT_OUTSIDE_MUSEUM_STATE", "1"],
  ],
  SlateportCity_Harbor_EventScript_EvilTeamEscapeScene: [["setflag", "FLAG_HIDE_LILYCOVE_MOTEL_SCOTT"]],
  MossdeepCity_StevensHouse_EventScript_StevenGivesDive: [["setflag", "FLAG_HIDE_MOSSDEEP_CITY_SCOTT"]],
};

type RawMap = Record<string, any>;

/** Um mapa de Ruby e Sapphire por cima do mesmo lugar do Emerald. */
export type EditionMap = Partial<OverworldMap> & Pick<OverworldMap, "id" | "name" | "warps" | "coords" | "bgs"> & { objects: OverworldObject[] };
export interface EditionWorld {
  maps: Record<string, EditionMap>;
  scripts: Record<string, ScriptCommand[]>;
  texts: Record<string, string>;
  next: Record<string, string>;
  /** as falas do Emerald que nesta versão são outras, nos mapas que continuam os do Emerald: rótulo de lá -> rótulo daqui */
  lines: Record<string, string>;
}

/** Os mapas do Emerald em que só a equipe vilã muda de uma versão para a outra. */
const TEAM = /^OBJ_EVENT_GFX_(AQUA|MAGMA)_MEMBER_|^OBJ_EVENT_GFX_(ARCHIE|MAXIE)$/;
/** O líder de Sootopolis é o Wallace; o Juan só existe no Emerald. */
const LEADER = "OBJ_EVENT_GFX_JUAN";
const plain = (text: string) => text.replace(/\\[nlp]/g, " ").replace(/…/g, "...").replace(/--/g, " - ").replace(/\s+/g, " ").trim();

/** data/generated/hoenn/ruby-sapphire.json: a camada de cada versão, que edition.ts põe por cima do mundo do Emerald. */
export async function scrapeRubySapphire(): Promise<void> {
  const cache = path.join(paths.cache, "decomp");
  const folder = path.join(paths.generatedData, "hoenn");
  const [ruby, emerald] = [await DecompSource.open("pokeruby", cache), await DecompSource.open("pokeemerald", cache)];
  const names = await renames(ruby, emerald);
  const base = JSON.parse(await readFile(path.join(folder, "overworld.json"), "utf8")) as OverworldManifest;
  const ours = JSON.parse(await readFile(path.join(folder, "campaign-scripts.json"), "utf8")) as CampaignScripts;
  const layouts = JSON.parse(await readFile(path.join(folder, "ruby-sapphire-layouts.json"), "utf8")) as Record<string, RubyLayout>;
  const wild = JSON.parse(await ruby.read("src/data/wild_encounters.json")) as { wild_encounter_groups: { label: string; encounters: RawMap[] }[] };
  const groups = JSON.parse(await ruby.read("data/maps/map_groups.json")) as Record<string, string[]> & { group_order: string[] };
  const places = groups.group_order.flatMap((group) => groups[group]!);
  const worlds: Record<string, EditionWorld> = {};
  for (const version of ["RUBY", "SAPPHIRE"] as const) {
    const all = await readRubyScripts(ruby, version, places);
    const world: EditionWorld = { maps: {}, scripts: {}, texts: {}, next: {}, lines: {} };
    // dois rótulos seguidos: o primeiro fica vazio e quem o usa quer o script do segundo
    const filled = (label: string): string => (all.texts[label] === undefined && !all.scripts[label]?.length && all.next[label] ? filled(all.next[label]!) : label);
    const own = (label: string) => STORY_MAPS.some((map) => label.startsWith(map + "_"));
    const known = (label: string) => all.scripts[label] !== undefined || all.texts[label] !== undefined || all.next[label] !== undefined;
    /** O rótulo com que o script entra no mundo: o do Emerald nos scripts comuns que os dois têm, ou o do pokeruby com RS_. */
    const labelOf = (label: string) => FIELD[label] ?? (EMERALD.has(label) || !known(label) || (!own(label) && (ours.scripts[label] || ours.texts[label] !== undefined)) ? label : RS + label);
    const queue: string[] = [];
    const use = (from: string) => {
      const label = filled(from);
      const name = labelOf(label);
      if (name === RS + label) queue.push(label);
      return name;
    };
    const token = (arg: string) => {
      if (/^MAP_|^\d/.test(arg)) return PLACES[arg] ?? arg;
      return known(arg) ? use(arg) : (names.get(arg) ?? arg).replace(/^LOCALID_(\d+)$/, "$1");
    };
    for (const name of STORY_MAPS) {
      const raw = JSON.parse(await ruby.read("data/maps/" + name + "/map.json")) as RawMap;
      const drawn = layouts[version === "RUBY" ? name + "_Lava" : name] ?? layouts[name];
      const place = base.maps[raw.id];
      if (!place && !drawn) throw new Error("Mapa de Ruby e Sapphire sem desenho: " + name);
      const objects = ((raw.object_events ?? []) as RawMap[]).map((object, index): OverworldObject => ({
        localId: PEOPLE[name + " " + (index + 1)] ?? String(index + 1),
        gfx: token(String(object.graphics_id)),
        x: Number(object.x),
        y: Number(object.y),
        elevation: Number(object.elevation),
        movement: String(object.movement_type),
        script: token(String(object.script)),
        flag: object.flag && object.flag !== "0" ? token(String(object.flag)) : null,
        trainerType: String(object.trainer_type),
        sight: String(object.trainer_sight_or_berry_tree_id),
        ...(Number(object.movement_range_x) ? { rangeX: Number(object.movement_range_x) } : {}),
        ...(Number(object.movement_range_y) ? { rangeY: Number(object.movement_range_y) } : {}),
      }));
      const tables = wild.wild_encounter_groups.find((group) => group.label === "gWildMonHeaders")!.encounters.find((entry) => entry.map === raw.id && entry.base_label.endsWith(version === "RUBY" ? "_Ruby" : "_Sapphire"));
      const pick = (block?: RawMap) => block && { rate: block.encounter_rate, mons: block.mons.map((mon: RawMap) => ({ min: mon.min_level, max: mon.max_level, species: mon.species })) };
      const encounters = tables ? (Object.fromEntries(Object.entries({ land: pick(tables.land_mons), water: pick(tables.water_mons), fishing: pick(tables.fishing_mons), rockSmash: pick(tables.rock_smash_mons) }).filter(([, table]) => table)) as OverworldEncounters) : null;
      // a seção 66 é a mesma nos dois jogos: MAPSEC_EVIL_TEAM_HIDEOUT aqui, MAPSEC_AQUA_HIDEOUT_OLD no Emerald, que tem a tabela dos nomes
      const weather = place && !drawn ? {} : { type: raw.map_type, mapsec: raw.region_map_section === "MAPSEC_EVIL_TEAM_HIDEOUT" ? "MAPSEC_AQUA_HIDEOUT_OLD" : raw.region_map_section, connections: [], allowCycling: false, allowEscaping: true, allowRunning: true, ...(raw.requires_flash ? { requiresFlash: true as const } : {}) };
      world.maps[raw.id] = {
        id: raw.id,
        name,
        ...weather,
        ...drawn,
        ...(drawn ? { encounters } : {}),
        objects,
        warps: ((raw.warp_events ?? []) as RawMap[]).map((warp) => ({ x: warp.x, y: warp.y, elevation: warp.elevation, dest: PLACES[warp.dest_map] ?? warp.dest_map, destWarp: Number(warp.dest_warp_id) })),
        coords: ((raw.coord_events ?? []) as RawMap[]).filter((coord) => coord.type !== "weather").map((coord) => ({ x: coord.x, y: coord.y, elevation: coord.elevation, script: token(coord.script), var: token(coord.var), value: String(coord.var_value) })),
        bgs: ((raw.bg_events ?? []) as RawMap[]).map((bg) => ({
          type: String(bg.type),
          x: Number(bg.x),
          y: Number(bg.y),
          script: bg.script ? token(String(bg.script)) : null,
          ...(bg.item ? { item: token(String(bg.item)) } : {}),
          ...(bg.flag ? { flag: token(String(bg.flag)) } : {}),
          ...(bg.player_facing_dir ? { facing: String(bg.player_facing_dir) } : {}),
          ...(bg.type === "hidden_item" ? { quantity: Number(bg.quantity ?? 1) || 1, underfoot: String(bg.underfoot) === "true" } : {}),
          ...(bg.secret_base_id ? { secretBase: String(bg.secret_base_id) } : {}),
        })),
      };
      const entry = name + "_MapScripts";
      world.scripts[entry] = (all.scripts[entry] ?? []).map(([op, ...args]) => [op, ...args.map(token)] as ScriptCommand);
    }
    // quem começa escondido nos mapas da história é quem começa escondido no cartucho
    const start = "EventScript_ResetAllMapFlags";
    const hidden = new Set(all.scripts[start]!.filter(([op]) => op === "setflag").map(([, flag]) => token(flag!)));
    const people = new Set(Object.values(world.maps).flatMap((map) => map.objects.map((object) => object.flag!).filter(Boolean)));
    const kept = ours.scripts[start]!.filter(([op, flag]) => op !== "setflag" || !people.has(flag!) || hidden.has(flag!));
    world.scripts[start] = [...[...people].filter((flag) => hidden.has(flag) && !kept.some((command) => command[1] === flag)).map((flag): ScriptCommand => ["setflag", flag]), ...kept];
    const evil = version === "RUBY" ? "MAGMA" : "AQUA";
    const paired = new Set<string>();
    /** Anda junto pelo script do Emerald e pelo do pokeruby, e anota as falas que mudaram. */
    const pair = (mine: string | null | undefined, theirs: string | null | undefined): void => {
      if (!mine || !theirs || paired.has(mine)) return;
      const label = filled(theirs);
      const text = all.texts[label];
      if (ours.texts[mine] !== undefined && text !== undefined) {
        paired.add(mine);
        if (plain(ours.texts[mine]!) === plain(text)) return;
        world.lines[mine] = RS + label;
        world.texts[RS + label] = text;
        return;
      }
      const [a, b] = [ours.scripts[mine], all.scripts[label] && modernize(all.scripts[label]!)];
      const foe = (commands: ScriptCommand[]) => commands.find(([op]) => op.startsWith("trainerbattle"))?.[1];
      // no mesmo lugar pode estar outro treinador
      if (!a || !b || foe(a) !== foe(b) || mine.startsWith("GabbyAndTy")) return;
      paired.add(mine);
      const same = a.length === b.length && a.every(([op], index) => op === b[index]![0]);
      const links = (commands: ScriptCommand[], has: (arg: string) => boolean) => commands.flatMap(([, ...args]) => args.filter(has));
      if (same) a.forEach(([, ...args], index) => args.forEach((arg, at) => pair(arg, b[index]![at + 1])));
      else
        for (const [left, right] of [
          [links(a, (arg) => ours.texts[arg] !== undefined), links(b, (arg) => all.texts[arg] !== undefined)],
          [links(a, (arg) => ours.scripts[arg] !== undefined), links(b, (arg) => all.scripts[arg] !== undefined)],
        ] as const)
          if (left.length === right.length) left.forEach((arg, index) => pair(arg, right[index]));
      if (ours.next[mine] && all.next[label]) pair(ours.next[mine], all.next[label]);
    };
    // primeiro o que tem o mesmo nome nos dois jogos, depois o que está no mesmo lugar
    for (const label of [...Object.keys(all.texts), ...Object.keys(all.scripts)]) if (ours.texts[label] !== undefined || ours.scripts[label]) pair(label, label);
    for (const name of places) {
      if (STORY_MAPS.includes(name)) continue;
      const raw = JSON.parse(await ruby.read("data/maps/" + name + "/map.json")) as RawMap;
      const place = base.maps[raw.id];
      if (!place) continue;
      const at = (list: RawMap[] | undefined, x: number, y: number) => (list ?? []).find((entry) => Number(entry.x) === x && Number(entry.y) === y);
      for (const object of place.objects) pair(object.script, at(raw.object_events, object.x, object.y)?.script);
      for (const bg of place.bgs) pair(bg.script, at(raw.bg_events, bg.x, bg.y)?.script);
      for (const coord of place.coords) pair(coord.script, at(raw.coord_events, coord.x, coord.y)?.script);
      pair(place.name + "_MapScripts", name + "_MapScripts");
      if (!place.objects.some((object) => TEAM.test(object.gfx) || object.gfx === LEADER)) continue;
      const mossdeep = raw.id === "MAP_MOSSDEEP_CITY";
      world.maps[raw.id] = {
        id: raw.id,
        name: place.name,
        // a Team Magma só invade o Space Center no Emerald
        objects: place.objects
          // o nome que world.ts dá a quem não tem LOCALID, pela posição na lista do Emerald
          .map((object, index) => ({ ...object, localId: object.localId ?? "obj" + (index + 1) }))
          .filter((object) => !(mossdeep && TEAM.test(object.gfx)))
          .map((object) => {
            if (object.gfx === LEADER) return { ...object, gfx: "OBJ_EVENT_GFX_WALLACE", script: use("SootopolisCity_Gym_1F_EventScript_Wallace") };
            if (!TEAM.test(object.gfx)) return object;
            const script = at(raw.object_events, object.x, object.y)?.script as string | undefined;
            return { ...object, gfx: object.gfx.replace(/AQUA|MAGMA/, evil), ...(script && script !== "0x0" && known(script) ? { script: use(script) } : {}) };
          }),
        warps: place.warps.map((warp) => (version === "RUBY" && warp.dest === "MAP_AQUA_HIDEOUT_1F" ? { ...warp, dest: "MAP_MAGMA_HIDEOUT_1F" } : warp)),
        coords: place.coords.filter((coord) => !(mossdeep && coord.var === "VAR_MOSSDEEP_CITY_STATE")),
        bgs: place.bgs,
      };
    }
    // a porta do esconderijo em Lilycove é a mesma do Emerald nas duas versões
    const door = base.maps.MAP_LILYCOVE_CITY!.warps.findIndex((warp) => warp.dest === "MAP_AQUA_HIDEOUT_1F");
    for (const map of Object.values(world.maps)) if (/_HIDEOUT_1F$/.test(map.id)) map.warps = map.warps.map((warp) => (warp.dest === "MAP_LILYCOVE_CITY" ? { ...warp, destWarp: door } : warp));
    const seen = new Set<string>();
    while (queue.length) {
      const label = queue.pop()!;
      if (seen.has(label)) continue;
      seen.add(label);
      if (all.texts[label] !== undefined) {
        world.texts[RS + label] = all.texts[label]!;
        continue;
      }
      // o desenho com lava já vem gravado no mapa de Ruby (RUBY_LAYOUTS)
      const commands = modernize(all.scripts[label] ?? []).filter(([name]) => name !== "setmaplayoutindex");
      if (commands.length) world.scripts[RS + label] = commands.map(([name, ...args]) => [name, ...args.map(token)] as ScriptCommand);
      if (EXTRAS[label]) world.scripts[RS + label]!.splice(commands.findLastIndex(([name]) => name.startsWith("release")), 0, ...EXTRAS[label]!);
      const last = commands.at(-1)?.[0];
      if (all.next[label] && !(last && ["end", "return", "goto", "step_end"].includes(last))) world.next[RS + label] = use(all.next[label]!);
    }
    // o chão da Sky Pillar já é rachado: o inteiro é da cena do Rayquaza no Emerald
    for (const floor of ["1F", "2F", "3F", "4F", "5F"]) {
      const label = "SkyPillar_" + floor + "_OnTransition";
      world.scripts[label] = ours.scripts[label]!.filter((command) => !command.includes("VAR_SKY_PILLAR_STATE"));
    }
    // os presentes que no Emerald a pessoa escolhe e no cartucho a versão decide
    const tent: ScriptCommand[] = [["givedecoration", version === "RUBY" ? "DECOR_RED_TENT" : "DECOR_BLUE_TENT"], ["return"]];
    world.scripts.Route110_TrickHouseEnd_EventScript_ChooseTent = tent;
    world.scripts.Route110_TrickHouseEntrance_EventScript_ChooseTent = tent;
    if (version === "RUBY") {
      const lanette = "Route114_LanettesHouse_EventScript_Lanette";
      world.scripts[lanette] = ours.scripts[lanette]!.map((command) => command.map((arg) => (arg === "DECOR_LOTAD_DOLL" ? "DECOR_SEEDOT_DOLL" : arg)) as ScriptCommand);
    }
    // a notícia da TV já diz a cor de quem vaga: a mãe não pergunta
    const news = version === "RUBY" ? "UnknownString_8172C50" : "UnknownString_8172D30";
    world.texts[RS + news] = all.texts[news]!;
    world.lines.PlayersHouse_1F_Text_LatiEmergencyNewsFlash = RS + news;
    const flash = "PlayersHouse_1F_EventScript_GetSSTicketAndSeeLatiTV";
    world.scripts[flash] = ours.scripts[flash]!.filter((command) => !command.includes("PlayersHouse_1F_Text_WhatColorDidTheySay") && !command.includes("MULTI_TV_LATI") && !(command[0] === "copyvar" && command[1] === "VAR_0x8004"));
    worlds[version.toLowerCase()] = world;
    console.log(version + ": " + Object.keys(world.maps).length + " mapas, " + Object.keys(world.scripts).length + " scripts, " + Object.keys(world.texts).length + " textos, " + Object.keys(world.lines).length + " falas trocadas");
  }
  await writeFileAtomic(path.join(folder, "ruby-sapphire.json"), JSON.stringify(worlds));
}
