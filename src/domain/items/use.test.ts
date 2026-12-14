import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { evolvePokemon } from "../evolution/evolution.js";
import { maxHpOf } from "../evolution/stats.js";
import type { SpriteVersionGroup } from "../games.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import { pokemonStats } from "../pokemon/stats.js";
import type { MajorStatus, PokemonInstance } from "../pokemon/types.js";
import type { StatBlock } from "../stats.js";
import { useItem } from "./use.js";

const data = await GameData.load();

function makePokemon(species: number, level: number, overrides: Partial<PokemonInstance> = {}, versionGroup: SpriteVersionGroup = "emerald"): PokemonInstance {
  const mon = createPokemon(data, { species, level, versionGroup, otId: 1, shiny: false }, seededRng(species * 1000 + level));
  return { ...mon, friendship: 70, ...overrides };
}

const evs = (values: Partial<StatBlock> = {}): StatBlock => ({ hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0, ...values });
const snorlax = (overrides: Partial<PokemonInstance> = {}) => makePokemon(143, 100, { evs: evs(), ...overrides });

test("poções e bebidas curam o valor da tabela, limitado ao PS máximo", () => {
  const amounts: Record<string, number> = {
    potion: 20,
    "super-potion": 50,
    "hyper-potion": 200,
    "fresh-water": 50,
    "soda-pop": 60,
    lemonade: 80,
    "moomoo-milk": 100,
    "berry-juice": 20,
    "oran-berry": 10,
    "sitrus-berry": 30,
    "energy-powder": 50,
    "energy-root": 200,
  };
  for (const [item, amount] of Object.entries(amounts)) {
    const result = useItem(data, snorlax({ hp: 1 }), item);
    assert.equal(result.ok, true, item);
    assert.equal(result.consumed, true, item);
    assert.equal(result.pokemon.hp, 1 + amount, item);
    assert.deepEqual(result.messages, [{ key: "hp-restored", amount }], item);
  }
  const max = maxHpOf(data, snorlax());
  const nearlyFull = useItem(data, snorlax({ hp: max - 5 }), "hyper-potion");
  assert.equal(nearlyFull.pokemon.hp, null);
  assert.deepEqual(nearlyFull.messages, [{ key: "hp-restored", amount: 5 }]);
  assert.equal(useItem(data, snorlax({ hp: 1 }), "max-potion").pokemon.hp, null);
});

test("cura sem efeito: PS cheio ou desmaiado não gasta o item", () => {
  const full = snorlax();
  const result = useItem(data, full, "potion");
  assert.deepEqual(
    { ok: result.ok, consumed: result.consumed, reason: result.reason, same: result.pokemon === full },
    { ok: false, consumed: false, reason: "no-effect", same: true },
  );
  assert.equal(useItem(data, snorlax({ hp: 0 }), "max-potion").reason, "no-effect");
  assert.equal(useItem(data, snorlax({ hp: 0 }), "energy-root").reason, "no-effect");
});

test("Full Restore cura PS e status; com PS cheio mostra só a cura de status", () => {
  const hurt = useItem(data, snorlax({ hp: 10, status: "toxic" }), "full-restore");
  assert.equal(hurt.pokemon.hp, null);
  assert.equal(hurt.pokemon.status, null);
  assert.equal(hurt.messages[0]?.key, "hp-restored");
  const healthy = useItem(data, snorlax({ status: "burn" }), "full-restore");
  assert.equal(healthy.pokemon.status, null);
  assert.deepEqual(healthy.messages, [{ key: "became-healthy" }]);
  assert.equal(useItem(data, snorlax(), "full-restore").reason, "no-effect");
});

