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
