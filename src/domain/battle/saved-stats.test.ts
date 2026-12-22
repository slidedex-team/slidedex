import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { atLevel } from "../../modules/multibattle/MultiBattleService.js";
import { boxMonToMon, healed } from "../../modules/trainers/TrainerService.js";
import { maxHpOf } from "../evolution/stats.js";
import { useItem } from "../items/use.js";
import { createPokemon } from "../pokemon/create.js";
import { pokemonStats } from "../pokemon/stats.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import { endTurnOrder, sortTurnOrder } from "./actions.js";
import { BattleCore } from "./core.js";
import { freshMultiTurn } from "./effects/multiturn-state.js";
import { WildBattle } from "./engine.js";
import { gainEvs, grantExperience } from "./experience.js";
import { NpcBattle } from "./npc.js";
import type { BattleState, TrainerBattleState } from "./state.js";
import { switchBattler } from "./switching.js";
import { TrainerBattle } from "./trainer.js";
import type { FieldEvent } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };
const CATERPIE = 10;
const PIKACHU = 25;
const MEOWTH = 52;
const SLOWPOKE = 79;
const DITTO = 132;
const SNORLAX = 143;
const DEOXYS = 386;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, moves: moves("splash"), ...overrides };
}

function wild(party: PokemonInstance[], foe: PokemonInstance, adjust: (state: BattleState) => void = () => {}): WildBattle {
  const { battle } = WildBattle.start(data, { party, wild: foe, bag: {}, versionGroup: "firered-leafgreen", environment: "grass", alreadyCaught: () => false, seed: 1234, playerOtId: 1 });
  const state = stateOf(battle);
  adjust(state);
  return WildBattle.restore(data, JSON.stringify(state));
}

const stateOf = (battle: WildBattle) => JSON.parse(battle.serialize()) as BattleState;
const trainerStateOf = (battle: TrainerBattle) => JSON.parse(battle.serialize()) as TrainerBattleState;

function npc(format: "single" | "double", party: PokemonInstance[], foes: PokemonInstance[], adjust: (state: TrainerBattleState) => void = () => {}): NpcBattle {
  const { battle } = NpcBattle.create(data, {
    format,
    player: { id: "u1", name: "Ana", party, otId: 1, bag: {} },
    trainer: { id: "TRAINER_X", name: "Rick", aiFlags: [], party: foes },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    prizeMoney: 100,
    seed: 77,
  });
  const state = trainerStateOf(battle);
  adjust(state);
  return NpcBattle.restore(data, JSON.stringify(state));
}

const statusDamage = (events: readonly FieldEvent[]) => events.flatMap((event) => (event.type === "damage" && event.cause === "status" ? [event.side] : []));
const keys = (events: readonly FieldEvent[]) => events.flatMap((event) => (event.type === "message" ? [event.key] : []));

/** Conta as chamadas de Random() e devolve sempre o mesmo valor. */
function counted(core: BattleCore, value: number): { calls: number } {
  const counter = { calls: 0 };
  core.random = () => {
    counter.calls++;
    return value;
  };
  return counter;
}

// Sono

test("status1 & STATUS1_SLEEP (battle_controller_player.c:1549): a batalha começa com a contagem guardada e não sorteia outra", () => {
  const asleep = stateOf(WildBattle.start(data, { party: [mon(PIKACHU, 20, { status: "sleep", sleepTurns: 4 })], wild: mon(SNORLAX, 20, { status: "sleep", sleepTurns: 3 }), bag: {}, versionGroup: "firered-leafgreen", environment: "grass", alreadyCaught: () => false, seed: 1234, playerOtId: 1 }).battle);
  const awake = stateOf(WildBattle.start(data, { party: [mon(PIKACHU, 20)], wild: mon(SNORLAX, 20), bag: {}, versionGroup: "firered-leafgreen", environment: "grass", alreadyCaught: () => false, seed: 1234, playerOtId: 1 }).battle);
  assert.deepEqual(asleep.sleepTurns, { party: [4], foe: 3 });
  assert.equal(asleep.rng, awake.rng);

  const trainer = trainerStateOf(npc("single", [mon(PIKACHU, 20, { status: "sleep", sleepTurns: 5 })], [mon(SNORLAX, 20)]));
  assert.deepEqual(trainer.trainers[0]!.sleepTurns, [5]);
  assert.equal(trainer.rng, trainerStateOf(npc("single", [mon(PIKACHU, 20)], [mon(SNORLAX, 20)])).rng);
});