test("remédios e frutas de status curam só o status certo", () => {
  const cases: [string, MajorStatus[], string][] = [
    ["antidote", ["poison", "toxic"], "cured-poison"],
    ["pecha-berry", ["poison", "toxic"], "cured-poison"],
    ["paralyze-heal", ["paralysis"], "cured-paralysis"],
    ["cheri-berry", ["paralysis"], "cured-paralysis"],
    ["awakening", ["sleep"], "woke-up"],
    ["chesto-berry", ["sleep"], "woke-up"],
    ["burn-heal", ["burn"], "burn-healed"],
    ["rawst-berry", ["burn"], "burn-healed"],
    ["ice-heal", ["freeze"], "thawed-out"],
    ["aspear-berry", ["freeze"], "thawed-out"],
    ["full-heal", ["sleep", "freeze", "paralysis", "poison", "toxic", "burn"], "became-healthy"],
    ["lava-cookie", ["sleep", "burn"], "became-healthy"],
    ["lum-berry", ["freeze", "toxic"], "became-healthy"],
    ["heal-powder", ["paralysis"], "became-healthy"],
  ];
  for (const [item, statuses, key] of cases) {
    for (const status of statuses) {
      const result = useItem(data, snorlax({ status }), item);
      assert.equal(result.pokemon.status, null, `${item} em ${status}`);
      assert.deepEqual(result.messages, [{ key }], item);
    }
    assert.equal(useItem(data, snorlax(), item).reason, "no-effect", item);
  }
  assert.equal(useItem(data, snorlax({ status: "burn" }), "antidote").reason, "no-effect");
  assert.equal(useItem(data, snorlax({ status: "sleep" }), "paralyze-heal").reason, "no-effect");
});

test("ervas amargas reduzem a amizade por faixa e só quando têm efeito", () => {
  const friendshipAfter = (item: string, friendship: number, overrides: Partial<PokemonInstance> = { hp: 1 }) =>
    useItem(data, snorlax({ friendship, ...overrides }), item).pokemon.friendship;
  assert.deepEqual([70, 150, 220].map((f) => friendshipAfter("energy-powder", f)), [65, 145, 210]);
  assert.deepEqual([70, 150, 220].map((f) => friendshipAfter("energy-root", f)), [60, 140, 205]);
  assert.deepEqual([70, 150, 220].map((f) => friendshipAfter("heal-powder", f, { status: "sleep" })), [65, 145, 210]);
  assert.deepEqual([70, 150, 220].map((f) => friendshipAfter("revival-herb", f, { hp: 0 })), [55, 135, 200]);
  assert.equal(friendshipAfter("energy-powder", 3), 0);
  const unused = useItem(data, snorlax({ friendship: 150 }), "energy-powder");
  assert.equal(unused.reason, "no-effect");
  assert.equal(unused.pokemon.friendship, 150);
});

test("Revive só funciona em Pokémon desmaiado; Max Revive e Revival Herb enchem o PS", () => {
  const max = maxHpOf(data, snorlax());
  const notFainted = useItem(data, snorlax({ hp: 1 }), "revive");
  assert.equal(notFainted.ok, false);
  assert.equal(notFainted.consumed, false);
  assert.equal(notFainted.reason, "no-effect");
  assert.equal(useItem(data, snorlax(), "max-revive").reason, "no-effect");
  assert.equal(useItem(data, snorlax({ hp: 1 }), "revival-herb").reason, "no-effect");

  const revived = useItem(data, snorlax({ hp: 0 }), "revive");
  assert.equal(revived.pokemon.hp, Math.floor(max / 2));
  assert.deepEqual(revived.messages, [{ key: "hp-restored", amount: Math.floor(max / 2) }]);
  const maxRevived = useItem(data, snorlax({ hp: 0 }), "max-revive");
  assert.equal(maxRevived.ok, true);
  assert.equal(maxRevived.pokemon.hp, null);
  assert.deepEqual(maxRevived.messages, [{ key: "hp-restored", amount: max }]);
  assert.equal(useItem(data, snorlax({ hp: 0 }), "revival-herb").pokemon.hp, null);

  const shedinja = makePokemon(292, 30, { hp: 0 });
  assert.equal(useItem(data, shedinja, "revive").pokemon.hp, null);
});

