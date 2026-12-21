import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { BattleCore } from "./core.js";
import { requireMove } from "./data.js";
import { calculateBaseDamage } from "./damage.js";
import { MoveContext } from "./move.js";
import type { TrainerBattleState } from "./state.js";
import { TrainerBattle, type TrainerBattleAction, type TrainerTurnResult } from "./trainer.js";
import type { BattlerId, FieldEvent } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, ...overrides };
}

const PIKACHU = 25;
const GEODUDE = 74;
const ZIGZAGOON = 263;
const PIDGEY = 16;
const CLEFAIRY = 35;
const CUBONE = 104;
const GROWLITHE = 58;
const SNORLAX = 143;

interface Teams {
  a: PokemonInstance[];
  b: PokemonInstance[];
  c: PokemonInstance[];
  d: PokemonInstance[];
}

function multi(teams: Teams, seed = 1234) {
  return TrainerBattle.start(data, {
    format: "multi",
    player: [
      { id: "a", name: "Ana", party: teams.a },
      { id: "b", name: "Bia", party: teams.b },
    ],
    foe: [
      { id: "c", name: "Caio", party: teams.c },
      { id: "d", name: "Davi", party: teams.d },
    ],
    versionGroup: "emerald",
    environment: "building",
    seed,
  });
}

/** Quatro Pokémon com velocidades distintas: Pikachu > Zigzagoon > Pidgey > Geodude. */
function speedTeams(overrides: Partial<Record<keyof Teams, Partial<PokemonInstance>>> = {}): Teams {
  return {
    a: [mon(PIKACHU, 50, { moves: moves("splash", "tackle", "thunder-shock", "quick-attack"), ...overrides.a })],
    b: [mon(GEODUDE, 50, { moves: moves("splash", "tackle", "quick-attack", "earthquake"), ...overrides.b })],
    c: [mon(ZIGZAGOON, 50, { moves: moves("splash", "tackle", "follow-me"), ...overrides.c })],
    d: [mon(PIDGEY, 50, { moves: moves("splash", "tackle"), ...overrides.d })],
  };
}

function turn(battle: TrainerBattle, actions: Partial<Record<BattlerId, TrainerBattleAction>>): TrainerTurnResult {
  let last: TrainerTurnResult | undefined;
  for (const [position, action] of Object.entries(actions) as [BattlerId, TrainerBattleAction][]) {
    last = battle.submit(position, action);
  }
  return last!;
}

function of<T extends FieldEvent["type"]>(result: TrainerTurnResult, type: T): Extract<FieldEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<FieldEvent, { type: T }> => event.type === type);
}

function moveOrder(result: TrainerTurnResult): string[] {
  return of(result, "move-used").map((event) => event.side);
}

function stateOf(battle: TrainerBattle): TrainerBattleState {
  return JSON.parse(battle.serialize()) as TrainerBattleState;
}

const splash = { type: "move", moveIndex: 0 } as const;

test("multi: cada treinador manda o primeiro Pokémon e controla a própria posição", () => {
  const { battle, result } = multi(speedTeams());
  assert.deepEqual(
    of(result, "send-out").map((event) => event.side),
    ["foe", "foe2", "player", "player2"],
  );
  assert.equal(result.view.positions.player?.trainer, "a");
  assert.equal(result.view.positions.player2?.trainer, "b");
  assert.equal(result.view.positions.foe2?.trainer, "d");
  assert.deepEqual(
    result.requests.map((request) => [request.position, request.trainer, request.kind]),
    [
      ["player", "a", "action"],
      ["foe", "c", "action"],
      ["player2", "b", "action"],
      ["foe2", "d", "action"],
    ],
  );
  assert.throws(() => battle.submit("player", splash, "b"), /não é do treinador b/);
  const tackle = result.requests[0]!.moves[1]!;
  assert.equal(tackle.targetKind, "SELECTED");
  assert.deepEqual(tackle.targets, ["foe", "foe2", "player2"]);
});