test("CANCELLER_ASLEEP (battle_util.c:1288): cada turno dormindo desconta também a contagem que sai com a equipe", () => {
  const battle = wild([mon(PIKACHU, 20, { status: "sleep", sleepTurns: 4 })], mon(SNORLAX, 20));
  assert.equal(battle.submit({ type: "move", moveIndex: 0 }).party[0]!.sleepTurns, 3);
  assert.equal(battle.submit({ type: "move", moveIndex: 0 }).party[0]!.sleepTurns, 2);
});

test("CANCELLER_ASLEEP (battle_util.c:1291): o turno de Sleep Talk não muda a contagem que sai com a equipe", () => {
  const battle = wild([mon(SNORLAX, 20, { status: "sleep", sleepTurns: 4, moves: moves("sleep-talk", "splash") })], mon(PIKACHU, 20));
  const { party } = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(stateOf(battle).sleepTurns.party[0], 3);
  assert.equal(party[0]!.sleepTurns, 4);
});

test("quem já dormia antes de a contagem ser guardada sorteia uma vez só, e batalha salva no meio passa a contagem para a equipe", () => {
  const first = stateOf(wild([mon(PIKACHU, 20, { status: "sleep" })], mon(SNORLAX, 20)));
  const drawn = first.sleepTurns.party[0]!;
  assert.ok(drawn >= 2 && drawn <= 5);
  assert.equal(first.party[0]!.sleepTurns, drawn);

  const old = wild([mon(PIKACHU, 20), mon(SNORLAX, 20)], mon(SNORLAX, 20), (state) => {
    for (const [index, turns] of [4, 2].entries()) {
      state.party[index]!.status = "sleep";
      delete state.party[index]!.sleepTurns;
      state.sleepTurns.party[index] = turns;
    }
    state.volatile.player.partySleepTurns = 5;
  });
  assert.deepEqual(stateOf(old).party.map((instance) => instance.sleepTurns), [5, 2]);
});

// Atributos

test("MonGainEVs (pokemon.c:5512) não chama CalculateMonStats: o EV da batalha só vira atributo ao subir de nível", () => {
  // Meowth (HP 40, IV 31), nível 50: 111 * 50 / 100 + 60 = 115; com 4 EVs seria 112 * 50 / 100 + 60 = 116
  const battle = wild([mon(MEOWTH, 50, { hp: 100, evs: { ...ZERO, hp: 3 }, moves: moves("slash") })], mon(CATERPIE, 2));
  const { party, view } = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(party[0]!.level, 50);
  assert.equal(party[0]!.evs.hp, 4);
  assert.equal(party[0]!.hp, 100);
  assert.equal(view.player.maxHp, 115);
  assert.equal(maxHpOf(data, party[0]!), 115);
});

const pending = (overrides: Partial<PokemonInstance> = {}) => mon(MEOWTH, 50, { evs: { ...ZERO, hp: 4 }, statEvs: { ...ZERO, hp: 3 }, ...overrides });

test("quem chama CalculateMonStats atualiza os atributos: vitamina (pokemon.c:4458), Rare Candy (4169), BoxMonToMon (2181) e o nível da sala", () => {
  assert.equal(maxHpOf(data, pending()), 115);
  const iron = useItem(data, pending({ hp: 100 }), "iron", {});
  assert.ok(iron.ok);
  assert.equal(maxHpOf(data, iron.pokemon), 116);
  assert.equal(iron.pokemon.hp, 101);
  // nível 51 com 4 EVs: 112 * 51 / 100 + 61 = 118
  const candy = useItem(data, pending({ hp: 100 }), "rare-candy", {});
  assert.ok(candy.ok);
  assert.equal(maxHpOf(data, candy.pokemon), 118);
  assert.equal(candy.pokemon.hp, 103);
  assert.equal(maxHpOf(data, boxMonToMon(pending())), 116);
  assert.equal(maxHpOf(data, atLevel(data, pending(), 50)), 116);
});

