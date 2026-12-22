import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../shared/paths.js";
import { loadCatalog } from "./catalog.js";
import { itemDetail, moveDetail, pokemonDetail } from "./catalogData.js";

/**
 * Comparador do que a API do site devolve (pokemonDetail, moveDetail e itemDetail, os mesmos de /api/pokemon, /api/golpes
 * e /api/itens) com o C do pokefirered, lido direto dos arquivos, sem passar pelo scraper. O decomp vem de
 * POKEFIRERED_DIR (um clone do pret/pokefirered) ou do cache do scraper (.cache/decomp/pokefirered/<commit>); sem
 * ele, os testes ficam pulados.
 */

const meta = JSON.parse(readFileSync(path.join(paths.gen3Data, "meta.json"), "utf8")) as { sources: { pokefirered: string } };
const commit = meta.sources.pokefirered.split("/").pop()!;
const DECOMP = process.env.POKEFIRERED_DIR ?? path.join(paths.cache, "decomp", "pokefirered", commit);
const FILES = [
  "include/constants/species.h",
  "include/constants/moves.h",
  "include/constants/abilities.h",
  "src/data/pokemon/species_info.h",
  "src/data/pokemon/pokedex_entries.h",
  "src/data/pokemon/level_up_learnsets.h",
  "src/data/pokemon/level_up_learnset_pointers.h",
  "src/data/pokemon/tmhm_learnsets.h",
  "src/data/pokemon/tutor_learnsets.h",
  "src/data/pokemon/egg_moves.h",
  "src/data/pokemon/evolution.h",
  "src/data/battle_moves.h",
  "src/move_descriptions.c",
  "src/data/text/abilities.h",
  "src/data/items.json",
  "src/pokemon.c",
];
const missing = FILES.filter((file) => !existsSync(path.join(DECOMP, file)));
const skip = missing.length ? "sem o pokefirered em " + DECOMP + " (falta " + missing[0] + "); aponte POKEFIRERED_DIR para um clone" : false;
const read = (file: string) => readFileSync(path.join(DECOMP, file), "utf8").replace(/\r\n/g, "\n");

/** O ramo do FireRed (e da primeira revisão) dos #if do decomp. */
const fireRed = (source: string) => source.replace(/^[ \t]*#if (?:defined\(FIRERED\)|REVISION == 0)\n([\s\S]*?)^[ \t]*#(?:elif[^\n]*|else)\n[\s\S]*?^[ \t]*#endif\n/gm, "$1");

const catalog = await loadCatalog();
const data = catalog.data;
const defines = new Map<string, number>();
const speciesOf = (constant: string) => catalog.species.find((species) => species.gen3Index === defines.get(constant));
const moveOf = (constant: string) => data.allMoves.find((move) => move.id === defines.get(constant))?.name ?? constant;
const fact = (facts: { nome: string; valor: string }[], name: string) => facts.find((entry) => entry.nome === name)?.valor;
/**
 * O texto do jogo numa linha, para comparar com o da PokéAPI: as quebras viram espaço, o apóstrofo é um só, o
 * {POKEBLOCK} do charmap vira a palavra e o hífen não conta (a PokéAPI às vezes perde o do fim da linha).
 */
const plain = (text: string | undefined) =>
  (text ?? "").replace(/[’‘]/g, "'").replace(/\{POKEBLOCK\}/g, "POKéBLOCK").replace(/\\n|\n|\f/g, " ").replace(/-\s*/g, " ").replace(/\s+/g, " ").trim();
const strings = (body: string) => [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]).join("");

