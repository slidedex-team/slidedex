import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { paths } from "../../shared/paths.js";
import { fameCheckerCard } from "../../commands/bag/fameChecker.js";
import { mapEntry, settle } from "./engine.js";
import { FAME_CHECKER_PERSONS, fameCheckerList, fameCheckerOf, fameCheckerPersons, knowsEverything, setFameCheckerPick, unlockFameCheckerFact } from "./fameChecker.js";
import { startScript, type ScriptHost } from "./script.js";
import { newGame, type CampaignState } from "./state.js";
import { loadWorld } from "./world.js";

function host(): ScriptHost {
  return {
    world: loadWorld(),
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant: string) => constant,
    speciesDex: () => undefined,
    speciesName: () => "?",
    speciesHeight: () => undefined,
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    giveMon: async () => undefined,
    heal: async () => {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => [],
    tradeMon: async () => {},
    moveName: (constant: string) => constant,
  } as unknown as ScriptHost;
}

test("Fame Checker: começa só com o Prof. Oak colorido (ResetFameChecker)", () => {
  const state = newGame();
  assert.deepEqual(fameCheckerOf(state)[0], { pick: 2, facts: 0 });
  assert.deepEqual(fameCheckerList(state, false), [0]);
});

test("Fame Checker: a placa do Ginásio e o gordinho de Pewter contam fatos do Brock, que entra na lista como sombra", async () => {
  const h = host();
  await mapEntry.enterMap(h, "MAP_PEWTER_CITY", 10, 10, "down");
  await settle(h);
  await startScript(h, "PewterCity_EventScript_GymSign", mapEntry);
  await startScript(h, "PewterCity_EventScript_FatMan", mapEntry);
  const brock = fameCheckerOf(h.state)[2]!;
  assert.equal(brock.facts, 0b101, "fatos 0 (placa) e 2 (o homem de Pewter)");
  assert.equal(brock.pick, 1, "ouviu falar: SILHOUETTE");
  assert.deepEqual(fameCheckerList(h.state, false), [0, 2]);
  assert.ok(h.state.frames.some((frame) => /Pewter/.test(frame.text ?? "")), "a fala da placa continua aparecendo");
});

test("Fame Checker: conhecer a pessoa deixa colorido e a sombra não volta; o Giovanni sobe na lista depois do Ginásio", () => {
  const state: CampaignState = newGame();
  unlockFameCheckerFact(state, 15, 0);
  setFameCheckerPick(state, 2, "FCPICKSTATE_COLORED");
  setFameCheckerPick(state, 2, "FCPICKSTATE_SILHOUETTE");
  unlockFameCheckerFact(state, 2, 1);
  assert.equal(fameCheckerOf(state)[2]!.pick, 2);
  unlockFameCheckerFact(state, 9, 3);
  unlockFameCheckerFact(state, 8, 0);
  assert.deepEqual(fameCheckerList(state, false), [0, 2, 8, 9, 15]);
  assert.deepEqual(fameCheckerList(state, true), [0, 2, 8, 15, 9], "AdjustGiovanniIndexIfBeatenInGym: logo depois do Blaine");
  for (let i = 0; i < 6; i++) unlockFameCheckerFact(state, 2, i);
  assert.ok(knowsEverything(fameCheckerOf(state)[2]!));
  assert.equal(unlockFameCheckerFact(state, 99, 0), false);
  assert.equal(unlockFameCheckerFact(state, 2, 6), false);
});

test("Fame Checker: as 16 pessoas e os 96 fatos estão traduzidos, com ícones que existem no overworld", () => {
  const generated = JSON.parse(readFileSync(path.join(paths.generatedData, "fame-checker.json"), "utf8")) as { key: string; name: string; quote: string; facts: { question: string; text: string; location: string; object: string; icon: string }[] }[];
  const pt = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "fame-checker.json"), "utf8")) as Record<string, { en: string; pt: string }>;
  assert.deepEqual(generated.map((person) => person.key), [...FAME_CHECKER_PERSONS]);
  const check = (key: string, en: string) => {
    assert.equal(pt[key]?.en, en, key + ": o inglês mudou");
    assert.ok(pt[key]?.pt.trim(), key + ": sem tradução");
  };
  const world = loadWorld();
  for (const person of generated) {
    check(person.key + ".name", person.name);
    check(person.key + ".quote", person.quote);
    assert.equal(person.facts.length, 6);
    person.facts.forEach((fact, i) => {
      check(person.key + "." + i + ".question", fact.question);
      check(person.key + "." + i + ".text", fact.text);
      check("location." + fact.location, fact.location);
      check("object." + fact.object, fact.object);
      assert.ok(world.graphics[fact.icon], person.key + i + ": " + fact.icon + " sem gráfico");
    });
  }
  const brock = fameCheckerPersons()[2]!;
  assert.equal(brock.facts[5]!.text, "Dizem que o Brock quase nunca ri, mas que, quando começa, não consegue parar.");
  assert.equal(brock.facts[4]!.object, "Homem");
});

const skip = existsSync(path.join(paths.assets, "fame-checker", "main.png")) ? false : "rode npx tsx tools/scraper/cli.ts fame-checker (assets/fame-checker ausente)";

test("Fame Checker: a tela da mochila mostra a lista, os fatos descobertos e a fala de quem já tem os 6", { skip }, async () => {
  const state = newGame();
  unlockFameCheckerFact(state, 2, 0);
  unlockFameCheckerFact(state, 2, 5);
  setFameCheckerPick(state, 2, "FCPICKSTATE_COLORED");
  for (let i = 0; i < 6; i++) unlockFameCheckerFact(state, 0, i);
  const container = { campaigns: { get: async () => ({ state }) }, emojis: { item: () => "📇" } } as unknown as Container;
  const json = (payload: Awaited<ReturnType<typeof fameCheckerCard>>) => JSON.stringify(payload.components);

  const main = await fameCheckerCard(container, "1", "Ash", { mode: "main", cursor: 1 });
  assert.match(json(main), /\*\*Brock\*\*: 2 de 6 fatos descobertos/);
  assert.match(json(main), /fc:1:fact:1/);
  assert.equal(main.files?.length, 1);

  const reading = await fameCheckerCard(container, "1", "Ash", { mode: "reading", cursor: 1, fact: 5 });
  assert.match(json(reading), /\*\*Como é essa pessoa\?\*\*/);
  const ids = [...json(reading).matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "custom_id repetido derruba a mensagem no Discord");
  assert.match(json(reading), /quase nunca ri/);
  assert.match(json(reading), /Museu de Pewter · Revista Pokémon/);

  const locked = await fameCheckerCard(container, "1", "Ash", { mode: "reading", cursor: 1, fact: 3 });
  assert.doesNotMatch(json(locked), /Mt\. Moon/, "fato não descoberto não abre");

  const oak = await fameCheckerCard(container, "1", "Ash", { mode: "pick", cursor: 0 });
  assert.match(json(oak), /De: Prof\. Oak\\n> Para: Ash/);
  assert.match(json(oak), /Nunca se esqueça disso\./);
});