test("ordem dos 4 batalhadores: velocidade, prioridade e Quick Claw", () => {
  const bySpeed = multi(speedTeams()).battle;
  assert.deepEqual(moveOrder(turn(bySpeed, { player: splash, player2: splash, foe: splash, foe2: splash })), ["player", "foe", "foe2", "player2"]);

  const priority = multi(speedTeams()).battle;
  const quick = turn(priority, { player: splash, player2: { type: "move", moveIndex: 2, target: "foe" }, foe: splash, foe2: splash });
  assert.deepEqual(moveOrder(quick), ["player2", "player", "foe", "foe2"]);

  const claw = multi(speedTeams({ b: { heldItem: "quick-claw" } })).battle;
  const state = stateOf(claw);
  state.randomTurnNumber = 0;
  const restored = TrainerBattle.restore(data, JSON.stringify(state));
  assert.deepEqual(moveOrder(turn(restored, { player: splash, player2: splash, foe: splash, foe2: splash })), ["player2", "player", "foe", "foe2"]);
});

test("alvo escolhido e retarget para o parceiro quando a posição ficou vazia", () => {
  const { battle } = multi(speedTeams({ d: { hp: 1 } }));
  const result = turn(battle, {
    player: { type: "move", moveIndex: 1, target: "foe2" },
    player2: { type: "move", moveIndex: 1, target: "foe2" },
    foe: splash,
    foe2: splash,
  });
  const hits = of(result, "damage").filter((event) => event.cause === "move");
  assert.deepEqual(
    hits.map((event) => event.side),
    ["foe2", "foe"],
  );
  assert.equal(result.view.positions.foe2, null, "Davi ficou sem Pokémon: a posição fica vazia");
  assert.equal(result.outcome, undefined);
  assert.deepEqual(
    result.requests.map((request) => request.position),
    ["player", "foe", "player2"],
  );
});

test("Earthquake atinge o parceiro e os dois oponentes sem redução; golpes BOTH são divididos por 2", () => {
  const { battle } = multi(
    speedTeams({
      b: { level: 10, moves: moves("earthquake", "surf", "rock-slide") },
      a: { level: 60 },
      c: { level: 60 },
      d: { species: ZIGZAGOON, level: 60 },
    }),
  );
  const result = turn(battle, { player: splash, player2: { type: "move", moveIndex: 0 }, foe: splash, foe2: splash });
  assert.deepEqual(
    of(result, "damage")
      .filter((event) => event.cause === "move")
      .map((event) => event.side),
    ["player", "foe", "foe2"],
    "selectfirstvalidtarget/jumpifnexttargetvalid: todos menos o usuário, por índice",
  );

  const state = stateOf(battle);
  const core = new BattleCore(data, state);
  const quake = new MoveContext(core, "player2", requireMove(data, "earthquake"), 0, "foe");
  const surf = new MoveContext(core, "player2", requireMove(data, "surf"), 1, "foe");
  const single = calculateBaseDamage({
    attacker: quake.user,
    defender: quake.foe,
    power: 95,
    type: "water",
    critical: false,
    defenderSide: state.sides.foe,
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
  });
  assert.equal(surf.baseDamage(surf.user, surf.foe, 95, "water", false) - 2, Math.trunc((single - 2) / 2));
  const quakeSingle = calculateBaseDamage({
    attacker: quake.user,
    defender: quake.foe,
    power: 100,
    type: "ground",
    critical: false,
    defenderSide: state.sides.foe,
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
  });
  assert.equal(quake.baseDamage(quake.user, quake.foe, 100, "ground", false), quakeSingle);

  state.positions.foe2 = null;
  const alone = new BattleCore(data, state);
  const surfAlone = new MoveContext(alone, "player2", requireMove(data, "surf"), 1, "foe");
  assert.equal(surfAlone.baseDamage(surfAlone.user, surfAlone.foe, 95, "water", false), single, "com um só defensor não há redução");
});

