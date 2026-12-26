import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { seededRng } from "../pokemon/rng.js";
import { loadTrainerCatalog } from "./data.js";
import { createTrainerParty } from "./party.js";
import { namingTeam, RUBY_SAPPHIRE_NAMES } from "./rubySapphire.js";
import type { TrainerData } from "./types.js";

/** Os treinadores que um save de Ruby ou de Sapphire encontra (docs/versoes.md). */

const data = await GameData.load();
const catalog = await loadTrainerCatalog();
const RUBY_SAPPHIRE = ["ruby", "sapphire"] as const;
const team = (trainer: TrainerData) => trainer.party.map((mon) => mon.speciesName + " " + mon.level).join(", ");
const who = (trainer: TrainerData | undefined) => trainer && [trainer.id, trainer.className, trainer.name].join(" ");

test("Wallace é o líder de Sootopolis e Steven é o Campeão, em Ruby e em Sapphire", () => {
  for (const edition of RUBY_SAPPHIRE) {
    // o ginásio do Emerald chama o Juan; o do pokeruby, o próprio Wallace
    for (const id of ["TRAINER_JUAN_1", "TRAINER_WALLACE"]) {
      const wallace = catalog.trainerIn(edition, id, "MAP_SOOTOPOLIS_CITY_GYM_1F")!;
      assert.equal(who(wallace), "TRAINER_WALLACE LEADER WALLACE");
      assert.equal(team(wallace), "luvdisc 40, whiscash 42, sealeo 40, seaking 42, milotic 43");
    }
    // a sala do Campeão do Emerald chama o Wallace; a do pokeruby, o Steven
    for (const id of ["TRAINER_WALLACE", "TRAINER_STEVEN"]) {
      const steven = catalog.trainerIn(edition, id, "MAP_EVER_GRANDE_CITY_CHAMPIONS_ROOM")!;
      assert.equal(who(steven), "TRAINER_STEVEN CHAMPION STEVEN");
      assert.equal(team(steven), "skarmory 57, claydol 55, aggron 56, cradily 56, armaldo 56, metagross 58");
      assert.equal(steven.picFile, "steven");
    }
    // o Steven de depois da Liga, em Meteor Falls, só existe no Emerald
    assert.equal(catalog.trainerIn(edition, "TRAINER_STEVEN", "MAP_METEOR_FALLS_STEVENS_CAVE"), catalog.trainer("emerald", "TRAINER_STEVEN"));
  }
  const { gyms, league } = catalog.version("ruby-sapphire");
  assert.deepEqual(gyms.map((gym) => gym.leader.slice(8)), ["ROXANNE", "BRAWLY", "WATTSON", "FLANNERY", "NORMAN", "WINONA", "TATE_AND_LIZA", "WALLACE"]);
  assert.deepEqual(league.map((member) => member.name), ["Sidney", "Phoebe", "Glacia", "Drake", "Steven"]);
});

test("os líderes têm o time do cartucho", () => {
  for (const edition of RUBY_SAPPHIRE) {
    assert.equal(team(catalog.trainerIn(edition, "TRAINER_NORMAN_1")!), "slaking 28, vigoroth 30, slaking 31");
    assert.equal(team(catalog.trainerIn(edition, "TRAINER_FLANNERY_1")!), "slugma 26, slugma 26, torkoal 28");
  }
  assert.equal(team(catalog.trainerIn("emerald", "TRAINER_NORMAN_1")!), "spinda 27, vigoroth 27, linoone 29, slaking 31");
});

test("a equipe vilã é a Magma em Ruby e a Aqua em Sapphire, com o nome do Emerald ou o do pokeruby", () => {
  const pair = (id: string) => RUBY_SAPPHIRE.map((edition) => who(catalog.trainerIn(edition, id)));
  for (const id of ["TRAINER_GRUNT_PETALBURG_WOODS", "TRAINER_PETALBURG_WOODS_GRUNT"]) assert.deepEqual(pair(id), ["TRAINER_GRUNT_36 TEAM MAGMA GRUNT", "TRAINER_GRUNT_9 TEAM AQUA GRUNT"]);
  assert.deepEqual(pair("TRAINER_ARCHIE"), ["TRAINER_MAXIE_2 MAGMA LEADER MAXIE", "TRAINER_ARCHIE_2 AQUA LEADER ARCHIE"]);
  assert.deepEqual(pair("TRAINER_SHELLY_WEATHER_INSTITUTE"), ["TRAINER_COURTNEY_1 MAGMA ADMIN COURTNEY", "TRAINER_SHELLY_1 AQUA ADMIN SHELLY"]);
  const [ruby, sapphire] = RUBY_SAPPHIRE.map((edition) => catalog.trainerIn(edition, "TRAINER_GRUNT_MUSEUM_1")!);
  assert.equal(catalog.className("emerald", ruby!), "Equipe Magma");
  assert.equal(catalog.className("emerald", sapphire!), "Equipe Aqua");
  assert.equal(namingTeam("Somos a Equipe {EVIL_TEAM}!", ruby!), "Somos a Equipe Magma!");
  assert.equal(namingTeam("We're TEAM {EVIL_TEAM}!", sapphire!), "We're TEAM AQUA!");
});

