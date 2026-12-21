import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { freshMultiTurn, type MultiTurnVolatile } from "./effects/multiturn.js";
import { WildBattle } from "./engine.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, Side, TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 31 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", heldItem: null, status: null, ...overrides };
}

function start(overrides: Partial<WildBattleInput>, seed = 7): WildBattle {
  return WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(213, 50, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed,
    playerOtId: 1,
    ...overrides,
  }).battle;
}

function edit(battle: WildBattle, mutate: (state: BattleState) => void): WildBattle {
  const state = JSON.parse(battle.serialize()) as BattleState;
  mutate(state);
  return WildBattle.restore(data, JSON.stringify(state));
}

function stateOf(battle: WildBattle): BattleState {
  return JSON.parse(battle.serialize()) as BattleState;
}

function mt(state: BattleState, side: Side): MultiTurnVolatile {
  state.volatile[side].multiturn ??= freshMultiTurn();
  return state.volatile[side].multiturn;
}

/** Precisão +6: golpes com 34% ou mais nunca erram. */
function sureHit(battle: WildBattle, side: Side = "player"): WildBattle {
  return edit(battle, (state) => {
    state.volatile[side].stages.accuracy = 6;
  });
}

function of<T extends BattleEvent["type"]>(result: TurnResult, type: T): Extract<BattleEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
}

function messages(result: TurnResult, key: string): Extract<BattleEvent, { type: "message" }>[] {
  return of(result, "message").filter((event) => event.key === key);
}

function has(result: TurnResult, key: string): boolean {
  return messages(result, key).length > 0;
}

function used(result: TurnResult, side: Side): string[] {
  return of(result, "move-used")
    .filter((event) => event.side === side)
    .map((event) => event.move);
}

function damageTo(result: TurnResult, side: Side, cause: string = "move"): number[] {
  return of(result, "damage")
    .filter((event) => event.side === side && event.cause === cause)
    .map((event) => event.amount);
}

function failed(result: TurnResult, side: Side): boolean {
  return of(result, "move-failed").some((event) => event.side === side);
}

const move = (index: number) => ({ type: "move" as const, moveIndex: index });

test("RECHARGE: Hyper Beam acerta e o próximo turno é perdido recarregando, sem escolher golpe", () => {
  const battle = sureHit(start({ party: [mon(258, 50, { moves: moves("hyper-beam", "tackle") })] }));
  const first = battle.submit(move(0));
  assert.deepEqual(used(first, "player"), ["hyper-beam"]);
  assert.equal(damageTo(first, "foe").length, 1);
  assert.deepEqual(
    first.view.player.moves.map((slot) => slot.disabled),
    [false, true],
  );
  const second = battle.submit(move(1));
  assert.ok(has(second, "must-recharge"));
  assert.deepEqual(used(second, "player"), []);
  assert.equal(second.party[0]!.moves[0]!.pp, 4);
  const third = battle.submit(move(1));
  assert.deepEqual(used(third, "player"), ["tackle"]);
});

test("SEMI_INVULNERABLE: no ar o Fly faz o selvagem errar e acerta no turno seguinte sem gastar PP de novo", () => {
  const battle = sureHit(start({ party: [mon(140, 40, { abilitySlot: 1, moves: moves("fly") })], wild: mon(263, 5, { moves: moves("tackle") }) }));
  const first = battle.submit(move(0));
  assert.ok(has(first, "charge-fly"));
  assert.deepEqual(used(first, "player"), []);
  assert.deepEqual(used(first, "foe"), ["tackle"]);
  assert.equal(of(first, "move-missed").filter((event) => event.side === "foe").length, 1);
  assert.equal(stateOf(battle).volatile.player.multiturn?.semiInvulnerable, "air");
  const second = battle.submit(move(0));
  assert.deepEqual(used(second, "player"), ["fly"]);
  assert.equal(damageTo(second, "foe").length, 1);
  assert.equal(second.party[0]!.moves[0]!.pp, 14);
  assert.equal(stateOf(battle).volatile.player.multiturn?.semiInvulnerable, null);
});