test("HealPlayerParty (script_pokemon_util.c:17) e poção não recalculam; sem statEvs valem os EVs, como antes da migração", () => {
  assert.equal(maxHpOf(data, healed(data, pending({ hp: 10 }))), 115);
  const potion = useItem(data, pending({ hp: 50 }), "potion", {});
  assert.ok(potion.ok);
  assert.equal(maxHpOf(data, potion.pokemon), 115);
  assert.equal(maxHpOf(data, pending({ statEvs: null })), 116);
});

test("GetDeoxysStat (pokemon.c:6157) refaz os atributos do Deoxys com os EVs de agora; o PS máximo é o guardado", () => {
  // Attack 180: (391 + 63) * 50 / 100 + 5 = 232; PS 50: 131 * 50 / 100 + 60 = 125; na link battle, Attack 150 sem os EVs: 331 * 50 / 100 + 5 = 170
  const deoxys = mon(DEOXYS, 50, { evs: { ...ZERO, hp: 252, attack: 252 }, statEvs: { ...ZERO } });
  const species = data.species(DEOXYS)!;
  assert.equal(pokemonStats(deoxys, species).attack, 232);
  assert.equal(pokemonStats(deoxys, species).hp, 125);
  assert.equal(pokemonStats(deoxys, species, { link: true }).attack, 170);
});

// Cmd_getexp, caso 4

const levelUp = (core: BattleCore, partyIndex: number, party: PokemonInstance[]) =>
  grantExperience(core, partyIndex, 51 ** 3 - party[partyIndex]!.experience, { party, pendingMoves: [], playerOtId: 1 });

test("Cmd_getexp (battle_script_commands.c:3331-3345): na dupla o segundo Pokémon do jogador sobe de nível e fica com o Sp. Def antigo até sair", () => {
  // Meowth, IV 31: Attack 45 vai de 121 * 50 / 100 + 5 = 65 a 121 * 51 / 100 + 5 = 66; Sp. Def 40 vai de 60 a 61
  const near = () => mon(MEOWTH, 50, { experience: 51 ** 3 - 1 });
  const state = trainerStateOf(npc("double", [near(), near(), mon(SNORLAX, 50)], [mon(SNORLAX, 50), mon(SLOWPOKE, 50)]));
  const core = new BattleCore(data, state);
  const party = state.trainers[0]!.party;
  levelUp(core, 0, party);
  levelUp(core, 1, party);
  const field = (stats: StatBlock) => [stats.attack, stats.spDefense];
  assert.deepEqual(field(core.combatant("player").stats), [66, 61]);
  assert.deepEqual(field(core.combatant("player2").stats), [66, 60]);
  assert.deepEqual(field(pokemonStats(party[1]!, data.species(MEOWTH)!)), [66, 61]);
  switchBattler(core, "player2", 2, { voluntary: true });
  switchBattler(core, "player2", 1, { voluntary: true });
  assert.deepEqual(field(core.combatant("player2").stats), [66, 61]);
});

test("Cmd_getexp (battle_script_commands.c:3317-3329): quem sobe de nível transformado volta aos próprios atributos", () => {
  // Ditto (48, IV 31), nível 51: 127 * 51 / 100 + 5 = 69
  const battle = wild([mon(DITTO, 50, { experience: 51 ** 3 - 1 })], mon(SNORLAX, 50), (state) => {
    state.volatile.player.transform = { species: SNORLAX, form: "default", shiny: false, stats: { attack: 130, defense: 85, speed: 50, spAttack: 85, spDefense: 130 }, ivs: { ...PERFECT }, moves: [{ move: "splash", pp: 5 }] };
  });
  const state = stateOf(battle);
  const core = new BattleCore(data, state);
  assert.equal(core.combatant("player").stats.attack, 130);
  levelUp(core, 0, state.party);
  const { hp: _hp, ...stats } = core.combatant("player").stats;
  assert.deepEqual(stats, { attack: 69, defense: 69, speed: 69, spAttack: 69, spDefense: 69 });
});