test("quem só existe no Emerald continua sendo o do Emerald", () => {
  // o Kevin, o Jeff e outros têm o nome em Ruby e Sapphire, mas lá são treinadores que sobraram, sem lugar no jogo
  for (const id of ["TRAINER_BRENDAN_RUSTBORO_MUDKIP", "TRAINER_GRUNT_MAGMA_HIDEOUT_1", "TRAINER_ROXANNE_2", "TRAINER_KEVIN", "TRAINER_JEFF"])
    for (const edition of RUBY_SAPPHIRE) assert.equal(catalog.trainerIn(edition, id), catalog.requireTrainer("emerald", id), id);
});

test("cada nome da tabela existe nos dois lados, e todo treinador com lugar em Ruby e Sapphire é alcançado", () => {
  const { symbols, trainers } = catalog.version("ruby-sapphire");
  for (const [emerald, ruby] of Object.entries(RUBY_SAPPHIRE_NAMES)) {
    catalog.requireTrainer("emerald", emerald);
    for (const edition of RUBY_SAPPHIRE) if (ruby) catalog.requireTrainer("ruby-sapphire", symbols![edition][ruby] ?? ruby);
  }
  const placed = (trainer: TrainerData) => trainer.locations.some((place) => place.via !== "rematch" && place.map !== "MAP_ROUTE104_PROTOTYPE");
  const reached = new Set(RUBY_SAPPHIRE.flatMap((edition) => catalog.version("emerald").trainers.map((trainer) => catalog.trainerIn(edition, trainer.id, trainer.locations[0]?.map))));
  assert.deepEqual(trainers.filter((trainer) => placed(trainer) && !reached.has(trainer)).map((trainer) => trainer.id), []);
});

test("Emerald, FireRed e LeafGreen buscam o treinador de sempre", () => {
  for (const [edition, versionGroup] of [["emerald", "emerald"], ["firered", "firered-leafgreen"], ["leafgreen", "firered-leafgreen"]] as const)
    for (const trainer of catalog.version(versionGroup).trainers) assert.equal(catalog.trainerIn(edition, trainer.id, trainer.locations[0]?.map), catalog.trainer(versionGroup, trainer.id));
});

test("sem golpe escolhido, o time usa os golpes por nível de Ruby e Sapphire", () => {
  const { trainers } = catalog.version("ruby-sapphire");
  const moves = (trainer: TrainerData, options = {}) => createTrainerParty(data, trainer, "emerald", options, seededRng(1)).map((mon) => mon.moves.map((slot) => slot.move));
  const plain = trainers.filter((trainer) => trainer.party.length && trainer.party.every((mon) => !mon.moves));
  const changed = plain.filter((trainer) => JSON.stringify(moves(trainer)) !== JSON.stringify(moves(trainer, { learnset: "ruby-sapphire" })));
  assert.ok(changed.length > 100, String(changed.length));
  const trainer = changed[0]!;
  const [first] = trainer.party;
  const learned = data.learnset(first!.speciesName, "ruby-sapphire")!.levelUp.filter((entry) => entry.level <= first!.level).map((entry) => entry.move);
  for (const move of moves(trainer, { learnset: "ruby-sapphire" })[0]!) assert.ok(learned.includes(move), move);
});

test("as falas são as do cartucho, em português, e os bits da IA seguem a ordem do pokeruby", () => {
  const steven = catalog.trainerIn("ruby", "TRAINER_WALLACE", "MAP_EVER_GRANDE_CITY_CHAMPIONS_ROOM")!;
  assert.equal(catalog.text("emerald", steven, "defeat", "en"), catalog.version("ruby-sapphire").texts[steven.texts.defeat!]);
  const roxanne = catalog.trainerIn("sapphire", "TRAINER_ROXANNE_1")!;
  assert.notEqual(catalog.text("emerald", roxanne, "defeat"), catalog.text("emerald", roxanne, "defeat", "en"));
  assert.ok(catalog.trainerIn("ruby", "TRAINER_GABBY_AND_TY_5")!.texts.intro);
  // no pokeruby, o bit 1 é a viabilidade (constants do Emerald: tentar derrubar)
  const ais = new Set(catalog.version("ruby-sapphire").trainers.filter((trainer) => trainer.aiFlags.length === 2).map((trainer) => trainer.aiFlags.join()));
  assert.ok(ais.has("AI_SCRIPT_CHECK_BAD_MOVE,AI_SCRIPT_CHECK_VIABILITY"), [...ais].join(" "));
});