test("SEMI_INVULNERABLE: Earthquake acerta quem está no Dig com dano dobrado", () => {
  for (let seed = 1; seed <= 5; seed++) {
    const make = () => start({ party: [mon(90, 30, { moves: moves("dig") })], wild: mon(16, 40, { moves: moves("earthquake") }) }, seed);
    const normal = make().submit(move(0));
    const underground = edit(make(), (state) => {
      Object.assign(mt(state, "player"), { semiInvulnerable: "underground", multipleTurns: true, lockedMove: "dig", lockedSlot: 0 });
    }).submit(move(0));
    const base = damageTo(normal, "player")[0]!;
    const doubled = damageTo(underground, "player")[0]!;
    assert.ok(doubled >= base * 2 - 1 && doubled <= base * 2 + 1, `${seed}: ${base} → ${doubled}`);
  }
});

test("SOLAR_BEAM carrega um turno; com sol dispara na hora", () => {
  const plain = sureHit(start({ party: [mon(258, 30, { moves: moves("solar-beam") })] }));
  const charging = plain.submit(move(0));
  assert.ok(has(charging, "charge-solar-beam"));
  assert.equal(damageTo(charging, "foe").length, 0);
  assert.equal(damageTo(plain.submit(move(0)), "foe").length, 1);

  const sunny = edit(sureHit(start({ party: [mon(258, 30, { moves: moves("solar-beam") })] })), (state) => {
    state.weather = { kind: "sun", turns: 5, permanent: false };
  });
  const instant = sunny.submit(move(0));
  assert.ok(!has(instant, "charge-solar-beam"));
  assert.deepEqual(used(instant, "player"), ["solar-beam"]);
  assert.equal(damageTo(instant, "foe").length, 1);
});

test("SKULL_BASH sobe a Defesa no turno de carga; RAZOR_WIND e SKY_ATTACK mostram a mensagem própria", () => {
  const skull = sureHit(start({ party: [mon(258, 30, { moves: moves("skull-bash") })] }));
  const first = skull.submit(move(0));
  assert.ok(has(first, "charge-skull-bash"));
  assert.equal(stateOf(skull).volatile.player.stages.defense, 1);
  assert.equal(damageTo(skull.submit(move(0)), "foe").length, 1);
  for (const [name, key] of [["razor-wind", "charge-razor-wind"], ["sky-attack", "charge-sky-attack"]] as const) {
    const result = start({ party: [mon(258, 30, { moves: moves(name) })] }).submit(move(0));
    assert.ok(has(result, key), name);
  }
});

test("RAMPAGE: Thrash trava 2-3 turnos e termina confundindo de fadiga", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("thrash", "tackle") })] }));
  const turns: TurnResult[] = [battle.submit(move(0))];
  const rampage = stateOf(battle).volatile.player.multiturn!.rampage + 1;
  assert.ok(rampage === 2 || rampage === 3, String(rampage));
  while (!turns.some((result) => has(result, "fatigue-confusion"))) {
    assert.ok(turns.length < 4);
    turns.push(battle.submit(move(1)));
  }
  assert.equal(turns.length, rampage);
  for (const result of turns) assert.deepEqual(used(result, "player"), ["thrash"]);
  assert.ok(stateOf(battle).volatile.player.confusion > 0);
  assert.equal(turns.at(-1)!.party[0]!.moves[0]!.pp, 19);
});