test("Reflect e Light Screen em dupla: 2/3 com dois defensores, 1/2 com um", () => {
  const { battle } = multi(speedTeams({ a: { level: 60 } }));
  const state = stateOf(battle);
  const core = new BattleCore(data, state);
  const tackle = new MoveContext(core, "player", requireMove(data, "tackle"), 1, "foe");
  const raw = tackle.baseDamage(tackle.user, tackle.foe, 35, "normal", false) - 2;
  state.sides.foe.reflect = 5;
  const both = new MoveContext(new BattleCore(data, state), "player", requireMove(data, "tackle"), 1, "foe");
  assert.equal(both.baseDamage(both.user, both.foe, 35, "normal", false) - 2, 2 * Math.trunc(raw / 3));
  assert.equal(both.baseDamage(both.user, both.foe, 35, "normal", true) - 2, raw, "crítico ignora Reflect");
  state.positions.foe2 = null;
  const one = new MoveContext(new BattleCore(data, state), "player", requireMove(data, "tackle"), 1, "foe");
  assert.equal(one.baseDamage(one.user, one.foe, 35, "normal", false) - 2, Math.trunc(raw / 2));

  const special = calculateBaseDamage({
    attacker: one.user,
    defender: one.foe,
    power: 40,
    type: "electric",
    critical: false,
    defenderSide: { reflect: 0, lightScreen: 5, mist: 0, safeguard: 0 },
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
    doubleBattle: true,
    defenderSideCount: 2,
  });
  const plain = calculateBaseDamage({
    attacker: one.user,
    defender: one.foe,
    power: 40,
    type: "electric",
    critical: false,
    defenderSide: null,
    weather: null,
    explosion: false,
    solarBeam: false,
    plusOnField: false,
    minusOnField: false,
  });
  assert.equal(special - 2, 2 * Math.trunc((plain - 2) / 3));
});

test("Follow Me atrai os golpes de alvo único do outro lado", () => {
  const { battle } = multi(speedTeams({ c: { species: CLEFAIRY, moves: moves("splash", "tackle", "follow-me") } }));
  const result = turn(battle, {
    player: { type: "move", moveIndex: 1, target: "foe2" },
    player2: { type: "move", moveIndex: 1, target: "foe2" },
    foe: { type: "move", moveIndex: 2 },
    foe2: splash,
  });
  assert.equal(moveOrder(result)[0], "foe");
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "center-of-attention"));
  assert.deepEqual(
    of(result, "damage")
      .filter((event) => event.cause === "move")
      .map((event) => event.side),
    ["foe", "foe"],
  );
  assert.equal(stateOf(battle).sides.foe.followMe, null, "Follow Me acaba no fim do turno");
});

test("Helping Hand: parceiro causa 1,5x e o efeito some no fim do turno", () => {
  const { battle } = multi(speedTeams({ b: { moves: moves("helping-hand", "tackle") } }));
  const result = turn(battle, {
    player: { type: "move", moveIndex: 1, target: "foe" },
    player2: { type: "move", moveIndex: 0 },
    foe: splash,
    foe2: splash,
  });
  assert.deepEqual(moveOrder(result).slice(0, 2), ["player2", "player"], "Helping Hand tem prioridade +5");
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "ready-to-help"));
  assert.equal(stateOf(battle).volatile.player.helpingHand, false);

  const state = stateOf(battle);
  const core = new BattleCore(data, state);
  const normal = new MoveContext(core, "player", requireMove(data, "tackle"), 1, "foe");
  normal.damageCalc();
  state.volatile.player.helpingHand = true;
  const helped = new MoveContext(new BattleCore(data, state), "player", requireMove(data, "tackle"), 1, "foe");
  helped.damageCalc();
  assert.equal(helped.damage, Math.trunc((normal.damage * 15) / 10));
});

