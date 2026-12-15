import type { BattleDataSource } from "../../domain/battle/data.js";
import { WildBattle } from "../../domain/battle/engine.js";
import type { BattleAction, BattleEvent, BattleOutcome } from "../../domain/battle/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonDataSource, PokemonInstance } from "../../domain/pokemon/types.js";
import type { Nature } from "../../domain/stats.js";

/**
 * As batalhas de exemplo da Teachy TV (battle_controller_pokedude.c): o Poké Dude luta com Pokémon fixos
 * (sParties_*, todos com IV 0 e machos) e as escolhas dos dois lados vêm de um roteiro (sInputScripts_*). Na
 * BATTLE_TYPE_POKEDUDE nada erra, não há acerto crítico e os efeitos secundários nunca pegam no oponente; aqui a
 * batalha roda no motor normal com uma semente em que tudo sai como no roteiro.
 */

export type TeachyTvDemoId = "battle" | "status" | "matchups" | "catching";

interface DemoMon {
  species: number;
  level: number;
  moves: string[];
  nature: Nature;
}

interface DemoTurn {
  action: BattleAction;
  /** Golpe do oponente (posição na lista dele). */
  foeMove: number;
}

/**
 * Onde a voz do Poké Dude entra (sPokedudeTextScripts_*):
 * - turn: no começo do turno (CONTROLLER_CHOOSEACTION, CHOOSEPOKEMON, CHOOSEMOVE, OPENBAG);
 * - foe-move: antes do "X usou Y!" do oponente (STRINGID_USEDMOVE);
 * - foe-asleep: antes do "X está dormindo profundamente." (STRINGID_PKMNFASTASLEEP);
 * - exp: antes do "X ganhou N pontos de EXP!" (STRINGID_PKMNGAINEDEXP);
 * - end: depois de tudo (CONTROLLER_ENDLINKBATTLE).
 */
export type DemoAnchor = { at: "turn" | "foe-move" | "foe-asleep"; turn: number } | { at: "exp" | "end" };

export interface DemoScript {
  party: DemoMon[];
  foe: DemoMon;
  turns: DemoTurn[];
  outcome: BattleOutcome["type"];
  anchors: DemoAnchor[];
  /** sPokedudeTextScripts_Status: a voz do "envenenado" escurece tudo menos a healthbox do jogador. */
  highlight?: number[];
  /** Semente em que a batalha sai como no roteiro (procurada a partir daqui se o motor mudar). */
  seed: number;
}

const SPECIES = { rattata: 19, pidgey: 16, oddish: 43, poliwag: 60, butterfree: 12, jigglypuff: 39 } as const;

const RATTATA: DemoMon = { species: SPECIES.rattata, level: 15, moves: ["tackle", "tail-whip", "hyper-fang", "quick-attack"], nature: "lonely" };
const ODDISH: DemoMon = { species: SPECIES.oddish, level: 14, moves: ["absorb", "sweet-scent", "poison-powder"], nature: "rash" };

export const TEACHY_TV_DEMOS: Record<TeachyTvDemoId, DemoScript> = {
  battle: {
    party: [RATTATA],
    foe: { species: SPECIES.pidgey, level: 18, moves: ["tackle", "sand-attack", "gust", "quick-attack"], nature: "naughty" },
    turns: [{ action: { type: "move", moveIndex: 2 }, foeMove: 2 }],
    outcome: "foe-fainted",
    anchors: [{ at: "turn", turn: 0 }, { at: "foe-move", turn: 0 }, { at: "turn", turn: 1 }, { at: "exp" }],
    seed: 3,
  },
  status: {
    party: [RATTATA],
    foe: ODDISH,
    turns: [
      { action: { type: "move", moveIndex: 2 }, foeMove: 2 },
      { action: { type: "item", item: "antidote", partyIndex: 0 }, foeMove: 0 },
      { action: { type: "move", moveIndex: 2 }, foeMove: 0 },
    ],
    outcome: "foe-fainted",
    anchors: [{ at: "turn", turn: 1 }, { at: "turn", turn: 1 }, { at: "foe-move", turn: 1 }, { at: "exp" }],
    highlight: [0],
    seed: 10,
  },
  matchups: {
    party: [
      { species: SPECIES.poliwag, level: 15, moves: ["water-gun", "hypnosis", "bubble"], nature: "rash" },
      { species: SPECIES.butterfree, level: 15, moves: ["confusion", "poison-powder", "stun-spore", "sleep-powder"], nature: "rash" },
    ],
    foe: ODDISH,
    turns: [
      { action: { type: "move", moveIndex: 2 }, foeMove: 0 },
      { action: { type: "switch", partyIndex: 1 }, foeMove: 0 },
      { action: { type: "move", moveIndex: 0 }, foeMove: 0 },
    ],
    outcome: "foe-fainted",
    anchors: [{ at: "foe-move", turn: 0 }, { at: "turn", turn: 1 }, { at: "turn", turn: 1 }, { at: "foe-move", turn: 1 }, { at: "turn", turn: 2 }, { at: "turn", turn: 2 }, { at: "exp" }],
    seed: 2,
  },
  catching: {
    party: [{ species: SPECIES.butterfree, level: 15, moves: ["confusion", "poison-powder", "sleep-powder", "stun-spore"], nature: "rash" }],
    foe: { species: SPECIES.jigglypuff, level: 11, moves: ["sing", "defense-curl", "pound"], nature: "careful" },
    turns: [
      { action: { type: "move", moveIndex: 0 }, foeMove: 2 },
      { action: { type: "move", moveIndex: 2 }, foeMove: 2 },
      { action: { type: "item", item: "poke-ball" }, foeMove: 2 },
    ],
    outcome: "caught",
    anchors: [{ at: "turn", turn: 0 }, { at: "turn", turn: 1 }, { at: "foe-asleep", turn: 1 }, { at: "turn", turn: 2 }, { at: "end" }],
    seed: 1,
  },
};