test("ROLLOUT dobra a cada turno travado e Defense Curl dobra a base", () => {
  const battle = sureHit(start({ party: [mon(258, 50, { moves: moves("rollout", "tackle") })], wild: mon(90, 50, { moves: moves("splash") }) }));
  const hits: number[] = [];
  for (let turn = 0; turn < 3; turn++) {
    const result = battle.submit(move(turn === 0 ? 0 : 1));
    assert.deepEqual(used(result, "player"), ["rollout"]);
    hits.push(damageTo(result, "foe")[0]!);
  }
  assert.ok(hits[1]! / hits[0]! > 1.6 && hits[2]! / hits[1]! > 1.6, hits.join(","));

  for (let seed = 1; seed <= 5; seed++) {
    const make = () => sureHit(start({ party: [mon(258, 50, { moves: moves("rollout") })], wild: mon(90, 50, { moves: moves("splash") }) }, seed));
    const plain = damageTo(make().submit(move(0)), "foe")[0]!;
    const curled = damageTo(
      edit(make(), (state) => {
        state.volatile.player.defenseCurl = true;
      }).submit(move(0)),
      "foe",
    )[0]!;
    assert.ok(curled / plain > 1.6 && curled / plain < 2.4, `${seed}: ${plain} → ${curled}`);
  }
});

test("FURY_CUTTER acumula até 5 e zera ao errar", () => {
  const battle = sureHit(start({ party: [mon(258, 50, { moves: moves("fury-cutter") })], wild: mon(213, 50, { moves: moves("splash") }) }));
  for (let turn = 1; turn <= 6; turn++) {
    battle.submit(move(0));
    assert.equal(stateOf(battle).volatile.player.multiturn!.furyCutter, Math.min(turn, 5));
  }
  const dodgy = edit(battle, (state) => {
    state.volatile.player.stages.accuracy = -6;
    state.volatile.foe.stages.evasion = 6;
  });
  let missed = false;
  for (let turn = 0; turn < 10 && !missed; turn++) {
    const result = dodgy.submit(move(0));
    missed = of(result, "move-missed").some((event) => event.side === "player");
  }
  assert.ok(missed);
  assert.equal(stateOf(dodgy).volatile.player.multiturn!.furyCutter, 0);
});

test("UPROAR acorda quem dorme, impede dormir e trava o usuário de 2 a 5 turnos", () => {
  const battle = edit(sureHit(start({ party: [mon(258, 30, { moves: moves("uproar", "tackle") })], wild: mon(213, 50, { moves: moves("splash") }) })), (state) => {
    state.wild.status = "sleep";
    state.sleepTurns.foe = 5;
  });
  const first = battle.submit(move(0));
  assert.ok(has(first, "uproar-start"));
  assert.ok(has(first, "woke-up-uproar") || has(first, "woke-up-in-uproar"));
  assert.equal(stateOf(battle).wild.status, null);
  const turns = stateOf(battle).volatile.player.multiturn!.uproar;
  assert.ok(turns >= 1 && turns <= 4, String(turns));
  assert.deepEqual(used(battle.submit(move(1)), "player"), ["uproar"]);

  const lullaby = sureHit(start({ party: [mon(258, 30, { moves: moves("uproar") })], wild: mon(213, 50, { moves: moves("sing") }) }), "foe");
  let blocked = false;
  for (let turn = 0; turn < 3 && !blocked; turn++) {
    const result = lullaby.submit(move(0));
    blocked = has(result, "cant-sleep-uproar") || has(result, "uproar-kept-awake");
    assert.notEqual(result.party[0]!.status, "sleep");
  }
  assert.ok(blocked);
});

test("BIDE guarda dois turnos e devolve o dobro do dano recebido", () => {
  const battle = sureHit(start({ party: [mon(213, 50, { moves: moves("bide") })], wild: mon(263, 30, { moves: moves("tackle") }) }), "foe");
  const first = battle.submit(move(0));
  assert.deepEqual(used(first, "player"), ["bide"]);
  const second = battle.submit(move(0));
  assert.ok(has(second, "bide-storing"));
  assert.deepEqual(used(second, "player"), []);
  const third = battle.submit(move(0));
  assert.ok(has(third, "bide-unleashed"));
  const taken = [...damageTo(second, "player"), ...damageTo(third, "player")].reduce((sum, amount) => sum + amount, 0);
  assert.ok(taken > 0);
  assert.deepEqual(damageTo(third, "foe"), [taken * 2]);
  assert.equal(third.party[0]!.moves[0]!.pp, 9);
});

