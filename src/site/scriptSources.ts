import type { ScriptBundle } from "../modules/campaign/world.js";
import type { EditionId } from "../domain/games.js";
import { tradeNamed } from "../modules/campaign/ingameTrades.js";
import { ROAMER_LEVEL, ROAMER_LOCATIONS, roamerSpeciesName } from "../modules/campaign/roamer.js";

/** Um Pokémon que um script do FireRed entrega ou põe para lutar: presente, compra, prêmio, ovo, encontro único, troca ou o cão que vaga. */
export interface ScriptMon {
  kind: "gift" | "purchase" | "prize" | "egg" | "static" | "trade" | "roamer";
  /** o rótulo do script que dá o Pokémon (o prefixo dele diz o mapa) */
  script: string;
  species: string;
  level: number | null;
  /** fichas do Game Corner ou dinheiro, quando custa */
  price?: number;
  /** os que o mesmo givemon pode dar, para a escolha (inicial, Dojo) */
  choices?: string[];
  trade?: { wanted: string; nickname: string; ot: string };
  /** o inicial que faz este cão vagar */
  starter?: string;
  /** o item que o jogador entrega para ganhar (o fóssil do laboratório de Cinnabar) */
  exchange?: string;
}

/** EventScript_*Ball do laboratório do Oak: VAR_TEMP_1 (que vira VAR_STARTER_MON) é 0 no Bulbasaur, 1 no Squirtle e 2 no Charmander. */
export const STARTER_BY_VAR = ["SPECIES_BULBASAUR", "SPECIES_SQUIRTLE", "SPECIES_CHARMANDER"] as const;

/** As especiais que começam a batalha de um setwildbattle sem deixar capturar: StartMarowakBattle põe BATTLE_TYPE_GHOST e a bola desvia (Cmd_handleballthrow). */
const UNCATCHABLE_BATTLES = new Set(["StartMarowakBattle"]);

interface Edge {
  from: string;
  /** `case SPECIES_X, alvo`: por esse caminho a variável do switch vale SPECIES_X */
  species?: string;
}

function predecessors(bundle: ScriptBundle): Map<string, Edge[]> {
  const edges = new Map<string, Edge[]>();
  const add = (to: string, edge: Edge) => edges.set(to, [...(edges.get(to) ?? []), edge]);
  for (const [label, commands] of Object.entries(bundle.scripts)) {
    for (const [command, ...args] of commands) {
      for (const arg of args) if (arg !== label && bundle.scripts[arg]) add(arg, { from: label, ...(command === "case" && args[0]?.startsWith("SPECIES_") ? { species: args[0] } : {}) });
    }
    const next = bundle.next[label];
    if (next && bundle.scripts[next]) add(next, { from: label });
  }
  return edges;
}

/** Os scripts que chegam até `label` (ele mesmo incluído), seguindo goto, call, case e o fim que cai no próximo. */
function reaches(bundle: ScriptBundle, label: string, test: (command: string[]) => boolean): boolean {
  const seen = new Set<string>();
  const queue = [label];
  while (queue.length) {
    const current = queue.shift()!;
    if (seen.has(current)) continue;
    seen.add(current);
    const commands = bundle.scripts[current] ?? [];
    if (commands.some(test)) return true;
    for (const [, ...args] of commands) for (const arg of args) if (bundle.scripts[arg]) queue.push(arg);
    const next = bundle.next[current];
    if (next) queue.push(next);
  }
  return false;
}

/**
 * De onde vem a espécie de um `givemon VAR_X`: volta pelos scripts até um `setvar VAR_X, SPECIES_*`; um `case SPECIES_*` no
 * caminho prende a espécie (no Game Corner o GivePinsir só vale para o Pinsir, que no FireRed ninguém põe na variável).
 */
function resolveSpecies(bundle: ScriptBundle, edges: Map<string, Edge[]>, label: string, variable: string): { species: string; path: string[] }[] {
  const found = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue: { label: string; need?: string; path: string[] }[] = [{ label, path: [label] }];
  while (queue.length) {
    const { label: current, need, path } = queue.shift()!;
    const key = current + "|" + (need ?? "");
    if (seen.has(key)) continue;
    seen.add(key);
    const setter = (bundle.scripts[current] ?? []).find(([command, name, value]) => command === "setvar" && name === variable && value?.startsWith("SPECIES_"));
    if (setter) {
      if ((!need || need === setter[2]) && !found.has(setter[2]!)) found.set(setter[2]!, path);
      continue;
    }
    for (const edge of edges.get(current) ?? []) {
      if (need && edge.species && edge.species !== need) continue;
      queue.push({ label: edge.from, ...(edge.species ?? need ? { need: edge.species ?? need } : {}), path: [...path, edge.from] });
    }
  }
  return [...found].map(([species, path]) => ({ species, path }));
}