test("gBattleMons guarda a cópia da entrada: o EV do Deoxys em campo só aparece ao subir de nível", () => {
  const state = stateOf(wild([mon(DEOXYS, 50)], mon(CATERPIE, 2)));
  const core = new BattleCore(data, state);
  const before = core.combatant("player").stats.attack;
  gainEvs(core, state.party[0]!, { ...ZERO, attack: 8 });
  assert.equal(core.combatant("player").stats.attack, before);
  assert.ok(pokemonStats(state.party[0]!, data.species(DEOXYS)!).attack > before);
});

// Ordem do turno

test("GetWhoStrikesFirst (battle_main.c:3487-3490): depois do Struggle o fim de turno usa a prioridade do golpe na última posição escolhida", () => {
  // o Slowpoke é mais lento que o Snorlax; só a prioridade 1 do Quick Attack o põe na frente
  const slow = (pp: number) => mon(SLOWPOKE, 20, { status: "burn", moves: [...moves("splash"), { move: "quick-attack", pp, ppUps: 0 }].map((slot, index) => (index === 0 ? { ...slot, pp: 0 } : slot)) });
  const battle = wild([slow(1)], mon(SNORLAX, 20, { status: "burn" }));
  assert.deepEqual(statusDamage(battle.submit({ type: "move", moveIndex: 1 }).events), ["player", "foe"]);
  const struggled = battle.submit({ type: "move", moveIndex: 1 });
  assert.ok(struggled.events.some((event) => event.type === "move-used" && event.side === "player" && event.move === "struggle"));
  assert.deepEqual(statusDamage(struggled.events), ["player", "foe"]);
});

test("GetWhoStrikesFirst: Struggle desde o primeiro turno usa a posição 0 (chosenMovePositions começa zerado)", () => {
  const battle = wild([mon(SLOWPOKE, 20, { status: "burn", moves: [{ move: "quick-attack", pp: 0, ppUps: 0 }] })], mon(SNORLAX, 20, { status: "burn" }));
  assert.deepEqual(statusDamage(battle.submit({ type: "move", moveIndex: 0 }).events), ["player", "foe"]);
});

const emptied = () => {
  // o Pikachu da direita do treinador cai pelo veneno no fim do turno e não há reserva
  const battle = npc("double", [mon(PIKACHU, 20), mon(SLOWPOKE, 20)], [mon(SNORLAX, 20), mon(PIKACHU, 20, { hp: 1, status: "poison" })]);
  battle.submit("player", { type: "move", moveIndex: 0 });
  battle.submit("player2", { type: "move", moveIndex: 0 });
  const state = trainerStateOf(battle);
  assert.equal(state.positions.foe2, null);
  return state;
};

test("SetActionsAndBattlersTurnOrder (battle_main.c:3602): a posição vazia continua na comparação e o empate com ela gasta um Random()", () => {
  // Pikachu (90, IV 31), nível 20: 211 * 20 / 100 + 5 = 47 dos dois lados
  const actions = [
    { side: "player", kind: "move", slot: 0, move: "splash" },
    { side: "foe", kind: "move", slot: 0, move: "splash" },
    { side: "player2", kind: "move", slot: 0, move: "splash" },
  ] as const;
  for (const [value, expected] of [[0, ["player", "foe", "player2"]], [1, ["player", "foe", "player2"]]] as const) {
    const core = new BattleCore(data, emptied());
    const counter = counted(core, value);
    const order = sortTurnOrder(core, [...actions], 0xffff);
    assert.deepEqual(order.map((action) => action.side), expected);
    assert.equal(counter.calls, 1);
  }
});