test("RAGE: cada golpe recebido sobe o Ataque enquanto o usuário continuar escolhendo Rage", () => {
  const battle = sureHit(sureHit(start({ party: [mon(258, 50, { moves: moves("rage", "splash") })], wild: mon(213, 30, { moves: moves("tackle") }) })), "foe");
  const first = battle.submit(move(0));
  assert.ok(has(first, "rage-building"));
  assert.equal(stateOf(battle).volatile.player.stages.attack, 1);
  const calm = battle.submit(move(1));
  assert.ok(!has(calm, "rage-building"));
  assert.equal(stateOf(battle).volatile.player.multiturn!.rage, false);
});

test("FUTURE_SIGHT e Doom Desire acertam dois turnos depois, no fim do turno", () => {
  for (const [name, key] of [["future-sight", "foresaw-attack"], ["doom-desire", "chose-doom-desire"]] as const) {
    const battle = sureHit(start({ party: [mon(258, 30, { moves: moves(name, "splash") })] }));
    const first = battle.submit(move(0));
    assert.ok(has(first, key));
    assert.equal(damageTo(first, "foe", "other").length, 0);
    assert.ok(failed(battle.submit(move(0)), "player"));
    const third = battle.submit(move(1));
    assert.ok(has(third, "took-future-attack"), name);
    assert.equal(damageTo(third, "foe", "other").length, 1);
  }
});

test("WISH cura metade do PS no fim do turno seguinte", () => {
  const battle = edit(start({ party: [mon(258, 30, { moves: moves("wish", "splash") })] }), (state) => {
    state.party[0]!.hp = 10;
  });
  const first = battle.submit(move(0));
  assert.ok(!has(first, "wish-came-true"));
  const second = battle.submit(move(1));
  assert.ok(has(second, "wish-came-true"));
  const heal = of(second, "heal").find((event) => event.side === "player")!;
  assert.equal(heal.amount, Math.trunc(heal.maxHp / 2));
});

test("YAWN: o alvo adormece no fim do turno seguinte", () => {
  const battle = start({ party: [mon(258, 30, { moves: moves("yawn", "splash") })], wild: mon(263, 30, { moves: moves("splash") }) });
  const first = battle.submit(move(0));
  assert.ok(has(first, "made-drowsy"));
  assert.equal(first.view.foe.status, null);
  const second = battle.submit(move(1));
  assert.equal(second.view.foe.status, "sleep");
  assert.ok(of(second, "status").some((event) => event.side === "foe" && event.cause === "yawn"));
  assert.ok(failed(battle.submit(move(0)), "player"));
});

test("PERISH_SONG: contagem 3-2-1-0 e desmaio; Soundproof protege", () => {
  const battle = start({ party: [mon(100, 30, { abilitySlot: 0, moves: moves("perish-song", "splash") })], wild: mon(263, 30, { moves: moves("splash") }) });
  const first = battle.submit(move(0));
  assert.ok(has(first, "perish-song-start"));
  assert.ok(of(first, "ability").some((event) => event.side === "player" && event.ability === "soundproof"));
  const counts = messages(first, "perish-count").map((event) => event.params!.count!);
  let last = first;
  for (let turn = 0; turn < 3; turn++) {
    last = battle.submit(move(1));
    counts.push(...messages(last, "perish-count").map((event) => event.params!.count!));
  }
  assert.deepEqual(counts, [3, 2, 1, 0]);
  assert.deepEqual(last.outcome, { type: "foe-fainted" });
  assert.equal(last.view.player.hp, last.view.player.maxHp);
});