test("Ether/Max Ether/Leppa pedem um golpe; Elixir/Max Elixir curam todos", () => {
  const moves = [
    { move: "tackle", pp: 0, ppUps: 0 },
    { move: "growl", pp: 35, ppUps: 0 },
    { move: "vine-whip", pp: 10, ppUps: 0 },
  ];
  const bulbasaur = makePokemon(1, 10, { moves });
  assert.equal(useItem(data, bulbasaur, "ether").reason, "needs-move");
  assert.equal(useItem(data, bulbasaur, "ether", { moveIndex: 3 }).reason, "invalid-move");
  assert.equal(useItem(data, bulbasaur, "ether", { moveIndex: 2 }).reason, "no-effect");

  const ether = useItem(data, bulbasaur, "ether", { moveIndex: 0 });
  assert.equal(ether.pokemon.moves[0]!.pp, 10);
  assert.deepEqual(ether.messages, [{ key: "pp-restored" }]);
  assert.equal(useItem(data, bulbasaur, "leppa-berry", { moveIndex: 0 }).pokemon.moves[0]!.pp, 10);
  assert.equal(useItem(data, bulbasaur, "max-ether", { moveIndex: 0 }).pokemon.moves[0]!.pp, 35);
  assert.equal(useItem(data, bulbasaur, "ether", { moveIndex: 1 }).pokemon.moves[1]!.pp, 40);

  assert.deepEqual(useItem(data, bulbasaur, "elixir").pokemon.moves.map((slot) => slot.pp), [10, 40, 10]);
  assert.deepEqual(useItem(data, bulbasaur, "max-elixir").pokemon.moves.map((slot) => slot.pp), [35, 40, 10]);
  const full = makePokemon(1, 10, { moves: [{ move: "tackle", pp: 35, ppUps: 0 }] });
  assert.equal(useItem(data, full, "max-elixir").reason, "no-effect");
  assert.equal(bulbasaur.moves[0]!.pp, 0);
});

test("PP Up soma 20% do PP base (até 3) e PP Max vai direto a 3", () => {
  const mon = makePokemon(1, 10, { moves: [{ move: "tackle", pp: 20, ppUps: 0 }, { move: "growl", pp: 40, ppUps: 3 }] });
  assert.equal(useItem(data, mon, "pp-up").reason, "needs-move");
  const up = useItem(data, mon, "pp-up", { moveIndex: 0 });
  assert.deepEqual(up.pokemon.moves[0], { move: "tackle", pp: 27, ppUps: 1 });
  assert.deepEqual(up.messages, [{ key: "pp-increased", move: "tackle" }]);
  assert.equal(up.pokemon.friendship, 75);
  assert.equal(useItem(data, mon, "pp-up", { moveIndex: 1 }).reason, "no-effect");
  assert.equal(useItem(data, mon, "pp-max", { moveIndex: 1 }).reason, "no-effect");

  const max = useItem(data, up.pokemon, "pp-max", { moveIndex: 0 });
  assert.deepEqual(max.pokemon.moves[0], { move: "tackle", pp: 41, ppUps: 3 });

  const smeargle = makePokemon(235, 10, { moves: [{ move: "sketch", pp: 1, ppUps: 0 }] });
  assert.equal(useItem(data, smeargle, "pp-up", { moveIndex: 0 }).reason, "no-effect");
  assert.equal(useItem(data, smeargle, "pp-max", { moveIndex: 0 }).reason, "no-effect");
});

