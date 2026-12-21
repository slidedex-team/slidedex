import { before, test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "./GameData.js";

let data: GameData;
before(async () => {
  data = await GameData.load();
});

test("tipos e stats seguem a Gen 3", () => {
  assert.deepEqual(data.species("clefairy")?.types, ["normal"]);
  assert.deepEqual(data.species("Mr. Mime")?.types, ["psychic"]);
  assert.deepEqual(data.species("gengar")?.abilities, ["levitate"]);
  assert.equal(data.species(242)?.expYield, 255);
  assert.equal(data.species("#25")?.name, "pikachu");
});

test("categoria do golpe vem do tipo", () => {
  assert.equal(data.move("crunch")?.category, "special");
  assert.equal(data.move("Shadow Ball")?.category, "physical");
  assert.equal(data.move("growl")?.category, "status");
  assert.equal(data.move(354)?.name, "psycho-boost");
});

test("tabela de tipos da Gen 3 (Aço resiste a Fantasma e Sombrio)", () => {
  assert.equal(data.effectiveness("fire", ["grass", "bug"]), 4);
  assert.equal(data.effectiveness("ghost", ["steel"]), 0.5);
  assert.equal(data.effectiveness("dark", ["steel"]), 0.5);
  assert.equal(data.effectiveness("normal", ["ghost"]), 0);
  assert.equal(data.effectiveness("electric", ["water", "flying"]), 4);
});

test("evoluções, learnsets, TMs e experiência", () => {
  assert.deepEqual(
    data.evolutionsFrom(133).map((e) => [e.to, e.method]).sort(),
    [[134, "item"], [135, "item"], [136, "item"], [196, "friendship-day"], [197, "friendship-night"]],
  );
  assert.equal(data.evolutionsFrom(349)[0]?.method, "beauty");
  assert.ok(data.learnset("pikachu", "firered-leafgreen")?.tutor.includes("thunder-wave"));
  assert.equal(data.machines("emerald").find((m) => m.item === "tm26")?.move, "earthquake");
  assert.equal(data.experienceForLevel("medium-fast", 100), 1_000_000);
  assert.equal(data.experienceForLevel("erratic", 100), 600_000);
  assert.equal(data.item("leftovers")?.holdEffect, "LEFTOVERS");
});

test("learnsets do FireRed seguem o decomp (ramo FIRERED, TMs/HMs e tutores do Deoxys)", () => {
  // level_up_learnsets.h: o Dugtrio e o Deoxys têm `#if defined(FIRERED)` / `#elif defined(LEAFGREEN)`
  const dugtrio = data.learnset("dugtrio", "firered-leafgreen")!.levelUp.filter((m) => m.level === 1).map((m) => m.move);
  assert.deepEqual(dugtrio, ["tri-attack", "scratch", "sand-attack", "growl"]);
  const deoxys = data.learnset("deoxys", "firered-leafgreen")!;
  assert.deepEqual(
    deoxys.levelUp.map((m) => `${m.level}:${m.move}`),
    ["1:leer", "1:wrap", "5:night-shade", "10:teleport", "15:taunt", "20:pursuit", "25:psychic", "30:superpower", "35:cosmic-power", "40:zap-cannon", "45:psycho-boost", "50:hyper-beam"],
  );
  // tutor_learnsets.h [SPECIES_DEOXYS] e tmhm_learnsets.h [SPECIES_DEOXYS] (36 TMs/HMs)
  assert.deepEqual(deoxys.tutor, ["body-slam", "counter", "double-edge", "dream-eater", "mega-kick", "mega-punch", "mimic", "rock-slide", "seismic-toss", "substitute", "thunder-wave"]);
  assert.equal(deoxys.machine.length, 36);
  assert.ok(deoxys.machine.includes("psychic") && deoxys.machine.includes("flash") && !deoxys.machine.includes("earthquake"));
  // o tutor de Cape Brink (sCapeBrinkCompatibleSpecies) continua nos tutores dos iniciais finais
  assert.ok(data.learnset("charizard", "firered-leafgreen")!.tutor.includes("blast-burn"));
  assert.ok(data.learnset("venusaur", "firered-leafgreen")!.tutor.includes("frenzy-plant"));
  assert.ok(data.learnset("blastoise", "firered-leafgreen")!.tutor.includes("hydro-cannon"));
});

test("itens também pelo nome da constante do jogo, que os scripts usam (ITEM_ITEMFINDER, ITEM_X_DEFEND, ITEM_X_SPECIAL)", async () => {
  const data = await GameData.load();
  assert.equal(data.item("itemfinder")?.name, "dowsing-machine");
  assert.equal(data.item("x-defend")?.name, "x-defense");
  assert.equal(data.item("x-special")?.name, "x-sp-atk");
  assert.equal(data.item("potion")?.name, "potion");
});