/** O preço no caminho até o givemon: `checkmoney N` (₽) ou `checkcoins` com o `goto_if_lt VAR_RESULT, VAR_X` e o valor de VAR_X no script que escolheu. */
function priceOf(bundle: ScriptBundle, path: string[]): { kind: "purchase" | "prize"; price: number } | undefined {
  for (const label of path) {
    const commands = bundle.scripts[label] ?? [];
    const money = commands.find(([command, value]) => command === "checkmoney" && /^\d+$/.test(value ?? ""));
    if (money) return { kind: "purchase", price: Number(money[1]) };
    if (!commands.some(([command]) => command === "checkcoins")) continue;
    const variable = commands.find(([command, left]) => command === "goto_if_lt" && left === "VAR_RESULT")?.[2];
    const setter = bundle.scripts[path[path.length - 1]!]?.find(([command, name, value]) => command === "setvar" && name === variable && /^\d+$/.test(value ?? ""));
    if (setter) return { kind: "prize", price: Number(setter[2]) };
  }
  return undefined;
}

/** O item que se entrega pela espécie no mesmo mapa: um script com `removeitem ITEM_X` que fala dela (bufferspeciesname), como o ShowHelixFossil. */
function exchangeOf(bundle: ScriptBundle, label: string, species: string): string | undefined {
  const prefix = label.split("_EventScript_")[0] + "_EventScript_";
  for (const [other, commands] of Object.entries(bundle.scripts)) {
    if (!other.startsWith(prefix) || !commands.some(([command, , value]) => command === "bufferspeciesname" && value === species)) continue;
    const item = commands.find(([command, value]) => command === "removeitem" && value?.startsWith("ITEM_"))?.[1];
    if (item) return item;
  }
  return undefined;
}

/** Todos os Pokémon que os scripts do FireRed (campaign-scripts.json, o ramo FIRERED do pokefirered) entregam ou põem para lutar. */
export function scriptMons(bundle: ScriptBundle, edition?: EditionId): ScriptMon[] {
  const edges = predecessors(bundle);
  const result: ScriptMon[] = [];
  for (const [label, commands] of Object.entries(bundle.scripts)) {
    commands.forEach(([command, ...args], index) => {
      if (command === "givemon" || command === "giveegg") {
        const [target = "", level] = args;
        const resolved = target.startsWith("SPECIES_") ? [{ species: target, path: [label] }] : resolveSpecies(bundle, edges, label, target);
        const choices = resolved.length > 1 ? resolved.map((entry) => entry.species) : undefined;
        for (const { species, path } of resolved) {
          const price = command === "givemon" ? priceOf(bundle, path) : undefined;
          const exchange = command === "givemon" && !price ? exchangeOf(bundle, label, species) : undefined;
          result.push({ kind: command === "giveegg" ? "egg" : (price?.kind ?? "gift"), script: label, species, level: level ? Number(level) : null, ...(price ? { price: price.price } : {}), ...(choices && !price ? { choices } : {}), ...(exchange ? { exchange } : {}) });
        }
      }
      if ((command === "setwildbattle" || command === "seteventmon") && args[0]?.startsWith("SPECIES_")) {
        if (commands.slice(index + 1).some(([next, name]) => next === "special" && UNCATCHABLE_BATTLES.has(name ?? ""))) return;
        result.push({ kind: "static", script: label, species: args[0], level: Number(args[1]) });
      }
      if (command === "setvar" && args[0] === "VAR_0x8008" && args[1]?.startsWith("INGAME_TRADE_")) {
        const trade = tradeNamed(args[1], edition);
        if (trade && reaches(bundle, label, ([next, name]) => next === "special" && name === "CreateInGameTradePokemon")) {
          result.push({ kind: "trade", script: label, species: trade.given, level: null, trade: { wanted: trade.wanted, nickname: trade.nickname, ot: trade.ot } });
        }
      }
      if (command === "special" && args[0] === "InitRoamer") {
        STARTER_BY_VAR.forEach((starter, value) => result.push({ kind: "roamer", script: label, species: roamerSpeciesName(value), level: ROAMER_LEVEL, starter }));
      }
    });
  }
  return result;
}

/** Os mapas por onde o cão lendário vaga (sRoamerLocations): a primeira coluna de cada linha. */
export const ROAMER_MAPS = ROAMER_LOCATIONS.map((row) => row[0]!);
