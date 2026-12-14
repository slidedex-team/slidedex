import { test } from "node:test";
import assert from "node:assert/strict";
import type { SpriteManifest } from "../../domain/sprites.js";
import { normalizeName, SpriteRepository } from "./SpriteRepository.js";

const STATIC = ["front", "front-shiny", "back", "back-shiny"];
const ANIMATED = [...STATIC, "front-animated", "front-shiny-animated", "back-animated", "back-shiny-animated"];

const manifest: SpriteManifest = {
  schemaVersion: 1,
  generatedAt: "2026-01-01T00:00:00.000Z",
  source: "test",
  versionGroups: ["firered-leafgreen", "ruby-sapphire", "emerald"],
  pokemon: [
    {
      dex: 122,
      species: "mr-mime",
      displayName: "Mr. Mime",
      slug: "0122-mr-mime",
      genderRate: 4,
      forms: [
        {
          key: "default",
          pokemonId: 122,
          name: "mr-mime",
          isDefault: true,
          introducedIn: "red-blue",
          hasIcon: true,
          sprites: { "firered-leafgreen": STATIC, "ruby-sapphire": STATIC, emerald: ANIMATED },
        },
      ],
    },
    {
      dex: 386,
      species: "deoxys",
      displayName: "Deoxys",
      slug: "0386-deoxys",
      genderRate: -1,
      forms: [
        { key: "normal", pokemonId: 386, name: "deoxys-normal", isDefault: true, introducedIn: "ruby-sapphire", hasIcon: true, sprites: { "firered-leafgreen": STATIC, "ruby-sapphire": STATIC, emerald: ANIMATED } },
        { key: "speed", pokemonId: 10003, name: "deoxys-speed", isDefault: false, introducedIn: "emerald", hasIcon: true, sprites: { emerald: ANIMATED } },
      ],
    },
    {
      dex: 201,
      species: "unown",
      displayName: "Unown",
      slug: "0201-unown",
      genderRate: -1,
      forms: [
        { key: "a", pokemonId: 201, name: "unown-a", isDefault: true, introducedIn: "gold-silver", hasIcon: true, sprites: { "firered-leafgreen": STATIC } },
        { key: "question", pokemonId: 201, name: "unown-question", isDefault: false, introducedIn: "gold-silver", hasIcon: true, sprites: { "firered-leafgreen": STATIC } },
      ],
    },
  ],
};

const repo = new SpriteRepository(manifest);
const base = { facing: "front", shiny: false, gender: "male", animated: false } as const;

test("normaliza nomes com pontuação e acentos", () => {
  assert.equal(normalizeName("Mr. Mime"), "mr-mime");
  assert.equal(normalizeName("Nidoran♀"), "nidoran-f");
  assert.equal(normalizeName("  Pokémon  Teste "), "pokemon-teste");
});

test("encontra por número, nome, nome de exibição e forma", () => {
  assert.equal(repo.find("122")?.pokemon.species, "mr-mime");
  assert.equal(repo.find("#122")?.pokemon.species, "mr-mime");
  assert.equal(repo.find("Mr. Mime")?.form.key, "default");
  assert.equal(repo.find("deoxys")?.form.key, "normal");
  assert.equal(repo.find("deoxys-speed")?.form.key, "speed");
  assert.equal(repo.find("deoxys speed")?.form.key, "speed");
  assert.equal(repo.find("unown", "?")?.form.key, "question");
  assert.equal(repo.find("missingno"), undefined);
});

test("Kanto usa FireRed/LeafGreen por padrão", () => {
  const sprite = repo.resolve(repo.find("mr-mime")!, base);
  assert.equal(sprite?.versionGroup, "firered-leafgreen");
  assert.deepEqual(sprite?.fallbacks, []);
  assert.match(sprite!.path.replaceAll("\\", "/"), /assets\/pokemon\/0122-mr-mime\/default\/firered-leafgreen\/front\.png$/);
});

test("Hoenn usa Emerald por padrão", () => {
  assert.equal(repo.resolve(repo.find("mr-mime")!, { ...base, region: "hoenn" })?.versionGroup, "emerald");
});

test("fêmea cai no sprite padrão na Gen 3", () => {
  const sprite = repo.resolve(repo.find("mr-mime")!, { ...base, gender: "female", shiny: true, facing: "back" });
  assert.equal(sprite?.variant.female, false);
  assert.equal(sprite?.variant.shiny, true);
  assert.equal(sprite?.variant.facing, "back");
  assert.deepEqual(sprite?.fallbacks, ["female"]);
});

test("animado sem versão explícita busca o Emerald", () => {
  const sprite = repo.resolve(repo.find("mr-mime")!, { ...base, animated: true });
  assert.equal(sprite?.versionGroup, "emerald");
  assert.equal(sprite?.variant.animated, true);
  assert.deepEqual(sprite?.fallbacks, ["version"]);
});

test("animado com versão explícita mantém a versão e perde a animação", () => {
  const sprite = repo.resolve(repo.find("mr-mime")!, { ...base, animated: true, versionGroup: "firered-leafgreen" });
  assert.equal(sprite?.versionGroup, "firered-leafgreen");
  assert.deepEqual(sprite?.fallbacks, ["animated"]);
});

test("forma exclusiva de uma versão cai para onde ela existe", () => {
  const sprite = repo.resolve(repo.find("deoxys-speed")!, base);
  assert.equal(sprite?.versionGroup, "emerald");
  assert.deepEqual(sprite?.fallbacks, ["version"]);
});