test("vitaminas: +10 EV, só até 100 no atributo e 510 no total; amizade 5/3/2", () => {
  const vitamins: [string, keyof StatBlock][] = [
    ["hp-up", "hp"],
    ["protein", "attack"],
    ["iron", "defense"],
    ["carbos", "speed"],
    ["calcium", "spAttack"],
    ["zinc", "spDefense"],
  ];
  for (const [item, stat] of vitamins) {
    const before = snorlax();
    const result = useItem(data, before, item);
    assert.equal(result.pokemon.evs[stat], 10, item);
    assert.equal(pokemonStats(result.pokemon, data.species(143)!)[stat], pokemonStats(before, data.species(143)!)[stat] + 2, item);
    assert.deepEqual(result.messages, [{ key: "base-stat-raised", stat }], item);
    assert.equal(result.pokemon.friendship, 75, item);
  }
  assert.equal(useItem(data, snorlax({ evs: evs({ attack: 95 }) }), "protein").pokemon.evs.attack, 100);
  const capped = useItem(data, snorlax({ evs: evs({ attack: 100 }), friendship: 50 }), "protein");
  assert.equal(capped.reason, "no-effect");
  assert.equal(capped.pokemon.friendship, 50);
  assert.equal(useItem(data, snorlax({ evs: evs({ attack: 255 }) }), "protein").reason, "no-effect");

  const nearTotal = snorlax({ evs: evs({ hp: 255, speed: 250 }) });
  assert.equal(useItem(data, nearTotal, "iron").pokemon.evs.defense, 5);
  assert.equal(useItem(data, snorlax({ evs: evs({ hp: 255, speed: 255 }) }), "iron").reason, "no-effect");

  assert.deepEqual([70, 150, 220, 254].map((friendship) => useItem(data, snorlax({ friendship }), "zinc").pokemon.friendship), [75, 153, 222, 255]);
  assert.equal(useItem(data, snorlax({ friendship: 70, heldItem: "soothe-bell" }), "zinc").pokemon.friendship, 77);
  assert.equal(useItem(data, snorlax({ friendship: 70, ball: "luxury-ball" }), "zinc").pokemon.friendship, 76);
  assert.equal(useItem(data, snorlax({ friendship: 70, metLocation: "route-1" }), "zinc", { currentLocation: "route-1" }).pokemon.friendship, 76);

  const hurt = snorlax({ hp: 50 });
  assert.equal(useItem(data, hurt, "hp-up").pokemon.hp, 52);
  assert.equal(useItem(data, makePokemon(292, 50), "hp-up").reason, "no-effect");
  assert.equal(useItem(data, makePokemon(292, 50), "protein").ok, true);
});

test("Rare Candy: nível seguinte com a EXP do início dele, golpe novo, amizade e evolução", () => {
  const bulbasaur = makePokemon(1, 9, { experience: 500 }, "firered-leafgreen");
  const result = useItem(data, bulbasaur, "rare-candy");
  assert.equal(result.ok, true);
  assert.equal(result.consumed, true);
  assert.equal(result.pokemon.level, 10);
  assert.equal(result.pokemon.experience, data.experienceForLevel("medium-slow", 10));
  assert.equal(result.pokemon.friendship, 75);
  assert.deepEqual(result.learnedMoves, ["vine-whip"]);
  assert.deepEqual(result.messages, [{ key: "level-up", level: 10 }, { key: "move-learned", move: "vine-whip" }]);
  assert.equal(result.evolution, null);

  const almost = makePokemon(1, 15, {}, "firered-leafgreen");
  const evolving = useItem(data, almost, "rare-candy");
  assert.deepEqual(evolving.evolution, { species: 2, method: "level", cancelable: true });
  assert.equal(useItem(data, { ...almost, heldItem: "everstone" }, "rare-candy").evolution, null);
});

test("Rare Candy no nível 100 não tem efeito", () => {
  const result = useItem(data, snorlax(), "rare-candy");
  assert.equal(result.ok, false);
  assert.equal(result.consumed, false);
  assert.equal(result.reason, "no-effect");
});

test("Rare Candy mantém o dano e, como na Gen 3, revive desmaiado com o ganho de PS", () => {
  const before = makePokemon(1, 9);
  const gain = maxHpOf(data, { ...before, level: 10 }) - maxHpOf(data, before) || 1;
  assert.equal(useItem(data, { ...before, hp: 5 }, "rare-candy").pokemon.hp, 5 + gain);
  assert.equal(useItem(data, { ...before, hp: 0 }, "rare-candy").pokemon.hp, gain);
});

test("Rare Candy aplica a amizade antes de checar a evolução e deixa golpes pendentes", () => {
  const golbat = makePokemon(42, 30, { friendship: 218 });
  const result = useItem(data, golbat, "rare-candy");
  assert.equal(result.pokemon.friendship, 220);
  assert.deepEqual(result.evolution, { species: 169, method: "friendship", cancelable: true });

  const ninjaskLevel = makePokemon(291, 19);
  assert.equal(ninjaskLevel.moves.length, 4);
  const pending = useItem(data, ninjaskLevel, "rare-candy");
  assert.deepEqual(pending.pendingMoves, ["double-team", "fury-cutter", "screech"]);
  assert.deepEqual(pending.learnedMoves, []);
});

