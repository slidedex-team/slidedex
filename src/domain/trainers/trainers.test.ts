import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { genderFromPersonality } from "../personality.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import { natureFromPersonality } from "../stats.js";
import { loadTrainerCatalog } from "./data.js";
import { prizeMoney, trainerLastMonLevel } from "./money.js";
import { createTrainerParty, trainerFixedIv, trainerPersonalities } from "./party.js";

const data = await GameData.load();
const catalog = await loadTrainerCatalog();
const FRLG = "firered-leafgreen" as const;

test("Brock (FRLG) tem Geodude nv. 12 e Onix nv. 14 com os golpes de sParty_LeaderBrock", () => {
  const brock = catalog.requireTrainer(FRLG, "TRAINER_LEADER_BROCK");
  assert.equal(brock.partyType, "NoItemCustomMoves");
  const party = createTrainerParty(data, brock, FRLG, {}, seededRng(1));
  assert.deepEqual(
    party.map((mon) => [mon.species, mon.level, mon.heldItem]),
    [
      [74, 12, null],
      [95, 14, null],
    ],
  );
  const pp = (move: string) => data.move(move)!.pp;
  assert.deepEqual(party[0]!.moves, [
    { move: "tackle", pp: pp("tackle"), ppUps: 0 },
    { move: "defense-curl", pp: pp("defense-curl"), ppUps: 0 },
  ]);
  assert.deepEqual(
    party[1]!.moves.map((slot) => slot.move),
    ["tackle", "bind", "rock-tomb"],
  );
  for (const mon of party) {
    assert.deepEqual(mon.ivs, { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 });
    assert.equal(mon.shiny, false);
    assert.equal(mon.ball, "poke-ball");
    assert.equal(mon.friendship, data.species(mon.species)!.baseFriendship);
    assert.equal(mon.experience, data.experienceForLevel(data.species(mon.species)!.growthRate, mon.level));
  }
});

test("personalidade do treinador: hash do nome (charmap) acumulado entre os membros, como CreateNPCTrainerParty", () => {
  const brock = catalog.requireTrainer(FRLG, "TRAINER_LEADER_BROCK");
  // "BROCK" = BC+CC+C9+BD+C5 = 979, "GEODUDE" = 1363, "ONIX" = 806; masculino => base 0x88.
  assert.equal(brock.nameHash, 979);
  assert.deepEqual(
    brock.party.map((mon) => mon.speciesNameHash),
    [1363, 806],
  );
  assert.deepEqual(trainerPersonalities(brock), [0x88 + ((979 + 1363) << 8), 0x88 + ((979 + 1363 + 979 + 806) << 8)]);

  const a = createTrainerParty(data, brock, FRLG, {}, seededRng(1));
  const b = createTrainerParty(data, brock, FRLG, {}, seededRng(999));
  assert.deepEqual(
    a.map((mon) => mon.personality),
    b.map((mon) => mon.personality),
  );
  for (const mon of a) {
    const species = data.species(mon.species)!;
    assert.equal(mon.nature, natureFromPersonality(mon.personality));
    assert.equal(mon.gender, genderFromPersonality(species.genderRate, mon.personality));
    assert.equal(mon.gender, "male");
    assert.equal(mon.abilitySlot, species.abilities.length > 1 ? mon.personality & 1 : 0);
    const shinyValue = (mon.otId >>> 16) ^ (mon.otId & 0xffff) ^ (mon.personality >>> 16) ^ (mon.personality & 0xffff);
    assert.ok(shinyValue >= 8, "OT_ID_RANDOM_NO_SHINY nunca gera shiny");
  }
});

test("Roxanne (Emerald): treinadora => base 0x78, fixedIV escalado, item e golpes customizados", () => {
  const roxanne = catalog.requireTrainer("emerald", "TRAINER_ROXANNE_1");
  assert.equal(roxanne.gender, "female");
  assert.equal(roxanne.partyType, "ItemCustomMoves");
  assert.deepEqual(roxanne.items, ["potion", "potion"]);
  const party = createTrainerParty(data, roxanne, "emerald", {}, seededRng(7));
  assert.deepEqual(
    party.map((mon) => [data.species(mon.species)!.name, mon.level, mon.ivs.attack, mon.heldItem]),
    [
      ["geodude", 12, 12, null],
      ["geodude", 12, 12, null],
      ["nosepass", 15, 24, "oran-berry"],
    ],
  );
  assert.deepEqual(
    party[2]!.moves.map((slot) => slot.move),
    ["block", "harden", "tackle", "rock-tomb"],
  );
  const hash = roxanne.nameHash;
  assert.deepEqual(
    party.map((mon) => mon.personality),
    [0x78 + ((hash + 1363) << 8), 0x78 + ((2 * hash + 2 * 1363) << 8), 0x78 + ((3 * hash + 2 * 1363 + 1596) << 8)],
  );
  assert.ok(party.every((mon) => mon.gender === "female"));
});