test("NIGHTMARE tira 1/4 por turno enquanto o alvo dorme", () => {
  const battle = edit(sureHit(start({ party: [mon(258, 30, { moves: moves("nightmare") })] })), (state) => {
    state.wild.status = "sleep";
    state.sleepTurns.foe = 7;
  });
  const result = battle.submit(move(0));
  assert.ok(has(result, "nightmare-start"));
  assert.ok(has(result, "nightmare-damage"));
  const hit = of(result, "damage").find((event) => event.side === "foe" && event.cause === "other")!;
  assert.equal(hit.amount, Math.trunc(hit.maxHp / 4));
  assert.ok(failed(start({ party: [mon(258, 30, { moves: moves("nightmare") })] }).submit(move(0)), "player"));
});

test("INGRAIN cura 1/16 no fim do turno e impede a troca e a fuga", () => {
  const battle = edit(start({ party: [mon(258, 30, { moves: moves("ingrain", "splash") }), mon(263, 10, { moves: moves("splash") })] }), (state) => {
    state.party[0]!.hp = 20;
  });
  const first = battle.submit(move(0));
  assert.ok(has(first, "planted-roots"));
  assert.ok(has(first, "ingrain-heal"));
  const heal = of(first, "heal").find((event) => event.side === "player" && event.cause === "ingrain")!;
  assert.equal(heal.amount, Math.trunc(heal.maxHp / 16));
  assert.ok(has(battle.submit({ type: "switch", partyIndex: 1 }), "cant-switch"));
  assert.ok(has(battle.submit({ type: "run" }), "cant-escape"));
});

test("STOCKPILE até 3, Swallow cura conforme a carga e Spit Up gasta tudo", () => {
  const battle = edit(start({ party: [mon(258, 30, { moves: moves("stockpile", "swallow", "spit-up") })] }), (state) => {
    state.party[0]!.hp = 1;
  });
  for (let count = 1; count <= 3; count++) {
    const result = battle.submit(move(0));
    assert.deepEqual(messages(result, "stockpiled")[0]!.params, { side: "player", count });
  }
  assert.ok(has(battle.submit(move(0)), "cant-stockpile"));
  const swallowed = battle.submit(move(1));
  const heal = of(swallowed, "heal").find((event) => event.side === "player")!;
  assert.equal(heal.hp, heal.maxHp);
  assert.ok(has(battle.submit(move(1)), "failed-to-swallow"));
  assert.ok(has(battle.submit(move(2)), "failed-to-spit-up"));
  battle.submit(move(0));
  const spat = sureHit(battle).submit(move(2));
  assert.equal(damageTo(spat, "foe").length, 1);
});

test("DESTINY_BOND leva o selvagem junto quando o usuário desmaia", () => {
  const battle = edit(sureHit(start({ party: [mon(258, 30, { moves: moves("destiny-bond") })], wild: mon(263, 10, { moves: moves("tackle") }) }), "foe"), (state) => {
    state.party[0]!.hp = 1;
  });
  const result = battle.submit(move(0));
  assert.ok(has(result, "destiny-bond-start"));
  assert.ok(has(result, "destiny-bond-took-foe"));
  assert.equal(result.view.foe.hp, 0);
  assert.ok(result.outcome);
});

test("GRUDGE zera o PP do golpe que derrubou o usuário", () => {
  const battle = edit(
    sureHit(start({ party: [mon(258, 30, { moves: moves("grudge") }), mon(263, 10, { moves: moves("splash") })], wild: mon(263, 10, { moves: moves("tackle") }) }), "foe"),
    (state) => {
      state.party[0]!.hp = 1;
    },
  );
  const result = battle.submit(move(0));
  assert.ok(has(result, "grudge-start"));
  assert.ok(has(result, "grudge-pp-lost"));
  assert.equal(result.view.foe.moves[0]!.pp, 0);
});

test("LOCK_ON garante o próximo golpe (Zap Cannon não erra)", () => {
  let checked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const battle = edit(start({ party: [mon(258, 50, { moves: moves("lock-on", "zap-cannon") })] }, seed), (state) => {
      state.volatile.foe.stages.evasion = 6;
    });
    const aimed = battle.submit(move(0));
    if (!has(aimed, "took-aim")) continue;
    checked++;
    const shot = battle.submit(move(1));
    assert.ok(!of(shot, "move-missed").some((event) => event.side === "player"), `seed ${seed}`);
    assert.equal(damageTo(shot, "foe").length, 1);
  }
  assert.ok(checked > 0);
});