/** Um turno da batalha de exemplo: o estado antes e depois dele e o que aconteceu. */
export interface DemoTurnResult {
  before: string;
  events: BattleEvent[];
  after: string;
}

export interface DemoRun {
  /** Estado logo depois da abertura e os eventos dela (o Pokémon aparece e o Poké Dude manda o dele). */
  start: DemoTurnResult;
  turns: DemoTurnResult[];
  seed: number;
}

type DemoData = BattleDataSource & PokemonDataSource;

function demoMon(data: DemoData, mon: DemoMon): PokemonInstance {
  const rng = seededRng(mon.species * 1000 + mon.level);
  const instance = createPokemon(data, { species: mon.species, level: mon.level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, nature: mon.nature, gender: "male", fixedIv: 0 }, rng);
  // SetMonMoveSlot: os golpes do roteiro, com o PP cheio; a habilidade é a primeira da espécie
  const moves = mon.moves.map((name) => ({ move: name, pp: data.move(name)!.pp, ppUps: 0 }));
  return { ...instance, abilitySlot: 0, moves: moves as PokemonInstance["moves"] };
}

const MAX_TURNS = 8;

/** Roda a batalha com uma semente; devolve os turnos se tudo saiu como no roteiro da BATTLE_TYPE_POKEDUDE. */
export function runDemo(data: DemoData, script: DemoScript, seed: number): DemoRun | null {
  const { battle, result } = WildBattle.start(data, {
    party: script.party.map((mon) => demoMon(data, mon)),
    wild: demoMon(data, script.foe),
    bag: { antidote: 1, potion: 1, "poke-ball": 5, "great-ball": 1, "nest-ball": 1 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => true,
    seed,
  });
  const turns: DemoTurnResult[] = [];
  const start: DemoTurnResult = { before: "", events: result.events, after: battle.serialize() };
  let state = battle;
  for (let index = 0; index < MAX_TURNS && state.awaiting === "action"; index++) {
    const step = script.turns[Math.min(index, script.turns.length - 1)]!;
    const before = state.serialize();
    const outcome = state.submit(step.action);
    if (!fits(outcome.events, step, script)) return null;
    turns.push({ before, events: outcome.events, after: state.serialize() });
    if (state.outcome) break;
  }
  if (state.outcome?.type !== script.outcome) return null;
  if (turns.length < script.turns.length) return null;
  return { start, turns, seed };
}

function fits(events: BattleEvent[], step: DemoTurn, script: DemoScript): boolean {
  const foeMove = script.foe.moves[step.foeMove];
  for (const event of events) {
    if (event.type === "damage" && event.critical) return false;
    if (event.type === "move-missed" || event.type === "move-failed") return false;
    if (event.type === "move-used" && event.side === "foe" && event.move !== foeMove) return false;
    if ((event.type === "flinch" || event.type === "confused" || event.type === "stat-change") && event.side === "foe") return false;
    if (event.type === "faint" && event.side === "player") return false;
    if (event.type === "ball-thrown" && !event.caught) return false;
  }
  return true;
}

const cache = new Map<TeachyTvDemoId, DemoRun>();

/** A batalha de exemplo do programa (a mesma para todo mundo). */
export function teachyTvDemo(data: DemoData, id: TeachyTvDemoId): DemoRun {
  const known = cache.get(id);
  if (known) return known;
  const script = TEACHY_TV_DEMOS[id];
  for (let seed = script.seed; seed < script.seed + 50000; seed++) {
    const run = runDemo(data, script, seed);
    if (run) {
      cache.set(id, run);
      return run;
    }
  }
  throw new Error("Nenhuma semente reproduz a batalha de exemplo " + id);
}
