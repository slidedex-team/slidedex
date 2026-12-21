import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import { WildBattle } from "./engine.js";
import type { WildBattleInput } from "./types.js";

const data = await GameData.load();
const SPECIES_RAIKOU = 243;
const SPECIES_GENGAR = 94;
const SPECIES_WOBBUFFET = 202;
const SPECIES_DUGTRIO = 51;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId: 1, shiny: false, heldItem: null }, seededRng(species + level));
  return { ...base, ...overrides };
}

function start(overrides: Partial<WildBattleInput>) {
  return WildBattle.start(data, {
    party: [mon(SPECIES_GENGAR, 50, { moves: moves("tackle", "mean-look") })],
    wild: mon(SPECIES_RAIKOU, 50, { moves: moves("thunder-shock") }),
    bag: { "master-ball": 1 },
    versionGroup: "firered-leafgreen",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 7,
    roamer: true,
    ...overrides,
  });
}

test("cão lendário: AI_Roaming foge no primeiro turno, mais rápido que o golpe do jogador", () => {
  const { battle } = start({});
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.outcome, { type: "foe-fled" });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "foe-fled"));
  assert.ok(!result.events.some((event) => event.type === "damage" && event.side === "foe"), "fugiu antes do Tackle");
});

test("cão lendário: a bola é usada antes da fuga (itens vêm primeiro na ordem do turno)", () => {
  const { battle } = start({});
  const result = battle.submit({ type: "item", item: "master-ball" });
  assert.equal(result.outcome?.type, "caught");
});

test("cão lendário: preso pelo Mean Look ele não tenta mais fugir", () => {
  const { battle } = start({ party: [mon(SPECIES_GENGAR, 50, { moves: moves("mean-look") })], wild: mon(SPECIES_RAIKOU, 5, { moves: moves("growl") }) });
  // nível 5: o Gengar é mais rápido e prende antes da fuga
  const first = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(first.outcome ?? null, null);
  assert.ok(first.events.some((event) => event.type === "message" && event.key === "attacker-cant-escape"), "escolheu fugir, mas já estava preso");
  const second = battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(second.outcome ?? null, null);
  assert.ok(!second.events.some((event) => event.type === "message" && event.key === "foe-fled"));
});

test("cão lendário: Shadow Tag do Wobbuffet e Arena Trap do Dugtrio seguram ele", () => {
  for (const species of [SPECIES_WOBBUFFET, SPECIES_DUGTRIO]) {
    const { battle } = start({ party: [mon(species, 50, { moves: moves("splash") })] });
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.equal(result.outcome ?? null, null, "espécie " + species);
  }
});

const SPECIES_SNORLAX = 143;

test("cão lendário: com Encore ele nem passa pela IA e não foge (HandleTurnActionSelectionState pula OpponentHandleChooseMove)", () => {
  const { battle } = start({
    party: [mon(SPECIES_GENGAR, 50, { moves: moves("mean-look", "encore") }), mon(SPECIES_SNORLAX, 50, { moves: moves("splash") })],
    wild: mon(SPECIES_RAIKOU, 5, { moves: moves("growl") }),
  });
  battle.submit({ type: "move", moveIndex: 0 });
  battle.submit({ type: "move", moveIndex: 1 });
  const encore = battle.submit({ type: "move", moveIndex: 1 });
  assert.ok(encore.events.some((event) => event.type === "message" && event.key === "got-encore"));
  battle.submit({ type: "switch", partyIndex: 1 });
  for (let turn = 0; turn < 2; turn++) {
    const result = battle.submit({ type: "move", moveIndex: 0 });
    assert.equal(result.outcome ?? null, null, "turno " + turn);
    assert.ok(!result.events.some((event) => event.type === "message" && event.key === "foe-fled"));
  }
});