test("ENDTURN_ORDER (battle_util.c:485-497): o fim de turno também compara a posição vazia, com os dados de quem caiu", () => {
  const core = new BattleCore(data, emptied());
  core.state.randomTurnNumber = 0xffff;
  const counter = counted(core, 1);
  assert.deepEqual(endTurnOrder(core, []), ["foe2", "player", "foe", "player2"]);
  assert.equal(counter.calls, 1);
});

test("a posição vazia sai da conta quando alguém entra nela", () => {
  const state = emptied();
  state.trainers[1]!.party[1]!.hp = 10;
  const core = new BattleCore(data, state);
  switchBattler(core, "foe2", 1, { voluntary: false });
  assert.equal(state.absent?.foe2, undefined);
  assert.equal(endTurnOrder(core, []).length, 4);
});

// Future Sight e Perish Song com a batalha decidida

const futureSight = (state: BattleState | TrainerBattleState) => {
  state.multiturn = { futureSight: { player: { move: "future-sight", by: "foe", turns: 1, damage: 999 }, foe: null }, wish: { player: null, foe: null }, endTurnOrder: null, late: null };
};
const perish = (state: BattleState | TrainerBattleState, count: number) => {
  state.volatile.player.multiturn = { ...freshMultiTurn(), perishSong: count };
};
const dying = () => mon(SNORLAX, 20, { hp: 1, status: "burn" });

test("BattleTurnPassed (battle_main.c:2965-2969): o selvagem cai no fim do turno e o Perish Song do último Pokémon ainda conta: empate, que é derrota", () => {
  const battle = wild([mon(PIKACHU, 20)], dying(), (state) => perish(state, 0));
  const { events, outcome, party } = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(events.flatMap((event) => (event.type === "faint" ? [event.side] : [])), ["foe", "player"]);
  assert.equal(party[0]!.hp, 0);
  assert.equal(outcome?.type, "blackout");
});

test("BattleTurnPassed: com a contagem ainda acima de 0 sai só a mensagem, e a vitória fica", () => {
  const battle = wild([mon(PIKACHU, 20)], dying(), (state) => perish(state, 2));
  const { events, outcome } = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(keys(events).includes("perish-count"));
  assert.equal(outcome?.type, "foe-fainted");
});

test("BattleTurnPassed: com a batalha decidida nas ações o fim de turno não roda (RunTurnActionsFunctions, battle_main.c:3706)", () => {
  const battle = wild([mon(PIKACHU, 50, { moves: moves("thunderbolt") })], mon(CATERPIE, 2), (state) => perish(state, 0));
  const { events, outcome } = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(!keys(events).includes("perish-count"));
  assert.equal(outcome?.type, "foe-fainted");
});

test("BattleScript_MonTookFutureAttack (battle_scripts_1.s:3461): contra treinador o Future Sight depois da vitória vira empate, sem prêmio", () => {
  const battle = npc("single", [mon(PIKACHU, 20)], [dying()], (state) => {
    futureSight(state);
    // Random() % 100 do teste de acerto: Future Sight tem 90
    state.rng = 1;
  });
  const { events } = battle.submit("player", { type: "move", moveIndex: 0 });
  assert.ok(keys(events).includes("took-future-attack"));
  assert.deepEqual(battle.npcResult, { victory: false, drew: true, prizeMoney: 0, paydayMoney: 0 });
  assert.ok(!keys(events).includes("prize-money"));
});

test("BattleTurnPassed: na batalha entre jogadores o último de cada lado cai no mesmo fim de turno e dá empate", () => {
  const { battle } = TrainerBattle.start(data, {
    format: "double",
    player: [{ id: "u1", name: "Ana", party: [mon(PIKACHU, 20)] }],
    foe: [{ id: "u2", name: "Rick", party: [dying()] }],
    versionGroup: "firered-leafgreen",
    environment: "grass",
    seed: 77,
  });
  const state = trainerStateOf(battle);
  perish(state, 0);
  const restored = TrainerBattle.restore(data, JSON.stringify(state));
  restored.submit("player", { type: "move", moveIndex: 0 });
  const { outcome } = restored.submit("foe", { type: "move", moveIndex: 0 });
  assert.deepEqual(outcome, { type: "draw", reason: "knockout" });
});