test("Lightning Rod puxa golpes elétricos para o portador", () => {
  const { battle } = multi(speedTeams({ d: { species: CUBONE, abilitySlot: 1, moves: moves("splash") } }));
  const result = turn(battle, {
    player: { type: "move", moveIndex: 2, target: "foe" },
    player2: splash,
    foe: splash,
    foe2: splash,
  });
  assert.ok(of(result, "ability").some((event) => event.side === "foe2" && event.ability === "lightning-rod" && event.message === "took-attack"));
  assert.ok(of(result, "effectiveness").some((event) => event.side === "foe2" && event.effectiveness === 0), "Cubone é imune ao golpe elétrico");
  assert.ok(!of(result, "damage").some((event) => event.side === "foe"));
});

test("Intimidate baixa o Ataque dos dois oponentes ao entrar", () => {
  const { result } = multi(speedTeams({ a: { species: GROWLITHE } }));
  const drops = of(result, "stat-change").filter((event) => event.stat === "attack" && event.stages === -1);
  assert.deepEqual(
    drops.map((event) => event.side),
    ["foe", "foe2"],
  );
  assert.ok(of(result, "ability").some((event) => event.side === "player" && event.ability === "intimidate"));
});

test("desmaio pede substituto ao dono; quem entra não age no turno; o parceiro continua", () => {
  const teams = speedTeams({ c: { hp: 1 } });
  teams.c.push(mon(SNORLAX, 50, { moves: moves("splash", "tackle") }));
  const { battle } = multi(teams);
  const result = turn(battle, {
    player: { type: "move", moveIndex: 1, target: "foe" },
    player2: splash,
    foe: splash,
    foe2: splash,
  });
  assert.equal(battle.awaiting, "switch");
  assert.deepEqual(
    result.requests.map((request) => [request.position, request.trainer, request.kind, request.switchTo]),
    [["foe", "c", "switch", [1]]],
  );
  assert.ok(of(result, "faint").some((event) => event.side === "foe"));
  assert.throws(() => battle.chooseSwitch("foe", 1, "d"), /não é do treinador d/);
  assert.throws(() => battle.submit("player", splash), /esperando "switch"/);

  const next = battle.chooseSwitch("foe", 1, "c");
  assert.deepEqual(of(next, "send-out").map((event) => [event.side, event.partyIndex]), [["foe", 1]]);
  assert.deepEqual(moveOrder(next), ["foe2", "player2"], "Snorlax não usa o golpe escolhido pelo Zigzagoon");
  assert.equal(battle.awaiting, "action");
  assert.equal(next.view.positions.foe?.species, SNORLAX);
});

test("vitória quando todos de um lado não podem lutar", () => {
  const { battle } = multi(speedTeams({ c: { hp: 1 }, d: { hp: 1 } }));
  const result = turn(battle, {
    player: { type: "move", moveIndex: 1, target: "foe" },
    player2: { type: "move", moveIndex: 1, target: "foe2" },
    foe: splash,
    foe2: splash,
  });
  assert.deepEqual(result.outcome, { type: "won", winner: "player", reason: "knockout" });
  assert.equal(battle.awaiting, "finished");
  assert.deepEqual(result.requests, []);
  assert.ok(!result.events.some((event) => event.type === "exp-gained"), "sem EXP em batalha entre treinadores");
});

test("Explosion atinge todos e, se os dois lados caem juntos, é empate", () => {
  const { battle } = multi(
    speedTeams({
      a: { hp: 1 },
      b: { moves: moves("explosion") },
      c: { hp: 1 },
      d: { hp: 1 },
    }),
  );
  const result = turn(battle, { player: splash, player2: { type: "move", moveIndex: 0 }, foe: splash, foe2: splash });
  assert.deepEqual(result.outcome, { type: "draw", reason: "knockout" });
});