test("cão lendário: preso, a IA não escolhe golpe barrado (CheckMoveLimitations zera o score)", () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { battle } = start({
      seed,
      party: [mon(SPECIES_GENGAR, 50, { moves: moves("mean-look", "taunt") })],
      wild: mon(SPECIES_RAIKOU, 5, { moves: moves("growl", "reflect", "roar", "quick-attack") }),
    });
    battle.submit({ type: "move", moveIndex: 0 });
    battle.submit({ type: "move", moveIndex: 1 });
    {
      // Taunt dura até o fim do turno seguinte (tauntTimer = 2)
      const result = battle.submit({ type: "move", moveIndex: 0 });
      const used = result.events.filter((event) => event.type === "move-used" && event.side === "foe").map((event) => (event as { move: string }).move);
      assert.ok(!result.events.some((event) => event.type === "message" && /taunt/.test(String((event as { key?: string }).key))), "seed " + seed + ": " + JSON.stringify(result.events));
      assert.deepEqual(used, ["quick-attack"], "seed " + seed);
    }
  }
});

test("cão lendário: sem saber a habilidade, a IA chuta uma das duas da espécie (Cmd_get_ability)", () => {
  let stayed = 0;
  let fled = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const dugtrio = mon(SPECIES_DUGTRIO, 50, { moves: moves("splash") });
    const { battle } = start({ seed, party: [{ ...dugtrio, abilitySlot: data.species(SPECIES_DUGTRIO)!.abilities.indexOf("sand-veil") as 0 | 1 }] });
    const result = battle.submit({ type: "move", moveIndex: 0 });
    if (result.outcome?.type === "foe-fled") fled++;
    else stayed++;
  }
  assert.ok(fled > 0 && stayed > 0, `fugiu ${fled}, ficou ${stayed}`);
});

test("cão lendário: a IA lembra da habilidade que o jogador já mostrou e não vê o Arena Trap de quem entrou depois (BATTLE_HISTORY)", () => {
  const SPECIES_GYARADOS = 130;
  const dugtrio = mon(SPECIES_DUGTRIO, 50, { moves: moves("splash") });
  const { battle } = start({
    party: [mon(SPECIES_GYARADOS, 50, { moves: moves("mean-look") }), { ...dugtrio, abilitySlot: data.species(SPECIES_DUGTRIO)!.abilities.indexOf("arena-trap") as 0 | 1 }],
    wild: mon(SPECIES_RAIKOU, 5, { moves: moves("growl") }),
  });
  battle.submit({ type: "move", moveIndex: 0 });
  assert.equal(battle.submit({ type: "switch", partyIndex: 1 }).outcome ?? null, null);
  const result = battle.submit({ type: "move", moveIndex: 0 });
  assert.deepEqual(result.outcome, { type: "foe-fled" });
});

test("cão lendário: AI_Roaming roda uma vez para cada golpe com PP (BattleAI_DoAIProcessing) e basta um chute sem Arena Trap para fugir", () => {
  const dugtrio = mon(SPECIES_DUGTRIO, 50, { moves: moves("splash") });
  const party = [{ ...dugtrio, abilitySlot: data.species(SPECIES_DUGTRIO)!.abilities.indexOf("sand-veil") as 0 | 1 }];
  const stayed = (wildMoves: MoveSlot[]): number[] => {
    const seeds: number[] = [];
    for (let seed = 1; seed <= 80; seed++) {
      const { battle } = start({ seed, party, wild: mon(SPECIES_RAIKOU, 50, { moves: wildMoves }) });
      if (battle.submit({ type: "move", moveIndex: 0 }).outcome?.type !== "foe-fled") seeds.push(seed);
    }
    return seeds;
  };
  const four = stayed(moves("thunder-shock", "roar", "quick-attack", "leer"));
  assert.ok(four.length > 0 && four.length <= 12, "com 4 golpes ele fica só se os 4 chutes derem Arena Trap (1/16): ficou nas sementes " + JSON.stringify(four));
  const noPp = stayed([...moves("thunder-shock"), ...moves("roar", "quick-attack", "leer").map((slot) => ({ ...slot, pp: 0 }))]);
  assert.ok(noPp.length >= 25, "golpe sem PP não roda o script: com 1 golpe usável ele fica em cerca de metade: " + noPp.length);
});