test("LOCK_ON garante o OHKO de quem mirou (Cmd_tryKO com STATUS3_ALWAYS_HITS e battlerWithSureHit)", () => {
  let checked = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const battle = start({ party: [mon(258, 50, { moves: moves("lock-on", "horn-drill") })], wild: mon(19, 50, { moves: moves("splash") }) }, seed);
    const aimed = battle.submit(move(0));
    if (!has(aimed, "took-aim")) continue;
    checked++;
    const shot = battle.submit(move(1));
    assert.ok(!of(shot, "move-missed").some((event) => event.side === "player"), `seed ${seed}`);
    assert.equal(damageTo(shot, "foe").length, 1, `seed ${seed}`);
  }
  assert.ok(checked > 0);
});

test("FORESIGHT deixa golpes Normal acertarem Ghost", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("tackle", "foresight") })], wild: mon(92, 20, { moves: moves("splash") }) }));
  const before = battle.submit(move(0));
  assert.equal(damageTo(before, "foe").length, 0);
  assert.ok(of(before, "effectiveness").some((event) => event.effectiveness === 0));
  assert.ok(has(battle.submit(move(1)), "identified"));
  assert.equal(damageTo(battle.submit(move(0)), "foe").length, 1);
});

test("CHARGE dobra o próximo golpe elétrico", () => {
  for (let seed = 1; seed <= 5; seed++) {
    const make = () => sureHit(start({ party: [mon(25, 30, { moves: moves("thunder-shock") })], wild: mon(90, 50, { moves: moves("splash") }) }, seed));
    const plain = damageTo(make().submit(move(0)), "foe")[0]!;
    const charged = damageTo(
      edit(make(), (state) => {
        mt(state, "player").charge = 2;
      }).submit(move(0)),
      "foe",
    )[0]!;
    assert.ok(charged / plain > 1.6 && charged / plain < 2.4, `${seed}: ${plain} → ${charged}`);
  }
  assert.ok(has(start({ party: [mon(25, 30, { moves: moves("charge") })] }).submit(move(0)), "charging-power"));
});

test("DISABLE bloqueia o último golpe do alvo; selvagem sem opção usa Struggle", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("splash", "disable") })], wild: mon(263, 10, { moves: moves("tackle") }) }));
  battle.submit(move(0));
  const disabled = battle.submit(move(1));
  assert.deepEqual(messages(disabled, "move-disabled")[0]!.params, { side: "foe", move: "tackle" });
  assert.deepEqual(used(battle.submit(move(0)), "foe"), ["struggle"]);
});

test("restrições na escolha do jogador: view desabilita e o submit recusa com a mensagem do decomp", () => {
  const cases = [
    { set: (m: MultiTurnVolatile) => Object.assign(m, { disabledMove: "tackle", disableTimer: 3 }), key: "move-is-disabled", index: 0, lastMove: null },
    { set: (m: MultiTurnVolatile) => Object.assign(m, { torment: true }), key: "cant-use-torment", index: 0, lastMove: "tackle" },
    { set: (m: MultiTurnVolatile) => Object.assign(m, { taunt: 2 }), key: "cant-use-taunt", index: 1, lastMove: null },
  ];
  for (const entry of cases) {
    const battle = edit(start({ party: [mon(258, 30, { moves: moves("tackle", "growl") })] }), (state) => {
      entry.set(mt(state, "player"));
      if (entry.lastMove) state.volatile.player.lastMove = entry.lastMove;
    });
    assert.equal(battle.view().player.moves[entry.index]!.disabled, true, entry.key);
    assert.equal(battle.view().player.moves[1 - entry.index]!.disabled, false, entry.key);
    const refused = battle.submit(move(entry.index));
    assert.ok(has(refused, entry.key), entry.key);
    assert.equal(used(refused, "player").length, 0);
    assert.equal(battle.awaiting, "action");
  }
  const sealed = edit(start({ party: [mon(258, 30, { moves: moves("tackle") })], wild: mon(263, 10, { moves: moves("tackle") }) }), (state) => {
    mt(state, "foe").imprison = true;
  });
  assert.equal(sealed.view().player.moves[0]!.disabled, true);
  assert.deepEqual(used(sealed.submit(move(0)), "player"), ["struggle"]);
});