test("forfeit como ação vem antes de tudo; forfeit() encerra na hora", () => {
  const { battle } = multi(speedTeams());
  const result = turn(battle, { player: { type: "move", moveIndex: 1, target: "foe" }, player2: { type: "forfeit" }, foe: splash, foe2: splash });
  assert.deepEqual(result.outcome, { type: "won", winner: "foe", reason: "forfeit", forfeitedBy: ["b"] });
  assert.deepEqual(moveOrder(result), []);
  assert.deepEqual(of(result, "forfeit"), [{ type: "forfeit", side: "player", trainer: "b" }]);

  const other = multi(speedTeams()).battle;
  other.submit("player", splash);
  const quit = other.forfeit("d");
  assert.deepEqual(quit.outcome, { type: "won", winner: "player", reason: "forfeit", forfeitedBy: ["d"] });
  assert.throws(() => other.submit("foe", splash), /esperando "finished"/);
});

test("itens da mochila ficam bloqueados por padrão", () => {
  const { battle } = multi(speedTeams());
  const refused = battle.submit("player", { type: "item", item: "potion" });
  assert.ok(refused.events.some((event) => event.type === "message" && event.key === "items-not-allowed"));
  assert.ok(refused.requests.some((request) => request.position === "player"));
});

test("serialize/restore no meio do turno (esperando substituto) continua igual", () => {
  const teams = speedTeams({ c: { hp: 1 } });
  teams.c.push(mon(SNORLAX, 50, { moves: moves("splash", "tackle") }));
  const { battle } = multi(teams, 99);
  battle.submit("player", { type: "move", moveIndex: 1, target: "foe" });
  const partial = TrainerBattle.restore(data, battle.serialize());
  assert.deepEqual(
    partial.requests().map((request) => request.position),
    ["foe", "player2", "foe2"],
    "escolha já feita sobrevive ao restore",
  );
  turn(battle, { player2: { type: "move", moveIndex: 1, target: "foe2" }, foe: splash, foe2: splash });
  assert.equal(battle.awaiting, "switch");
  const saved = battle.serialize();
  const restored = TrainerBattle.restore(data, saved);
  assert.equal(restored.awaiting, "switch");
  const original = battle.chooseSwitch("foe", 1);
  const copy = restored.chooseSwitch("foe", 1);
  assert.deepEqual(copy.events, original.events);
  assert.equal(restored.serialize(), battle.serialize());
  assert.throws(() => TrainerBattle.restore(data, JSON.stringify({ ...JSON.parse(saved), kind: undefined })), /não é de uma batalha entre treinadores/);
});

test("dupla de um treinador: ele controla as duas posições e não pode trocar as duas pelo mesmo Pokémon", () => {
  const { battle, result } = TrainerBattle.start(data, {
    format: "double",
    player: [{ id: "a", party: [mon(PIKACHU, 50, { moves: moves("splash") }), mon(GEODUDE, 50, { moves: moves("splash") }), mon(SNORLAX, 50, { moves: moves("splash") })] }],
    foe: [{ id: "c", party: [mon(ZIGZAGOON, 50, { moves: moves("splash") }), mon(PIDGEY, 50, { moves: moves("splash") })] }],
    versionGroup: "firered-leafgreen",
    environment: "plain",
    seed: 7,
  });
  assert.deepEqual(
    result.requests.map((request) => [request.position, request.trainer]),
    [
      ["player", "a"],
      ["foe", "c"],
      ["player2", "a"],
      ["foe2", "c"],
    ],
  );
  battle.submit("player", { type: "switch", partyIndex: 2 });
  const refused = battle.submit("player2", { type: "switch", partyIndex: 2 });
  assert.ok(refused.events.some((event) => event.type === "message" && event.key === "already-in-battle"));
  const view = battle.view("c");
  assert.equal(view.positions.player?.moves.length, 0, "golpes do oponente ficam ocultos");
  assert.equal(view.trainers[0]!.party[2]!.species, undefined, "equipe do oponente só mostra se desmaiou");
  assert.equal(view.trainers[1]!.party[0]!.species, ZIGZAGOON);
});


