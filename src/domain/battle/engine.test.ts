import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { randomInt, seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { maxHpOf } from "./combatant.js";
import { WildBattle } from "./engine.js";
import { BattleRng } from "./rng.js";
import type { BattleState } from "./state.js";
import type { BattleEvent, TurnResult, WildBattleInput } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", ...overrides };
}

function start(overrides: Partial<WildBattleInput> = {}) {
  return WildBattle.start(data, {
    party: [mon(258, 12, { moves: moves("splash") })],
    wild: mon(263, 5, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 1234,
    playerOtId: 1,
    ...overrides,
  });
}

function stateOf(battle: WildBattle): BattleState {
  return JSON.parse(battle.serialize()) as BattleState;
}

function of<T extends BattleEvent["type"]>(result: TurnResult, type: T): Extract<BattleEvent, { type: T }>[] {
  return result.events.filter((event): event is Extract<BattleEvent, { type: T }> => event.type === type);
}

function firstMover(result: TurnResult): string | undefined {
  return result.events.find((event) => event.type === "move-used" || event.type === "status-tick")?.side;
}

test("ordem: mais rápido primeiro, prioridade vence velocidade, paralisia divide por 4", () => {
  const fast = start({
    party: [mon(258, 12, { moves: moves("growl") })],
    wild: mon(263, 5, { ivs: { ...ZERO }, moves: moves("growl") }),
  });
  assert.equal(fast.result.view.player.maxHp, 37);
  assert.equal(firstMover(fast.battle.submit({ type: "move", moveIndex: 0 })), "player");

  const slow = start({
    party: [mon(263, 5, { ivs: { ...ZERO }, moves: moves("growl", "quick-attack") })],
    wild: mon(258, 12, { moves: moves("growl") }),
  });
  assert.equal(firstMover(slow.battle.submit({ type: "move", moveIndex: 0 })), "foe");
  assert.equal(firstMover(slow.battle.submit({ type: "move", moveIndex: 1 })), "player");

  const paralyzed = start({
    party: [mon(258, 12, { status: "paralysis", moves: moves("growl") })],
    wild: mon(263, 5, { ivs: { ...ZERO }, moves: moves("growl") }),
  });
  assert.equal(firstMover(paralyzed.battle.submit({ type: "move", moveIndex: 0 })), "foe");
});

test("veneno tira 1/8, Toxic cresce n/16 e queimadura tira 1/8 no fim do turno", () => {
  const tick = (result: TurnResult) =>
    of(result, "damage")
      .filter((event) => event.side === "player" && event.cause === "status")
      .map((event) => event.amount);

  const poison = start({ party: [mon(258, 12, { status: "poison", moves: moves("splash") })] });
  assert.deepEqual(tick(poison.battle.submit({ type: "move", moveIndex: 0 })), [Math.trunc(37 / 8)]);

  const toxic = start({ party: [mon(258, 12, { status: "toxic", moves: moves("splash") })] });
  const unit = Math.trunc(37 / 16);
  assert.deepEqual(tick(toxic.battle.submit({ type: "move", moveIndex: 0 })), [unit]);
  assert.deepEqual(tick(toxic.battle.submit({ type: "move", moveIndex: 0 })), [unit * 2]);
  const third = toxic.battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(tick(third), [unit * 3]);
  assert.equal(third.view.player.hp, 37 - unit * 6);

  const burn = start({ party: [mon(258, 12, { status: "burn", moves: moves("splash") })] });
  const burned = burn.battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(tick(burned), [4]);
  assert.equal(burned.party[0]!.hp, 33);
});

test("sono dura o contador sorteado: N-1 turnos dormindo e acorda agindo no N-ésimo", () => {
  const { battle } = start({ party: [mon(258, 12, { status: "sleep", moves: moves("splash") })] });
  const turns = stateOf(battle).sleepTurns.party[0]!;
  assert.ok(turns >= 2 && turns <= 5);
  for (let turn = 1; turn < turns; turn++) {
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.ok(result.events.some((event) => event.type === "status-tick" && event.side === "player" && event.status === "sleep"));
    assert.ok(!result.events.some((event) => event.type === "move-used" && event.side === "player"));
  }
  const wake = battle.submit({ type: "move", moveIndex: 0 });
  assert.ok(wake.events.some((event) => event.type === "message" && event.key === "woke-up"));
  assert.ok(wake.events.some((event) => event.type === "move-used" && event.side === "player"));
  assert.equal(wake.view.player.status, null);
});

test("Potion cura 20 e consome o item; sem efeito não gasta nem passa o turno", () => {
  const { battle } = start({ party: [mon(258, 12, { hp: 10, moves: moves("splash") })], bag: { potion: 2 } });
  const used = battle.submit({ type: "item", item: "potion" });
  assert.deepEqual(of(used, "heal").map((event) => event.amount), [20]);
  assert.equal(used.party[0]!.hp, 30);
  assert.equal(used.view.bag.potion, 1);
  assert.deepEqual(used.consumedItems, { potion: 1 });
  assert.equal(used.view.turn, 2);

  const second = battle.submit({ type: "item", item: "potion" });
  assert.equal(second.party[0]!.hp, 37);
  assert.equal(second.view.bag.potion, undefined);

  const full = start({ bag: { potion: 1 } });
  const refused = full.battle.submit({ type: "item", item: "potion" });
  assert.ok(refused.events.some((event) => event.type === "message" && event.key === "item-no-effect"));
  assert.equal(refused.view.turn, 1);
  assert.equal(refused.view.bag.potion, 1);
  assert.deepEqual(refused.consumedItems, {});
});

test("Revive devolve metade do PS a um Pokémon desmaiado da equipe", () => {
  const fainted = mon(263, 5, { hp: 0, moves: moves("splash") });
  const { battle } = start({ party: [mon(258, 12, { moves: moves("splash") }), fainted], bag: { revive: 1 } });
  const maxHp = maxHpOf(data, fainted);
  assert.equal(maxHp, 20);
  const result = battle.submit({ type: "item", item: "revive", partyIndex: 1 });
  assert.equal(result.party[1]!.hp, Math.trunc(maxHp / 2));
  assert.equal(result.view.party[1]!.fainted, false);
  assert.deepEqual(result.consumedItems, { revive: 1 });
  const again = start({ party: [mon(258, 12, { moves: moves("splash") }), mon(263, 5)], bag: { revive: 1 } });
  assert.ok(
    again.battle.submit({ type: "item", item: "revive", partyIndex: 1 }).events.some((event) => event.type === "message" && event.key === "item-no-effect"),
  );
});

test("Master Ball captura na hora e devolve a instância com ball, PS e status", () => {
  const { battle } = start({ wild: mon(263, 5, { hp: 7, status: "burn", moves: moves("splash") }), bag: { "master-ball": 1 } });
  const result = battle.submit({ type: "item", item: "master-ball" });
  assert.deepEqual(of(result, "ball-thrown"), [{ type: "ball-thrown", ball: "master-ball", shakes: 3, caught: true }]);
  assert.equal(result.outcome?.type, "caught");
  if (result.outcome?.type !== "caught") return;
  assert.equal(result.outcome.ball, "master-ball");
  assert.equal(result.outcome.pokemon.ball, "master-ball");
  assert.equal(result.outcome.pokemon.hp, 7);
  assert.equal(result.outcome.pokemon.status, "burn");
  assert.equal(result.outcome.pokemon.species, 263);
  assert.equal(result.view.awaiting, "finished");
  assert.deepEqual(result.consumedItems, { "master-ball": 1 });
  assert.throws(() => battle.submit({ type: "move", moveIndex: 0 }));
});

test("Poké Ball com PS cheio pode falhar e ainda gasta a bola", () => {
  const { battle } = start({ wild: mon(374, 5, { moves: moves("splash") }), bag: { "poke-ball": 1 } });
  const result = battle.submit({ type: "item", item: "poke-ball" });
  const [throwEvent] = of(result, "ball-thrown");
  assert.equal(throwEvent?.caught, false);
  assert.ok(throwEvent!.shakes < 3);
  assert.equal(result.outcome, undefined);
  assert.equal(result.view.awaiting, "action");
  assert.deepEqual(result.consumedItems, { "poke-ball": 1 });
  assert.equal(result.view.bag["poke-ball"], undefined);
});

test("fuga: mais rápido sempre foge; mais lento segue a fórmula com runTries; Shadow Tag impede", () => {
  const fast = start();
  const fled = fast.battle.submit({ type: "run" });
  assert.deepEqual(of(fled, "run"), [{ type: "run", success: true }]);
  assert.deepEqual(fled.outcome, { type: "fled" });

  const slow = start({
    party: [mon(263, 5, { ivs: { ...ZERO }, moves: moves("splash") })],
    wild: mon(258, 12, { moves: moves("splash") }),
    seed: 99,
  });
  const speed = Math.trunc((2 * 60 * 5) / 100) + 5;
  const foeSpeed = Math.trunc(((2 * 40 + 31) * 12) / 100) + 5;
  let failures = 0;
  for (let attempt = 0; attempt < 6 && slow.battle.awaiting === "action"; attempt++) {
    const rng = new BattleRng(stateOf(slow.battle).rng);
    while (rng.random() % 4 !== 0);
    const roll = rng.random() & 0xff;
    const speedVar = (Math.trunc((speed * 128) / foeSpeed) + attempt * 30) & 0xff;
    const result = slow.battle.submit({ type: "run" });
    assert.deepEqual(of(result, "run"), [{ type: "run", success: speedVar > roll }]);
    assert.equal(stateOf(slow.battle).runTries, attempt + 1);
    if (speedVar <= roll) failures++;
  }
  assert.ok(failures > 0);

  const smoke = start({
    party: [mon(263, 5, { ivs: { ...ZERO }, heldItem: "smoke-ball", moves: moves("splash") })],
    wild: mon(258, 12, { moves: moves("splash") }),
  });
  assert.deepEqual(smoke.battle.submit({ type: "run" }).outcome, { type: "fled" });

  const trapped = start({ wild: mon(202, 15, { moves: moves("splash") }) });
  const refused = trapped.battle.submit({ type: "run" });
  assert.ok(refused.events.some((event) => event.type === "ability" && event.ability === "shadow-tag"));
  assert.equal(refused.view.turn, 1);
  assert.equal(refused.outcome, undefined);
});

function fightUntilDone(battle: WildBattle): TurnResult[] {
  const results: TurnResult[] = [];
  for (let i = 0; i < 30 && battle.awaiting === "action"; i++) results.push(battle.submit({ type: "move", moveIndex: 0 }));
  return results;
}

test("EXP do decomp: base*nível/7, EVs, level-up e golpe pendente quando há 4 golpes", () => {
  const growth = data.species(258)!.growthRate;
  const player = mon(258, 9, {
    experience: data.experienceForLevel(growth, 10) - 1,
    moves: moves("tackle", "growl", "mud-slap", "protect"),
  });
  const { battle } = start({ party: [player], wild: mon(263, 5, { hp: 1, moves: moves("growl") }) });
  const results = fightUntilDone(battle);
  const last = results.at(-1)!;
  const events = results.flatMap((result) => result.events);
  assert.deepEqual(last.outcome, { type: "foe-fainted" });
  const expected = Math.trunc((60 * 5) / 7);
  assert.equal(expected, 42);
  assert.deepEqual(events.filter((event) => event.type === "exp-gained"), [{ type: "exp-gained", partyIndex: 0, amount: 42 }]);
  assert.deepEqual(events.filter((event) => event.type === "evs-gained"), [{ type: "evs-gained", partyIndex: 0, evs: { speed: 1 } }]);
  const levelUp = events.find((event) => event.type === "level-up");
  assert.equal(levelUp?.type === "level-up" && levelUp.level, 10);
  assert.ok(events.some((event) => event.type === "move-learn-pending" && event.move === "water-gun"));
  assert.equal(last.view.awaiting, "move-learn");
  assert.deepEqual(last.view.pendingMoveLearn, { partyIndex: 0, move: "water-gun", known: ["tackle", "growl", "mud-slap", "protect"] });
  assert.equal(last.party[0]!.level, 10);
  assert.equal(last.party[0]!.experience, data.experienceForLevel(growth, 10) - 1 + 42);
  assert.equal(last.party[0]!.evs.speed, 1);

  const learned = battle.resolveMoveLearn(3);
  assert.deepEqual(of(learned, "move-learned"), [{ type: "move-learned", partyIndex: 0, move: "water-gun", replaced: "protect" }]);
  assert.deepEqual(learned.party[0]!.moves.map((slot) => slot.move), ["tackle", "growl", "mud-slap", "water-gun"]);
  assert.equal(learned.view.awaiting, "finished");
});

test("golpe novo na batalha: HM não pode ser esquecido (Cmd_yesnoboxlearnmove, IsHMMove2) e a escolha continua aberta", () => {
  const growth = data.species(258)!.growthRate;
  const player = mon(258, 9, { experience: data.experienceForLevel(growth, 10) - 1, moves: moves("tackle", "rock-smash", "mud-slap", "protect") });
  const { battle } = start({ party: [player], wild: mon(263, 5, { hp: 1, moves: moves("growl") }) });
  const last = fightUntilDone(battle).at(-1)!;
  assert.equal(last.view.awaiting, "move-learn");
  assert.deepEqual(last.view.pendingMoveLearn?.known, ["tackle", "rock-smash", "mud-slap", "protect"]);
  assert.throws(() => battle.resolveMoveLearn(1), /HM/);
  assert.equal(battle.awaiting, "move-learn");
  const learned = battle.resolveMoveLearn(0);
  assert.deepEqual(learned.party[0]!.moves.map((slot) => slot.move), ["water-gun", "rock-smash", "mud-slap", "protect"]);
});

test("EXP em Dobro (evento): a EXP do selvagem vale o dobro; sem o evento, o estado nem guarda o bônus", () => {
  const twice = start({ party: [mon(258, 9, { moves: moves("tackle") })], wild: mon(263, 5, { hp: 1, moves: moves("growl") }), expBonus: 2 });
  const events = fightUntilDone(twice.battle).flatMap((result) => result.events);
  assert.deepEqual(events.filter((event) => event.type === "exp-gained"), [{ type: "exp-gained", partyIndex: 0, amount: 84 }]);
  assert.equal("expBonus" in JSON.parse(start({ expBonus: 1 }).battle.serialize()), false);
  assert.equal(JSON.parse(twice.battle.serialize()).expBonus, 2, "o bônus fica salvo com a batalha (vale até o fim dela)");
});

test("golpe novo entra direto com menos de 4 golpes", () => {
  const growth = data.species(258)!.growthRate;
  const player = mon(258, 9, { experience: data.experienceForLevel(growth, 10) - 1, moves: moves("tackle") });
  const { battle } = start({ party: [player], wild: mon(263, 5, { hp: 1, moves: moves("growl") }) });
  const last = fightUntilDone(battle).at(-1)!;
  assert.ok(last.events.some((event) => event.type === "move-learned" && event.move === "water-gun"));
  assert.deepEqual(last.party[0]!.moves.map((slot) => slot.move), ["tackle", "water-gun"]);
  assert.equal(last.view.awaiting, "finished");
});

test("EXP é dividida entre participantes vivos e Lucky Egg dá 1,5x", () => {
  const first = mon(258, 20, { moves: moves("splash") });
  const second = mon(258, 20, { heldItem: "lucky-egg", moves: moves("tackle") });
  const { battle } = start({ party: [first, second], wild: mon(263, 5, { hp: 1, moves: moves("growl") }) });
  battle.submit({ type: "switch", partyIndex: 1 });
  const events = fightUntilDone(battle).flatMap((result) => result.events);
  const share = Math.trunc(Math.trunc((60 * 5) / 7) / 2);
  assert.deepEqual(
    events.filter((event) => event.type === "exp-gained"),
    [
      { type: "exp-gained", partyIndex: 0, amount: share },
      { type: "exp-gained", partyIndex: 1, amount: Math.trunc((share * 150) / 100) },
    ],
  );
});

test("Exp. Share e Pokémon de troca (Cmd_getexp): metade para quem lutou, metade para quem segura, e x1,5 para o de outro OT", () => {
  const fighter = mon(258, 20, { moves: moves("tackle") });
  const holder = mon(258, 5, { heldItem: "exp-share", otId: 2, moves: moves("splash") });
  const bystander = mon(258, 5, { moves: moves("splash") });
  const { battle } = start({ party: [fighter, holder, bystander], wild: mon(263, 5, { hp: 1, moves: moves("growl") }) });
  const events = fightUntilDone(battle).flatMap((result) => result.events);
  const half = Math.trunc(Math.trunc((60 * 5) / 7) / 2);
  assert.deepEqual(
    events.filter((event) => event.type === "exp-gained"),
    [
      { type: "exp-gained", partyIndex: 0, amount: half },
      { type: "exp-gained", partyIndex: 1, amount: Math.trunc((half * 150) / 100) },
    ],
  );
  assert.ok(events.some((event) => event.type === "message" && event.key === "exp-boosted" && event.params?.partyIndex === 1), "STRINGID_ABOOSTED");
});

test("desmaio do ativo pede troca e o turno continua depois do chooseSwitch", () => {
  const weak = mon(263, 3, { hp: 1, moves: moves("splash") });
  const backup = mon(258, 12, { moves: moves("splash") });
  const { battle } = start({ party: [weak, backup], wild: mon(258, 30, { moves: moves("tackle") }) });
  let result = battle.submit({ type: "move", moveIndex: 0 });
  for (let i = 0; i < 10 && result.view.awaiting === "action"; i++) result = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(result.view.awaiting, "switch");
  assert.ok(result.events.some((event) => event.type === "faint" && event.side === "player"));
  assert.throws(() => battle.submit({ type: "move", moveIndex: 0 }));
  const switched = battle.chooseSwitch(1);
  assert.ok(switched.events.some((event) => event.type === "send-out" && event.partyIndex === 1));
  assert.equal(switched.view.player.partyIndex, 1);
  assert.equal(switched.view.awaiting, "action");
});

test("serialize/restore reproduz exatamente a mesma batalha", () => {
  const input = {
    party: [mon(258, 14, { moves: moves("tackle", "water-gun", "growl", "mud-slap") })],
    wild: mon(263, 9, { moves: moves("tackle", "growl", "tail-whip") }),
    seed: 77,
  };
  const { battle } = start(input);
  battle.submit({ type: "move", moveIndex: 2 });
  const snapshot = battle.serialize();
  const copy = WildBattle.restore(data, snapshot);
  const actions = [3, 0, 1, 0, 1, 0, 0, 0];
  for (const moveIndex of actions) {
    if (battle.awaiting !== "action") break;
    const a = battle.submit({ type: "move", moveIndex });
    const b = copy.submit({ type: "move", moveIndex });
    assert.deepEqual(b, a);
  }
  assert.equal(copy.serialize(), battle.serialize());
  assert.deepEqual(WildBattle.restore(data, snapshot).view(), WildBattle.restore(data, snapshot).view());
});

test("fumaça: 50 seeds terminam sem erro e com PS sempre válido", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const rng = seededRng(seed);
    const pick = () => randomInt(rng, 386) + 1;
    const level = () => randomInt(rng, 40) + 5;
    const party = [0, 1, 2].map(() => createPokemon(data, { species: pick(), level: level(), versionGroup: "emerald", otId: 1, shiny: false }, rng));
    const wild = createPokemon(data, { species: pick(), level: level(), versionGroup: "emerald", otId: 2, shiny: "roll", heldItem: "wild" }, rng);
    const { battle, result } = WildBattle.start(data, {
      party,
      wild,
      bag: { potion: 3, "super-potion": 1, "poke-ball": 3, antidote: 1, "x-attack": 1 },
      versionGroup: "emerald",
      environment: "grass",
      alreadyCaught: () => false,
      seed,
      playerOtId: 1,
    });
    let last = result;
    for (let step = 0; step < 2000 && battle.awaiting !== "finished"; step++) {
      if (battle.awaiting === "switch") {
        last = battle.chooseSwitch(last.view.party.find((member) => !member.fainted && !member.active)!.partyIndex);
      } else if (battle.awaiting === "move-learn") {
        last = battle.resolveMoveLearn(randomInt(rng, 2) === 0 ? null : 0);
      } else {
        const roll = randomInt(rng, 20);
        const usable = last.view.player.moves.map((slot, index) => (slot.pp > 0 ? index : -1)).filter((index) => index >= 0);
        if (roll === 0) last = battle.submit({ type: "item", item: "potion" });
        else if (roll === 1) last = battle.submit({ type: "item", item: "poke-ball" });
        else if (roll === 2) last = battle.submit({ type: "item", item: "x-attack" });
        else last = battle.submit({ type: "move", moveIndex: usable.length ? usable[randomInt(rng, usable.length)]! : 0 });
      }
      for (const side of [last.view.player, last.view.foe]) {
        assert.ok(side.hp >= 0 && side.hp <= side.maxHp, `seed ${seed}: PS inválido ${side.hp}/${side.maxHp}`);
      }
      for (const member of last.party) assert.ok(member.hp === null || member.hp >= 0);
      const restored = WildBattle.restore(data, battle.serialize());
      assert.equal(restored.serialize(), battle.serialize());
    }
    assert.equal(battle.awaiting, "finished", `seed ${seed} não terminou`);
    assert.ok(last.outcome, `seed ${seed} sem outcome`);
  }
});