test("ENCORE força o último golpe do alvo e o jogador encorado só usa o golpe repetido", () => {
  const battle = edit(sureHit(start({ party: [mon(258, 30, { moves: moves("encore", "splash") })], wild: mon(263, 10, { moves: moves("growl", "tackle") }) })), (state) => {
    state.volatile.foe.lastMove = "growl";
  });
  assert.ok(has(battle.submit(move(0)), "got-encore"));
  for (let turn = 0; turn < 2; turn++) assert.deepEqual(used(battle.submit(move(1)), "foe"), ["growl"]);

  const encored = edit(start({ party: [mon(258, 30, { moves: moves("tackle", "growl") })] }), (state) => {
    Object.assign(mt(state, "player"), { encoredMove: "growl", encoredSlot: 1, encoreTimer: 3 });
  });
  assert.deepEqual(
    encored.view().player.moves.map((slot) => slot.disabled),
    [true, false],
  );
  assert.deepEqual(used(encored.submit(move(0)), "player"), ["growl"]);
});

test("TAUNT deixa o selvagem só com golpes de dano (ou Struggle)", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("taunt", "splash") })], wild: mon(263, 10, { moves: moves("growl") }) }));
  assert.ok(has(battle.submit(move(0)), "fell-for-taunt"));
  assert.deepEqual(used(battle.submit(move(1)), "foe"), ["struggle"]);
});

test("TORMENT: o selvagem sem IA sorteia qualquer golpe e, como no decomp, Torment não é checado na execução", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("torment", "splash") })], wild: mon(263, 10, { moves: moves("growl", "tail-whip") }) }));
  assert.ok(has(battle.submit(move(0)), "subjected-to-torment"));
  let previous: string | undefined;
  let repeated = false;
  for (let turn = 0; turn < 12; turn++) {
    const current = used(battle.submit(move(1)), "foe")[0];
    assert.ok(current === "growl" || current === "tail-whip");
    if (current === previous) repeated = true;
    previous = current;
  }
  assert.ok(repeated);
});

test("TORMENT bloqueia o jogador de repetir o golpe", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("splash", "growl") })], wild: mon(263, 30, { moves: moves("torment") }) }));
  battle.submit(move(0));
  assert.equal(battle.view().player.moves[0]!.disabled, true);
});

test("IMPRISON sela os golpes em comum; sem golpe em comum falha", () => {
  const battle = start({ party: [mon(258, 30, { moves: moves("imprison", "growl") })], wild: mon(263, 10, { moves: moves("growl", "tail-whip") }) });
  assert.ok(has(battle.submit(move(0)), "sealed-moves"));
  for (let turn = 0; turn < 6; turn++) {
    const result = battle.submit(move(1));
    const foe = used(result, "foe");
    if (foe.length === 0) assert.ok(has(result, "cant-use-sealed"));
    else assert.deepEqual(foe, ["tail-whip"]);
  }
  const lonely = start({ party: [mon(258, 30, { moves: moves("imprison") })], wild: mon(263, 10, { moves: moves("tackle") }) });
  assert.ok(failed(lonely.submit(move(0)), "player"));
});