const FUZZ_MOVES = ["baton-pass","roar","whirlwind","perish-song","future-sight","explosion","earthquake","surf","thief","trick","knock-off","leech-seed","wrap","mean-look","attract","encore","disable","transform","metronome","mirror-move","assist","sleep-talk","bide","counter","mirror-coat","fly","dig","outrage","uproar","rollout","spikes","reflect","light-screen","sandstorm","helping-hand","follow-me","teeter-dance","magnitude","self-destruct","heal-bell","beat-up","pursuit","rapid-spin","skill-swap","role-play","imprison","snatch","magic-coat","wish","ingrain","memento","destiny-bond","grudge","yawn","lock-on","sheer-cold","pay-day","teleport","tackle","thunderbolt","rock-slide","hyper-beam","solar-beam","razor-wind","protect","substitute","haze","psych-up","swagger","thunder-wave","toxic","rest","spite","curse","safeguard","doom-desire","struggle","sketch","mimic","conversion-2","focus-punch","fake-out","refresh","recycle","stockpile","spit-up","swallow","nightmare","torment","taunt","charge","rain-dance","sunny-day","hail","water-spout","eruption","icy-wind","growl","string-shot","sweet-scent","thrash","petal-dance","triple-kick","double-kick","present","endeavor","pain-split","false-swipe","weather-ball","brick-break","secret-power","nature-power","camouflage","odor-sleuth","block","fissure","horn-drill","guillotine","bind","fire-spin","whirlpool","sand-tomb","clamp","smelling-salt","facade","revenge","superpower","overheat","tickle","cosmic-power","bulk-up","calm-mind","dragon-dance","aromatherapy","water-sport","mud-sport","covet","endure","detect","sing","spore","glare","confuse-ray","flatter","dream-eater","giga-drain","leech-life","absorb","double-edge","volt-tackle","selfdestruct"].filter((m) => data.move(m));
const FUZZ_ITEMS = [null, "leftovers", "quick-claw", "choice-band", "sitrus-berry", "lum-berry", "focus-band", "kings-rock", "shell-bell", "white-herb", "mental-herb", "bright-powder", "scope-lens", null, null];

function randomMultiBattle(seed: number): TrainerBattle {
  const rng = seededRng(seed * 7919);
  const r = (n: number) => {
    rng.next32();
    return Math.floor((rng.next32() / 0x100000000) * n);
  };
  const random = (): PokemonInstance => {
    const species = 1 + r(386);
    const base = createPokemon(data, { species, level: 20 + r(50), versionGroup: "emerald", otId: 1, shiny: false, heldItem: FUZZ_ITEMS[r(FUZZ_ITEMS.length)] ?? null }, seededRng(seed * 31 + species));
    const slots = Array.from({ length: 4 }, () => FUZZ_MOVES[r(FUZZ_MOVES.length)]!).filter((m, i, a) => a.indexOf(m) === i);
    return { ...base, moves: moves(...slots), abilitySlot: r(2) as 0 | 1 };
  };
  const format = r(3) === 0 ? "double" : "multi";
  const team = (n: number) => Array.from({ length: n }, random);
  const sides =
    format === "multi"
      ? { player: [{ id: "a", party: team(1 + r(3)) }, { id: "b", party: team(1 + r(3)) }], foe: [{ id: "c", party: team(1 + r(3)) }, { id: "d", party: team(1 + r(3)) }] }
      : { player: [{ id: "a", party: team(2 + r(3)) }], foe: [{ id: "c", party: team(1 + r(4)) }] };
  let battle = TrainerBattle.start(data, { format, ...sides, versionGroup: "emerald", environment: "grass", seed }).battle;
  for (let step = 0; step < 400 && battle.awaiting !== "finished"; step++) {
    if (step % 7 === 0) battle = TrainerBattle.restore(data, battle.serialize());
    const requests = battle.requests();
    assert.ok(requests.length > 0, `seed ${seed}: sem pedidos em ${battle.awaiting}`);
    const request = requests[r(requests.length)]!;
    if (request.kind === "switch") {
      battle.chooseSwitch(request.position, request.switchTo[r(request.switchTo.length)]!, request.trainer);
      continue;
    }
    if (request.canSwitch && request.switchTo.length > 0 && r(8) === 0) {
      battle.submit(request.position, { type: "switch", partyIndex: request.switchTo[r(request.switchTo.length)]! }, request.trainer);
      continue;
    }
    const usable = request.moves.filter((m) => m.usable);
    const option = usable.length ? usable[r(usable.length)]! : request.moves[0]!;
    const target = option.targets.length ? option.targets[r(option.targets.length)] : undefined;
    battle.submit(request.position, { type: "move", moveIndex: option.moveIndex, ...(target ? { target } : {}) }, request.trainer);
  }
  return battle;
}