test("fixedIV = iv * 31 / 255 com divisão inteira", () => {
  assert.equal(trainerFixedIv(0), 0);
  assert.equal(trainerFixedIv(100), 12);
  assert.equal(trainerFixedIv(200), 24);
  assert.equal(trainerFixedIv(250), 30);
  assert.equal(trainerFixedIv(255), 31);
});

test("sem golpes customizados a equipe usa o moveset inicial do level-up", () => {
  const ben = catalog.requireTrainer(FRLG, "TRAINER_YOUNGSTER_BEN");
  assert.equal(ben.partyType, "NoItemDefaultMoves");
  const party = createTrainerParty(data, ben, FRLG, {}, seededRng(3));
  party.forEach((mon, i) => {
    const expected = createPokemon(data, { species: ben.party[i]!.species, level: ben.party[i]!.level, versionGroup: FRLG, otId: 0, shiny: false }, seededRng(3));
    assert.deepEqual(mon.moves, expected.moves);
    assert.equal(mon.heldItem, null);
  });
});

test("batalha dupla usa base 0x80 e, no Emerald, dois oponentes levam no máximo 3 Pokémon cada", () => {
  const tateAndLiza = catalog.requireTrainer("emerald", "TRAINER_TATE_AND_LIZA_1");
  assert.equal(tateAndLiza.doubleBattle, true);
  assert.ok(trainerPersonalities(tateAndLiza).every((personality) => (personality & 0xff) === 0x80));
  const wallace = catalog.requireTrainer("emerald", "TRAINER_WALLACE");
  assert.equal(createTrainerParty(data, wallace, "emerald", { twoOpponents: true }, seededRng(1)).length, 3);
  assert.equal(createTrainerParty(data, wallace, "emerald", {}, seededRng(1)).length, 6);
});

test("prêmio em dinheiro = 4 * nível do último Pokémon * gTrainerMoneyTable (x2 em dupla)", () => {
  const brock = catalog.requireTrainer(FRLG, "TRAINER_LEADER_BROCK");
  assert.equal(brock.baseMoney, 25);
  assert.equal(trainerLastMonLevel(brock), 14);
  assert.equal(prizeMoney(brock, trainerLastMonLevel(brock), FRLG), 1400);
  assert.equal(prizeMoney(brock, 14, FRLG, { moneyMultiplier: 2 }), 2800);
  assert.equal(prizeMoney(brock, 14, FRLG, { doubleBattle: true }), 2800);

  const roxanne = catalog.requireTrainer("emerald", "TRAINER_ROXANNE_1");
  assert.equal(prizeMoney(roxanne, trainerLastMonLevel(roxanne), "emerald"), 1500);

  const tateAndLiza = catalog.requireTrainer("emerald", "TRAINER_TATE_AND_LIZA_1");
  assert.equal(prizeMoney(tateAndLiza, trainerLastMonLevel(tateAndLiza), "emerald"), 8400);
  assert.equal(prizeMoney(tateAndLiza, 42, "emerald", { twoOpponents: true }), 4200);

  const youngster = catalog.requireTrainer(FRLG, "TRAINER_YOUNGSTER_BEN");
  assert.equal(youngster.baseMoney, catalog.version(FRLG).classes.TRAINER_CLASS_YOUNGSTER!.money);
});

