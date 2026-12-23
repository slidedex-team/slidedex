import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { canOffer, obedienceLevel, receiveTraded, TRADE_FRIENDSHIP } from "./trade.js";

const data = await GameData.load();
const mon = (species: number, extra: Record<string, unknown> = {}) => ({ ...createPokemon(data, { species, level: 30, versionGroup: "firered-leafgreen", otId: 1, shiny: false }), ...extra });

test("troca: só com dois Pokémon e sem mandar o último que aguenta batalhar", () => {
  const party = [{ id: 1, data: mon(25) }, { id: 2, data: mon(16, { hp: 0 }) }];
  assert.equal(canOffer([party[0]!], 1), "party-too-small");
  assert.equal(canOffer(party, 3), "not-in-party");
  assert.equal(canOffer(party, 1), "last-healthy");
  assert.equal(canOffer(party, 2), "ok");
});

test("troca: um Ovo não conta como quem aguenta batalhar (isLiveMon, trade.c:2660)", () => {
  const egg = { id: 2, data: mon(175, { isEgg: true, hp: null }) };
  assert.equal(canOffer([{ id: 1, data: mon(25) }, egg], 1), "last-healthy");
  assert.equal(canOffer([{ id: 1, data: mon(25) }, egg], 2), "ok");
});

test("troca: quem chega fica com 70 de amizade e Kadabra, Machoke, Graveler e Haunter evoluem", () => {
  const pikachu = receiveTraded(data, mon(25, { friendship: 200 }));
  assert.equal(pikachu.pokemon.friendship, TRADE_FRIENDSHIP);
  assert.equal(pikachu.evolvedFrom, undefined);
  for (const [from, to] of [[64, 65], [67, 68], [75, 76], [93, 94]]) {
    const received = receiveTraded(data, mon(from!));
    assert.equal(received.pokemon.species, to, "espécie " + from);
    assert.equal(received.evolvedFrom, from);
  }
  // Onix só evolui segurando Metal Coat, e o item é consumido
  assert.equal(receiveTraded(data, mon(95)).pokemon.species, 95);
  const steelix = receiveTraded(data, mon(95, { heldItem: "metal-coat" }));
  assert.equal(steelix.pokemon.species, 208);
  assert.equal(steelix.pokemon.heldItem, null);
  // Everstone impede
  assert.equal(receiveTraded(data, mon(64, { heldItem: "everstone" })).pokemon.species, 64);
});

test("obediência: nível 10 sem insígnias, 30/50/70 com a 2ª/4ª/6ª e sempre com a 8ª", () => {
  const badges = (count: number) => Array.from({ length: 8 }, (_, index) => index < count);
  assert.equal(obedienceLevel(badges(0)), 10);
  assert.equal(obedienceLevel(badges(1)), 10);
  assert.equal(obedienceLevel(badges(2)), 30);
  assert.equal(obedienceLevel(badges(4)), 50);
  assert.equal(obedienceLevel(badges(6)), 70);
  assert.equal(obedienceLevel(badges(8)), null);
});

test("troca sem a National Dex: Ovo e Pokémon de fora de Kanto não saem nem entram, e a evolução para fora de Kanto não acontece", () => {
  const party = [{ id: 1, data: mon(25) }, { id: 2, data: mon(152) }, { id: 3, data: mon(25, { isEgg: true }) }];
  assert.equal(canOffer(party, 2, { nationalDex: false }), "cant-trade");
  assert.equal(canOffer(party, 3, { nationalDex: false }), "cant-trade");
  assert.equal(canOffer(party, 2, { nationalDex: true, partnerNationalDex: false }), "cant-trade");
  assert.equal(canOffer(party, 3, { nationalDex: true, partnerNationalDex: false }), "egg-cant-trade");
  assert.equal(canOffer(party, 1, { nationalDex: false, partnerNationalDex: false }), "ok");
  assert.equal(canOffer(party, 2, { nationalDex: true, partnerNationalDex: true }), "ok");
  const onix = receiveTraded(data, mon(95, { heldItem: "metal-coat" }), false);
  assert.equal(onix.pokemon.species, 95);
  assert.equal(onix.pokemon.heldItem, "metal-coat");
  assert.equal(receiveTraded(data, mon(64), false).pokemon.species, 65, "Alakazam é de Kanto");
});

test("troca sem a National Dex: em Kanto só os 151, em Hoenn só a Pokédex de Hoenn", () => {
  const party = [{ id: 1, data: mon(252) }, { id: 2, data: mon(25) }, { id: 3, data: mon(1) }];
  const inDex = (species: number) => species === 252 || species === 25;
  const hoenn = { nationalDex: false, partnerNationalDex: false, inDex, partnerInDex: inDex };
  assert.deepEqual([1, 2, 3].map((id) => canOffer(party, id, hoenn)), ["ok", "ok", "cant-trade"]);
  assert.deepEqual([1, 2, 3].map((id) => canOffer(party, id, { nationalDex: false, partnerNationalDex: false })), ["cant-trade", "ok", "ok"]);
});