if (!skip) {
  for (const file of FILES.slice(0, 3)) {
    for (const [, name, value] of read(file).matchAll(/^#define\s+(\w+)\s+(\S+)/gm)) {
      const number = /^\d+$/.test(value!) ? Number(value) : /^0x[0-9a-f]+$/i.test(value!) ? parseInt(value!, 16) : defines.get(value!);
      if (number !== undefined) defines.set(name!, number);
    }
  }
}

/** Junta as diferenças para o assert mostrar todas de uma vez. */
function differences(check: (compare: (what: string, site: unknown, game: unknown) => void) => void): string[] {
  const found: string[] = [];
  check((what, site, game) => {
    if (JSON.stringify(site) !== JSON.stringify(game)) found.push(what + ": site " + JSON.stringify(site) + ", jogo " + JSON.stringify(game));
  });
  return found;
}

test("Pokédex do site x species_info.h: atributos, tipos, habilidades, captura, EXP, EVs, amizade, crescimento, ovo, gênero e itens", { skip }, () => {
  const deoxys = Object.fromEntries([...read("src/pokemon.c").matchAll(/\[STAT_(\w+)\]\s*= (\d+)/g)].slice(0, 6).map((match) => [match[1], Number(match[2])]));
  let count = 0;
  const found = differences((compare) => {
    for (const [, constant, body] of read("src/data/pokemon/species_info.h").matchAll(/\[(SPECIES_\w+)\] =\s*\{\n([\s\S]*?)\n    \},/g)) {
      const species = speciesOf(constant!);
      if (!species) continue;
      count++;
      const field = (name: string) => new RegExp("\\." + name + " = (\\{[^}]*\\}|[^,\\n]+)").exec(body!)![1]!.trim();
      const pair = (name: string) => /\{(\w+), (\w+)\}/.exec(field(name))!.slice(1);
      const detail = pokemonDetail(catalog, species);
      const name = species.name;
      // FireRed: o Deoxys usa a forma Attack (sDeoxysBaseStats, pokemon.c:1642)
      const base = species.dex === 386 ? [deoxys.HP, deoxys.ATK, deoxys.DEF, deoxys.SPEED, deoxys.SPATK, deoxys.SPDEF] : ["baseHP", "baseAttack", "baseDefense", "baseSpeed", "baseSpAttack", "baseSpDefense"].map((key) => Number(field(key)));
      compare(name + " atributos", detail.atributos.map((stat) => stat.valor), base);
      compare(name + " tipos", detail.tipos, [...new Set(pair("types").map((type) => type.slice(5).toLowerCase()))]);
      compare(name + " habilidades", detail.habilidades.map((ability) => ability.nome), [...new Set(pair("abilities").filter((ability) => ability !== "ABILITY_NONE"))].map((ability) => data.allAbilities.find((entry) => entry.id === defines.get(ability))!.displayName));
      compare(name + " captura", fact(detail.dados, "Captura"), field("catchRate") + " de 255");
      compare(name + " EXP base", fact(detail.dados, "Experiência base"), field("expYield"));
      compare(name + " amizade", fact(detail.dados, "Amizade inicial"), field("friendship"));
      compare(name + " crescimento", species.growthRate, field("growthRate").slice(7).toLowerCase().replace(/_/g, "-"));
      compare(name + " grupos de ovo", species.eggGroups, [...new Set(pair("eggGroups").map((group) => (group === "EGG_GROUP_UNDISCOVERED" ? "no-eggs-discovered" : group.slice(10).toLowerCase().replace(/_/g, "-"))))]);
      const evs = ["HP", "Attack", "Defense", "Speed", "SpAttack", "SpDefense"].map((key) => Number(field("evYield_" + key)));
      compare(name + " EVs", [species.evYield.hp, species.evYield.attack, species.evYield.defense, species.evYield.speed, species.evYield.spAttack, species.evYield.spDefense], evs);
      // TryProduceOrHatchEgg (daycare.c:1157): um ciclo a cada 256 passos e o ovo choca no ciclo depois do 0
      const cycles = Number(field("eggCycles"));
      compare(name + " eclosão", fact(detail.dados, "Eclosão"), (cycles * 256 + 1).toLocaleString("pt-BR") + " a " + ((cycles + 1) * 256).toLocaleString("pt-BR") + " passos");
      const ratio = field("genderRatio");
      const female = ratio === "MON_MALE" ? 0 : ratio === "MON_FEMALE" ? 100 : ratio === "MON_GENDERLESS" ? null : Number(/PERCENT_FEMALE\(([\d.]+)\)/.exec(ratio)![1]);
      compare(name + " gênero", fact(detail.dados, "Gênero"), female === null ? "Sem gênero" : "♂ " + (100 - female) + "% · ♀ " + female + "%");
      // SetWildMonHeldItem (pokemon.c:6032): 50% o comum, 5% o raro e, com o mesmo nas duas vagas, sempre
      const item = (key: string) => (field(key) === "ITEM_NONE" ? null : catalog.itemByConstant.get(field(key))!.name);
      const common = item("itemCommon");
      const rare = item("itemRare");
      const held = common && common === rare ? [["Sempre (100%)", common]] : [...(common ? [["Comum (50%)", common]] : []), ...(rare ? [["Raro (5%)", rare]] : [])];
      compare(name + " itens", detail.itens.map((entry) => [entry.chance, entry.slug]), held);
    }
  });
  assert.equal(count, 386);
  assert.deepEqual(found, []);
});

test("Pokédex do site x pokedex_entries.h: altura e peso", { skip }, () => {
  let count = 0;
  const found = differences((compare) => {
    for (const [, name, body] of read("src/data/pokemon/pokedex_entries.h").matchAll(/\[NATIONAL_DEX_(\w+)\] =\s*\{\n([\s\S]*?)\n    \},/g)) {
      const species = speciesOf("SPECIES_" + name);
      if (!species) continue;
      count++;
      const detail = pokemonDetail(catalog, species);
      compare(species.name + " altura", fact(detail.dados, "Altura"), (Number(/\.height = (\d+)/.exec(body!)![1]) / 10).toLocaleString("pt-BR") + " m");
      compare(species.name + " peso", fact(detail.dados, "Peso"), (Number(/\.weight = (\d+)/.exec(body!)![1]) / 10).toLocaleString("pt-BR") + " kg");
    }
  });
  assert.equal(count, 386);
  assert.deepEqual(found, []);
});

test("Pokédex do site x learnsets do FireRed: por nível, TM/HM (com o número), tutores e golpes de ovo", { skip }, () => {
  const levelUp = new Map<string, string[]>();
  for (const [, label, body] of fireRed(read("src/data/pokemon/level_up_learnsets.h")).matchAll(/static const u16 (\w+)\[\] = \{([\s\S]*?)\};/g)) {
    levelUp.set(label!, [...body!.matchAll(/LEVEL_UP_MOVE\(\s*(\d+),\s*(MOVE_\w+)\)/g)].map((match) => (Number(match[1]) <= 1 ? "Início" : match[1]) + " " + moveOf(match[2]!)));
  }
  const tutorText = read("src/data/pokemon/tutor_learnsets.h");
  const eggText = read("src/data/pokemon/egg_moves.h");
  const eggMoves = new Map([...eggText.matchAll(/^\s+egg_moves\((\w+),([\s\S]*?)\)/gm)].map((match) => [speciesOf("SPECIES_" + match[1])!.name, [...match[2]!.matchAll(/MOVE_\w+/g)].map((move) => moveOf(move[0])).sort()]));
  // CapeBrinkGetMoveToTeachLeadPokemon (field_specials.c:2219): o golpe máximo de cada inicial no Cape Brink
  const capeBrink: Record<string, string> = { venusaur: "frenzy-plant", charizard: "blast-burn", blastoise: "hydro-cannon" };
  const checked = { levelUp: 0, machine: 0, tutor: 0 };
  const found = differences((compare) => {
    for (const [, constant, label] of read("src/data/pokemon/level_up_learnset_pointers.h").matchAll(/\[(SPECIES_\w+)\] = (\w+)/g)) {
      const species = speciesOf(constant!);
      if (!species) continue;
      checked.levelUp++;
      const moves = pokemonDetail(catalog, species).golpes;
      compare(species.name + " por nível", moves?.nivel.map((entry) => entry.quando + " " + entry.golpe.slug), levelUp.get(label!));
      compare(species.name + " ovo", (moves?.ovo ?? []).map((move) => move.slug).sort(), eggMoves.get(species.name) ?? []);
    }
    for (const [, constant, body] of read("src/data/pokemon/tmhm_learnsets.h").matchAll(/\[(SPECIES_\w+)\]\s*= TMHM_LEARNSET\((0|[\s\S]*?\))\),?\n/g)) {
      const species = speciesOf(constant!);
      if (!species) continue;
      checked.machine++;
      const shown = (pokemonDetail(catalog, species).golpes?.maquina ?? []).map((entry) => entry.item + " " + entry.golpe.slug).sort();
      compare(species.name + " TM/HM", shown, [...body!.matchAll(/TMHM\((\w+)\)/g)].map((match) => match[1]!.slice(0, 4).toLowerCase() + " " + moveOf("MOVE_" + match[1]!.slice(5))).sort());
    }
    for (const [, constant, body] of tutorText.matchAll(/\[(SPECIES_\w+)\] = ([^;[]*?)(?=,\s*\n\s*(?:\[|\}))/g)) {
      const species = speciesOf(constant!);
      if (!species) continue;
      checked.tutor++;
      const shown = (pokemonDetail(catalog, species).golpes?.tutor ?? []).map((move) => move.slug).sort();
      compare(species.name + " tutor", shown, [...[...body!.matchAll(/TUTOR\((MOVE_\w+)\)/g)].map((match) => moveOf(match[1]!)), ...(capeBrink[species.name] ? [capeBrink[species.name]!] : [])].sort());
    }
  });
  assert.deepEqual(checked, { levelUp: 386, machine: 386, tutor: 386 });
  assert.ok(eggMoves.size > 100);
  assert.deepEqual(found, []);
});

test("evoluções do site x evolution.h: quem, para quem, o método e o nível ou item", { skip }, () => {
  const game: string[] = [];
  for (const [, constant, body] of read("src/data/pokemon/evolution.h").matchAll(/\[(SPECIES_\w+)\]\s*= \{([\s\S]*?)\}\},?/g)) {
    for (const [, method, param, target] of body!.matchAll(/\{(EVO_\w+),\s*(\w+),\s*(SPECIES_\w+)/g)) {
      const value = param!.startsWith("ITEM_") ? catalog.itemByConstant.get(param!)!.name : param;
      game.push(speciesOf(constant!)!.name + " > " + speciesOf(target!)!.name + " " + method!.slice(4).toLowerCase().replace(/_/g, "-") + " " + value);
    }
  }
  const site = catalog.species.flatMap((species) => data.evolutionsFrom(species.dex).map((evolution) => species.name + " > " + data.species(evolution.to)!.name + " " + evolution.method + " " + (evolution.item ?? evolution.param)));
  assert.ok(game.length > 180);
  assert.deepEqual(site.sort(), game.sort());
});

test("golpes do site x battle_moves.h e move_descriptions.c: poder, precisão, PP, tipo, prioridade, alvo, chance, contato e descrição", { skip }, () => {
  const source = read("src/move_descriptions.c");
  const texts = new Map([...source.matchAll(/const u8 (\w+)\[\] = _\(([\s\S]*?)\);/g)].map((match) => [match[1]!, strings(match[2]!)]));
  const pointer = new Map([...source.matchAll(/\[(MOVE_\w+)\s*- 1\] = (\w+)/g)].map((match) => [match[1]!, match[2]!]));
  let count = 0;
  const found = differences((compare) => {
    for (const [, constant, body] of read("src/data/battle_moves.h").matchAll(/\[(MOVE_\w+)\] =\s*\{\n([\s\S]*?)\n    \},/g)) {
      if (constant === "MOVE_NONE") continue;
      const move = catalog.moveByName.get(moveOf(constant!));
      if (!move) {
        compare(constant + " na lista", null, constant);
        continue;
      }
      count++;
      const field = (name: string) => new RegExp("\\." + name + " = ([^,\\n]+)").exec(body!)![1]!.trim();
      const detail = moveDetail(catalog, move);
      const [power, accuracy, pp, priority, chance] = ["power", "accuracy", "pp", "priority", "secondaryEffectChance"].map((name) => Number(field(name))) as [number, number, number, number, number];
      const flags = field("flags");
      compare(move.name + " poder", fact(detail.dados, "Poder"), power > 1 ? String(power) : power === 1 ? "Variável" : "–");
      compare(move.name + " precisão", fact(detail.dados, "Precisão"), accuracy ? accuracy + "%" : "Não erra");
      compare(move.name + " PP", fact(detail.dados, "PP"), pp + " (máximo " + (pp + Math.floor((pp * 60) / 100)) + ")");
      compare(move.name + " prioridade", fact(detail.dados, "Prioridade"), priority > 0 ? "+" + priority : String(priority));
      compare(move.name + " tipo", detail.tipo, field("type").slice(5).toLowerCase());
      compare(move.name + " alvo", move.target, field("target").slice(12));
      compare(move.name + " efeito", "EFFECT_" + move.effect, field("effect"));
      compare(move.name + " chance", detail.chance, chance || null);
      compare(move.name + " contato", fact(detail.dados, "Contato"), [flags.includes("FLAG_MAKES_CONTACT") ? "Faz contato" : "Não faz contato", flags.includes("FLAG_PROTECT_AFFECTED") ? "Bloqueado por Protect" : "Passa por Protect"].join(" · "));
      compare(move.name + " descrição", plain(move.flavorText["firered-leafgreen"]), plain(texts.get(pointer.get(constant!)!)));
    }
  });
  assert.equal(count, 354);
  assert.deepEqual(found, []);
});

test("habilidades do site x abilities.h: o texto de cada uma", { skip }, () => {
  const source = read("src/data/text/abilities.h");
  const texts = new Map([...source.matchAll(/static const u8 (\w+)\[\] = _\("((?:[^"\\]|\\.)*)"\);/g)].map((match) => [match[1]!, match[2]!]));
  let count = 0;
  const found = differences((compare) => {
    for (const [, constant, label] of source.matchAll(/\[(ABILITY_\w+)\] = (s\w+Description)/g)) {
      if (constant === "ABILITY_NONE") continue;
      count++;
      const ability = data.allAbilities.find((entry) => entry.id === defines.get(constant!));
      compare(constant + " texto", plain(ability?.description), plain(texts.get(label!)));
    }
  });
  assert.equal(count, 77);
  assert.deepEqual(found, []);
});

test("itens do site x items.json: preço, venda, bolso, uso em batalha, efeito segurando e texto da mochila", { skip }, () => {
  const items = (JSON.parse(read("src/data/items.json")) as { items: { itemId: string; english: string; price: number; description_english: string; battleUsage: number; holdEffect: string; pocket: string }[] }).items.filter((item) => item.itemId !== "ITEM_NONE" && item.english !== "????????");
  const money = (value: number) => "₽" + value.toLocaleString("pt-BR");
  // os Poké Marts: o pokemart de cada mapa (data/maps/*/scripts.inc) e a lista .2byte ITEM_* até o ITEM_NONE
  const marts = new Set<string>();
  for (const map of readdirSync(path.join(DECOMP, "data/maps"))) {
    const file = path.join("data/maps", map, "scripts.inc");
    if (!existsSync(path.join(DECOMP, file))) continue;
    const source = read(file);
    for (const [, label] of source.matchAll(/^\s+pokemart (\w+)/gm)) {
      const block = new RegExp("^" + label + "::\\n([\\s\\S]*?)\\.2byte ITEM_NONE", "m").exec(source)?.[1] ?? "";
      for (const [, constant] of block.matchAll(/\.2byte (ITEM_\w+)/g)) marts.add(constant!);
    }
  }
  assert.ok(marts.has("ITEM_POKE_BALL") && !marts.has("ITEM_NUGGET"));
  const pockets: Record<string, string> = { POCKET_ITEMS: "items", POCKET_KEY_ITEMS: "key-items", POCKET_POKE_BALLS: "poke-balls", POCKET_TM_CASE: "tm-hm", POCKET_BERRY_POUCH: "berries" };
  const found = differences((compare) => {
    for (const entry of items) {
      const item = catalog.itemByConstant.get(entry.itemId);
      if (!item || !catalog.items.includes(item)) {
        compare(entry.itemId + " na lista", null, entry.itemId);
        continue;
      }
      const detail = itemDetail(catalog, item);
      const tile = (name: string) => detail.quadros.find((quadro) => quadro.nome === name)?.valor;
      compare(item.name + " preço", tile("Preço na loja"), !entry.price ? "Não está à venda" : marts.has(entry.itemId) ? money(entry.price) : "Nenhuma loja vende");
      compare(item.name + " venda", tile("Vende por"), entry.price ? money(Math.floor(entry.price / 2)) : "Não dá para vender");
      compare(item.name + " bolso", item.pocket, pockets[entry.pocket]);
      if (tile("Em batalha") !== undefined && item.pocket !== "poke-balls") compare(item.name + " em batalha", tile("Em batalha"), entry.battleUsage ? "Pode ser usado" : "Não pode ser usado");
      if (tile("Segurando") !== undefined) compare(item.name + " segurando", tile("Segurando"), entry.holdEffect !== "HOLD_EFFECT_NONE" ? "Tem efeito" : "Sem efeito");
      compare(item.name + " texto", plain(item.flavorText["firered-leafgreen"]), plain(entry.description_english));
    }
    const fireRed = new Set(items.map((entry) => entry.itemId));
    for (const item of catalog.items) if (!fireRed.has(item.constant)) compare(item.constant + " fora do FireRed", item.constant, null);
  });
  assert.deepEqual(found, []);
});