test("pedras evolutivas: Eevee evolui, Everstone e espécie errada não gastam a pedra", () => {
  const eevee = makePokemon(133, 20);
  const thunder = useItem(data, eevee, "thunder-stone");
  assert.equal(thunder.ok, true);
  assert.equal(thunder.consumed, true);
  assert.deepEqual(thunder.evolution, { species: 135, method: "item", cancelable: false });
  assert.equal(thunder.pokemon.species, 133);
  assert.equal(evolvePokemon(data, thunder.pokemon, thunder.evolution!).pokemon.species, 135);
  assert.equal(useItem(data, eevee, "water-stone").evolution?.species, 134);
  assert.equal(useItem(data, eevee, "fire-stone").evolution?.species, 136);
  assert.equal(useItem(data, eevee, "moon-stone").reason, "no-effect");

  const blocked = useItem(data, { ...eevee, heldItem: "everstone" }, "fire-stone");
  assert.deepEqual({ ok: blocked.ok, consumed: blocked.consumed, reason: blocked.reason }, { ok: false, consumed: false, reason: "no-effect" });

  const gloom = makePokemon(44, 30, {}, "firered-leafgreen");
  const noDex = useItem(data, gloom, "sun-stone", { evolution: { nationalDex: false } });
  assert.deepEqual({ consumed: noDex.consumed, reason: noDex.reason }, { consumed: false, reason: "national-dex-required" });
  assert.equal(useItem(data, gloom, "sun-stone").evolution?.species, 182);
});

test("frutas que baixam EV existem só no Emerald (ItemUseOutOfBattle_ReduceEV)", () => {
  const hurt = snorlax({ evs: evs({ hp: 20 }), hp: 50 });
  const pomeg = useItem(data, hurt, "pomeg-berry");
  assert.equal(pomeg.pokemon.evs.hp, 10);
  assert.equal(pomeg.pokemon.hp, 50 - (maxHpOf(data, hurt) - maxHpOf(data, pomeg.pokemon)));
  assert.equal(maxHpOf(data, hurt) - maxHpOf(data, pomeg.pokemon), 3);
  assert.equal(pomeg.pokemon.friendship, 80);
  assert.deepEqual(pomeg.messages, [{ key: "friendly-base-stat-fell", stat: "hp" }]);

  const noEv = useItem(data, snorlax({ friendship: 150 }), "tamato-berry");
  assert.equal(noEv.pokemon.friendship, 155);
  assert.deepEqual(noEv.messages, [{ key: "friendly-base-stat-cant-fall", stat: "speed" }]);

  const adores = useItem(data, snorlax({ friendship: 255, evs: evs({ spAttack: 5 }) }), "hondew-berry");
  assert.equal(adores.pokemon.evs.spAttack, 0);
  assert.deepEqual(adores.messages, [{ key: "adores-base-stat-fell", stat: "spAttack" }]);
  assert.equal(useItem(data, snorlax({ friendship: 255 }), "grepa-berry").reason, "no-effect");

  assert.equal(useItem(data, makePokemon(1, 10, {}, "firered-leafgreen"), "pomeg-berry").reason, "cannot-use");
});

test("itens sem uso fora da batalha, flautas e entrada intacta", () => {
  for (const item of ["x-attack", "guard-spec", "persim-berry", "yellow-flute", "poke-ball", "everstone"]) {
    assert.equal(useItem(data, snorlax(), item).reason, "cannot-use", item);
  }
  assert.equal(useItem(data, snorlax(), "item-que-nao-existe").reason, "unknown-item");

  const flute = useItem(data, snorlax({ status: "sleep" }), "blue-flute");
  assert.equal(flute.ok, true);
  assert.equal(flute.consumed, false);
  assert.deepEqual(flute.messages, [{ key: "woke-up" }]);

  const original = snorlax({ hp: 1, status: "poison", evs: evs({ attack: 4 }), moves: [{ move: "tackle", pp: 1, ppUps: 0 }] });
  const snapshot = structuredClone(original);
  useItem(data, original, "full-restore");
  useItem(data, original, "protein");
  useItem(data, original, "max-elixir");
  useItem(data, original, "pp-up", { moveIndex: 0 });
  assert.deepEqual(original, snapshot);
  assert.equal(useItem(data, original, "Super Potion").pokemon.hp, 51);
});