test("ATTRACT apaixona o sexo oposto e usa o CANCELER_IN_LOVE existente; mesmo sexo falha", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { gender: "male", moves: moves("attract", "splash") })], wild: mon(263, 30, { gender: "female", moves: moves("tackle") }) }));
  assert.ok(has(battle.submit(move(0)), "fell-in-love"));
  assert.equal(stateOf(battle).volatile.foe.infatuatedWith, "player");
  let immobilized = false;
  for (let turn = 0; turn < 8 && !immobilized; turn++) {
    immobilized = used(battle.submit(move(1)), "foe").length === 0;
  }
  assert.ok(immobilized);
  const same = sureHit(start({ party: [mon(258, 30, { gender: "male", moves: moves("attract") })], wild: mon(263, 30, { gender: "male", moves: moves("splash") }) }));
  assert.ok(failed(same.submit(move(0)), "player"));
});

test("RECOIL_IF_MISS: Jump Kick que erra machuca o usuário; contra Ghost não", () => {
  const battle = edit(start({ party: [mon(258, 30, { moves: moves("jump-kick") })], wild: mon(263, 30, { moves: moves("splash") }) }), (state) => {
    state.volatile.player.stages.accuracy = -6;
    state.volatile.foe.stages.evasion = 6;
  });
  let crashed: TurnResult | null = null;
  for (let turn = 0; turn < 10 && !crashed; turn++) {
    const result = battle.submit(move(0));
    if (has(result, "kept-going-and-crashed")) crashed = result;
  }
  assert.ok(crashed);
  assert.equal(damageTo(crashed, "player", "recoil").length, 1);

  const ghost = edit(start({ party: [mon(258, 30, { moves: moves("jump-kick") })], wild: mon(92, 30, { moves: moves("splash") }) }), (state) => {
    state.volatile.foe.stages.evasion = 6;
  });
  for (let turn = 0; turn < 4; turn++) {
    const result = ghost.submit(move(0));
    assert.ok(!has(result, "kept-going-and-crashed"));
    assert.equal(damageTo(result, "player", "recoil").length, 0);
  }
});

test("TRIPLE_KICK: até três chutes com poder 10, 20 e 30, cada um com teste de precisão", () => {
  const battle = sureHit(start({ party: [mon(258, 50, { moves: moves("triple-kick") })], wild: mon(90, 50, { moves: moves("splash") }) }));
  const result = battle.submit(move(0));
  const hits = damageTo(result, "foe");
  assert.equal(hits.length, 3);
  assert.deepEqual(of(result, "multi-hit")[0], { type: "multi-hit", side: "player", hits: 3 });
  assert.ok(hits[0]! < hits[1]! && hits[1]! < hits[2]!, hits.join(","));
});

test("serialize/restore no meio de um golpe de carga continua o golpe", () => {
  const battle = sureHit(start({ party: [mon(258, 30, { moves: moves("dig", "tackle") })], wild: mon(263, 5, { moves: moves("tackle") }) }));
  battle.submit(move(0));
  const restored = WildBattle.restore(data, battle.serialize());
  assert.equal(stateOf(restored).volatile.player.multiturn?.semiInvulnerable, "underground");
  const second = restored.submit(move(1));
  assert.deepEqual(used(second, "player"), ["dig"]);
  assert.deepEqual(second.view.player.moves.map((slot) => slot.disabled), [false, false]);
});

test("Cmd_weatherdamage: quem está em Dig ou Dive não sofre com a tempestade de areia nem com o granizo", () => {
  for (const [move, weather] of [["dig", "sandstorm"], ["dive", "hail"]] as const) {
    const battle = edit(start({ party: [mon(258, 30, { moves: moves(move) })] }), (state) => {
      state.weather = { kind: weather, turns: 5, permanent: false };
    });
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.equal(stateOf(battle).volatile.player.multiturn?.semiInvulnerable, move === "dig" ? "underground" : "underwater");
    assert.deepEqual(damageTo(result, "player", "weather"), [], `${move} em ${weather}`);
  }
  const exposed = edit(start({}), (state) => {
    state.weather = { kind: "hail", turns: 5, permanent: false };
  });
  assert.equal(damageTo(exposed.submit({ type: "move", moveIndex: 0 }), "player", "weather").length, 1, "fora do chão o granizo machuca");
});