test("subir de nível no lugar onde foi encontrado soma +1 de amizade (AdjustFriendship: GetCurrentRegionMapSectionId)", () => {
  const growth = data.species(258)!.growthRate;
  const friendshipAfter = (location?: string) => {
    const player = mon(258, 9, { experience: data.experienceForLevel(growth, 10) - 1, moves: moves("tackle"), metLocation: "Route 102", friendship: 70 });
    const { battle } = start({ party: [player], wild: mon(263, 5, { hp: 1, moves: moves("growl") }), ...(location ? { location } : {}) });
    return fightUntilDone(battle).at(-1)!.party[0]!.friendship;
  };
  assert.equal(friendshipAfter("Route 102"), 76);
  assert.equal(friendshipAfter("Route 103"), 75);
  assert.equal(friendshipAfter(), 75);
});

test("a vista da batalha leva a personalidade só do Spinda (manchas do pic), e o Transform passa a do alvo (gTransformedPersonalities)", () => {
  const spinda = mon(327, 20, { personality: 0x12345678, moves: moves("splash") });
  const { battle, result } = start({ party: [mon(132, 20, { personality: 0x0badcafe, moves: moves("transform") })], wild: spinda });
  assert.equal(result.view.foe.personality, 0x12345678);
  assert.equal("personality" in result.view.player, false);
  const after = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(after.view.player.species, 327);
  assert.equal(after.view.player.personality, 0x12345678);
  assert.equal("personality" in start().result.view.foe, false);
});

test("a vista da batalha leva a personalidade do Unown (a Pokédex guarda a do primeiro visto, HandleSetPokedexFlag)", () => {
  const { result } = start({ wild: mon(201, 20, { personality: 0x01, moves: moves("hidden-power") }) });
  assert.equal(result.view.foe.personality, 0x01);
});