test("ginásios, Elite Four e Campeão de cada versão em ordem", () => {
  const kanto = catalog.gyms(FRLG);
  assert.deepEqual(
    kanto.map((gym) => [gym.leader, gym.badge, gym.tm?.move]),
    [
      ["TRAINER_LEADER_BROCK", "Boulder Badge", "rock-tomb"],
      ["TRAINER_LEADER_MISTY", "Cascade Badge", "water-pulse"],
      ["TRAINER_LEADER_LT_SURGE", "Thunder Badge", "shock-wave"],
      ["TRAINER_LEADER_ERIKA", "Rainbow Badge", "giga-drain"],
      ["TRAINER_LEADER_KOGA", "Soul Badge", "toxic"],
      ["TRAINER_LEADER_SABRINA", "Marsh Badge", "calm-mind"],
      ["TRAINER_LEADER_BLAINE", "Volcano Badge", "fire-blast"],
      ["TRAINER_LEADER_GIOVANNI", "Earth Badge", "earthquake"],
    ],
  );
  assert.deepEqual(kanto[0]!.trainers, ["TRAINER_CAMPER_LIAM"]);
  assert.equal(kanto[0]!.badgeFlag, "FLAG_BADGE01_GET");

  const hoenn = catalog.gyms("emerald");
  assert.deepEqual(
    hoenn.map((gym) => gym.badge),
    ["Stone Badge", "Knuckle Badge", "Dynamo Badge", "Heat Badge", "Balance Badge", "Feather Badge", "Mind Badge", "Rain Badge"],
  );
  assert.deepEqual(hoenn[0]!.trainers, ["TRAINER_JOSH", "TRAINER_TOMMY", "TRAINER_MARC"]);
  assert.deepEqual(hoenn[0]!.rematches, ["TRAINER_ROXANNE_2", "TRAINER_ROXANNE_3", "TRAINER_ROXANNE_4", "TRAINER_ROXANNE_5"]);
  assert.equal(hoenn[6]!.doubleBattle, true);

  assert.deepEqual(
    catalog.league(FRLG).map((member) => member.name),
    ["Lorelei", "Bruno", "Agatha", "Lance", "{RIVAL}"],
  );
  const champion = catalog.league(FRLG)[4]!;
  assert.deepEqual(
    champion.variants.filter((variant) => !variant.rematch).map((variant) => [variant.trainer, variant.playerStarter]),
    [
      ["TRAINER_CHAMPION_FIRST_SQUIRTLE", "charmander"],
      ["TRAINER_CHAMPION_FIRST_BULBASAUR", "squirtle"],
      ["TRAINER_CHAMPION_FIRST_CHARMANDER", "bulbasaur"],
    ],
  );
  assert.deepEqual(
    catalog.league("emerald").map((member) => member.trainer),
    ["TRAINER_SIDNEY", "TRAINER_PHOEBE", "TRAINER_GLACIA", "TRAINER_DRAKE", "TRAINER_WALLACE"],
  );
});

test("local e textos do treinador vêm do map.json e dos scripts", () => {
  const liam = catalog.requireTrainer(FRLG, "TRAINER_CAMPER_LIAM");
  assert.equal(liam.locations[0]!.map, "MAP_PEWTER_CITY_GYM");
  assert.equal(liam.locations[0]!.via, "sight");
  assert.equal(liam.picFile, "camper");
  assert.ok(catalog.trainersOnMap(FRLG, "MAP_PEWTER_CITY_GYM").some((trainer) => trainer.id === "TRAINER_LEADER_BROCK"));
  const brock = catalog.requireTrainer(FRLG, "TRAINER_LEADER_BROCK");
  assert.match(catalog.text(FRLG, brock, "intro", "en")!, /^So, you're here\. I'm BROCK\./);
  assert.ok(catalog.text(FRLG, brock, "postBattle"));
});

test("todas as equipes de gTrainers das duas versões são criadas sem erro", () => {
  for (const versionGroup of [FRLG, "emerald"] as const) {
    for (const trainer of catalog.version(versionGroup).trainers) {
      const party = createTrainerParty(data, trainer, versionGroup, {}, seededRng(trainer.index));
      assert.equal(party.length, trainer.party.length, trainer.id);
      for (const mon of party) assert.ok(mon.moves.length > 0 && mon.moves.length <= 4, `${trainer.id}: ${mon.species}`);
    }
  }
});

test("a fala do treinador na batalha é a mesma do mapa (trainers.json = campaign.json, só muda a quebra de linha)", async () => {
  const { readFile } = await import("node:fs/promises");
  const campaign = JSON.parse(await readFile(new URL("../../../data/translations/pt-BR/campaign.json", import.meta.url), "utf8")) as Record<string, { en: string; pt: string }>;
  const control = /\{(PAUSE[^}]*|PLAY_BGM[^}]*|MUS_[^}]*|PAUSE_MUSIC|RESUME_MUSIC)\}/g;
  const flat = (text: string) => text.split("\\p").join("\n").split("\\n").join(" ").split("\\l").join(" ").replace(control, "").replace(/ +/g, " ").replace(/ \n/g, "\n").trim();
  const dwayne = catalog.requireTrainer(FRLG, "TRAINER_SAILOR_DWAYNE");
  assert.equal(catalog.text(FRLG, dwayne, "intro"), "Aqui não é lugar de criança! Nem se você for bom!");
  const translations = JSON.parse(await readFile(new URL("../../../data/translations/pt-BR/trainers.json", import.meta.url), "utf8")) as Record<string, { en: string; pt: string }>;
  const differ: string[] = [];
  for (const [key, entry] of Object.entries(translations)) {
    const label = key.startsWith(FRLG + ".") ? key.slice(FRLG.length + 1) : null;
    const map = label ? campaign[label] : undefined;
    if (map && flat(map.en) === entry.en.replace(control, "").trim() && flat(map.pt) !== entry.pt) differ.push(label!);
  }
  assert.deepEqual(differ, []);
});