test("batalhas aleatórias com posições vazias, Follow Me, Counter e Wish não quebram (regressão)", () => {
  const seeds = [138, 140, 181, 188, 1701, 2372, 2467, ...Array.from({ length: 30 }, (_, i) => i + 1)];
  for (const seed of seeds) assert.doesNotThrow(() => randomMultiBattle(seed), `seed ${seed}`);
});

test("Deoxys na link battle luta com os atributos da forma Normal; fora dela, com os da Attack (GetDeoxysStat, pokemon.c:6163)", () => {
  const deoxys = mon(386, 50, { form: "attack", moves: moves("splash") });
  const link = new BattleCore(data, stateOf(multi(speedTeams({ a: deoxys })).battle));
  assert.deepEqual(link.combatant("player").stats, { hp: 125, attack: 170, defense: 70, speed: 170, spAttack: 170, spDefense: 70 });
  const npcState = { ...stateOf(multi(speedTeams({ a: deoxys })).battle), npc: {} } as TrainerBattleState;
  assert.deepEqual(new BattleCore(data, npcState).combatant("player").stats, { hp: 125, attack: 200, defense: 40, speed: 170, spAttack: 200, spDefense: 40 });
});

test("Magnet Pull do parceiro também prende o Pokémon de Aço (ABILITYEFFECT_CHECK_FIELD_EXCEPT_BATTLER)", () => {
  const MAGNEMITE = 81;
  const STEELIX = 208;
  assert.equal(data.species(MAGNEMITE)!.abilities[0], "magnet-pull");
  const teams = speedTeams();
  teams.a = [mon(MAGNEMITE, 50, { moves: moves("splash") }), mon(PIKACHU, 50, { moves: moves("splash") })];
  teams.b = [mon(STEELIX, 50, { moves: moves("splash") }), mon(GEODUDE, 50, { moves: moves("splash") })];
  const { battle, result } = multi(teams);
  const canSwitch = Object.fromEntries(result.requests.map((request) => [request.position, request.canSwitch]));
  assert.equal(canSwitch.player2, false, "Steelix preso pelo Magnemite do parceiro");
  assert.equal(canSwitch.player, true, "o parceiro do Magnemite não tem Magnet Pull");
  const refused = battle.submit("player2", { type: "switch", partyIndex: 1 });
  assert.ok(of(refused, "ability").some((event) => event.ability === "magnet-pull" && event.side === "player"));
  assert.ok(of(refused, "message").some((event) => event.key === "cant-switch"));
});

test("troca: preso por Wrap recusa sem citar a habilidade do oponente (B_ACTION_SWITCH checa STATUS2_WRAPPED antes de Arena Trap)", () => {
  const DIGLETT = 50;
  assert.equal(data.species(DIGLETT)!.abilities[1], "arena-trap");
  const teams = speedTeams();
  teams.a = [mon(PIKACHU, 50, { moves: moves("splash") }), mon(GEODUDE, 50, { moves: moves("splash") })];
  teams.c = [mon(DIGLETT, 50, { moves: moves("splash"), abilitySlot: 1 })];
  const state = stateOf(multi(teams).battle);
  state.volatile.player.wrap = { turns: 3, move: "wrap", by: "foe" };
  const battle = TrainerBattle.restore(data, JSON.stringify(state));
  const refused = battle.submit("player", { type: "switch", partyIndex: 1 });
  assert.ok(of(refused, "message").some((event) => event.key === "cant-switch"));
  assert.deepEqual(of(refused, "ability"), []);
});
