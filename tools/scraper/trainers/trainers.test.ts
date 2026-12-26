import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeGameString, parseFullCharmap, parseParties, tmHmAliases } from "./parseTrainers.js";
import { parseRubyAiFlags, parseTrainerSymbols, rubyScript } from "./ruby.js";
import { humanizeMapName, titleCase } from "./scrapeTrainers.js";
import { cleanGameText, indexScripts, parseTrainerBattle, postBattleText, reachableBattles } from "./scripts.js";

test("trainerbattle_* e trainerbattle cru viram treinador + textos", () => {
  assert.deepEqual(parseTrainerBattle("trainerbattle_single TRAINER_LEADER_BROCK, A_Text_Intro, A_Text_Defeat, A_EventScript_Defeated, NO_MUSIC"), {
    macro: "trainerbattle_single",
    trainer: "TRAINER_LEADER_BROCK",
    texts: { intro: "A_Text_Intro", defeat: "A_Text_Defeat" },
    continueScript: "A_EventScript_Defeated",
  });
  assert.deepEqual(parseTrainerBattle("trainerbattle_earlyrival TRAINER_RIVAL_X, RIVAL_BATTLE_TUTORIAL, A_Text_Defeat, Text_RivalVictory")?.texts, {
    defeat: "A_Text_Defeat",
    victory: "Text_RivalVictory",
  });
  assert.deepEqual(parseTrainerBattle("trainerbattle TRAINER_BATTLE_CONTINUE_SCRIPT, TRAINER_COLE, LOCALID_COLE, B_Text_Intro, B_Text_Defeat, B_EventScript_Check"), {
    macro: "trainerbattle",
    trainer: "TRAINER_COLE",
    texts: { intro: "B_Text_Intro", defeat: "B_Text_Defeat" },
    continueScript: "B_EventScript_Check",
  });
});

test("scripts: object event chega ao trainerbattle seguindo goto e acha o pós-batalha", () => {
  const index = indexScripts(
    new Map([
      [
        "data/maps/Test/scripts.inc",
        [
          "Test_EventScript_Obj::",
          "\tgoto_if_eq VAR_STARTER_MON, 2, Test_EventScript_Battle",
          "\tend",
          "Test_EventScript_Battle::",
          "\ttrainerbattle_single TRAINER_X, Test_Text_Intro, Test_Text_Defeat",
          "\tmsgbox Test_Text_Post, MSGBOX_AUTOCLOSE",
          "\tend",
          "Test_Text_Intro::",
          '\t.string "Hi, {PLAYER}!\\n"',
          '\t.string "Let\'s go{PAUSE 0x20}.\\p"',
          '\t.string "POKéMON!{PLAY_BGM}{MUS_ENCOUNTER_GYM_LEADER}$"',
        ].join("\n"),
      ],
    ]),
  );
  const byLabel = new Map(index.battles.map((call) => [call.label, [call]]));
  const reached = reachableBattles(index, "Test_EventScript_Obj", byLabel);
  assert.equal(reached.length, 1);
  assert.equal(reached[0]!.starter, 2);
  assert.equal(postBattleText(index, reached[0]!.call), "Test_Text_Post");
  assert.equal(cleanGameText(index.texts.get("Test_Text_Intro")!), "Hi, {PLAYER}! Let's go.\nPOKéMON!");
});

test("scripts: o object event da rota chega à batalha em data/scripts/trainers.inc, mas não a outros scripts comuns", () => {
  const index = indexScripts(
    new Map([
      ["data/scripts/trainers.inc", ["Route3_EventScript_Ben::", "\ttrainerbattle_single TRAINER_YOUNGSTER_BEN, Route3_Text_BenIntro, Route3_Text_BenDefeat", "\tgoto_if_eq VAR_RESULT, TRUE, Route3_EventScript_BenRematch", "\tend", "Route3_EventScript_BenRematch::", "\ttrainerbattle_rematch TRAINER_YOUNGSTER_BEN, Route3_Text_BenRematchIntro, Route3_Text_BenDefeat", "\tend"].join("\n")],
      ["data/scripts/other.inc", ["Common_EventScript_Battle::", "\ttrainerbattle_single TRAINER_OTHER, Common_Text_Intro, Common_Text_Defeat", "\tend"].join("\n")],
    ]),
  );
  const byLabel = new Map<string, typeof index.battles>();
  for (const call of index.battles) byLabel.set(call.label, [...(byLabel.get(call.label) ?? []), call]);
  assert.deepEqual(reachableBattles(index, "Route3_EventScript_Ben", byLabel).map(({ call }) => call.macro + " " + call.trainer), ["trainerbattle_single TRAINER_YOUNGSTER_BEN", "trainerbattle_rematch TRAINER_YOUNGSTER_BEN"]);
  assert.deepEqual(reachableBattles(index, "Common_EventScript_Battle", byLabel), []);
});

test("scripts: rótulos seguidos são o mesmo texto", () => {
  const { texts } = indexScripts(new Map([["data/text/gabby_and_ty.inc", ["Route111_Text::", "Route118_Text::", '\t.string "Hi!\\n"', '\t.string "Again!$"', "", "Other_Text::", '\t.string "Bye!$"'].join("\n")]]));
  assert.deepEqual([...texts], [["Route111_Text", "Hi!\\nAgain!$"], ["Route118_Text", "Hi!\\nAgain!$"], ["Other_Text", "Bye!$"]]);
});

test("pokeruby: cada versão monta o script com os seus treinadores", () => {
  const symbols = parseTrainerSymbols([".ifdef SAPPHIRE", ".set TRAINER_WOODS_GRUNT, TRAINER_GRUNT_9", ".else", ".set TRAINER_WOODS_GRUNT, TRAINER_GRUNT_36", ".endif"].join("\n"));
  assert.deepEqual(symbols, { ruby: { TRAINER_WOODS_GRUNT: "TRAINER_GRUNT_36" }, sapphire: { TRAINER_WOODS_GRUNT: "TRAINER_GRUNT_9" } });
  const source = ["\ttrainerbattle_single TRAINER_WOODS_GRUNT, A, B", ".ifdef SAPPHIRE", "\tmsgbox Sea", ".else", "\tmsgbox Land", ".endif"].join("\n");
  assert.deepEqual(rubyScript(source, "ruby", symbols).split("\n").filter(Boolean), ["\ttrainerbattle_single TRAINER_GRUNT_36, A, B", "\tmsgbox Land"]);
  assert.deepEqual(rubyScript(source, "sapphire", symbols).split("\n").filter(Boolean), ["\ttrainerbattle_single TRAINER_GRUNT_9, A, B", "\tmsgbox Sea"]);
  assert.deepEqual(parseRubyAiFlags("BattleAIs::\n\t.4byte AI_CheckBadMove\n\t.4byte AI_CheckViability\n\t.4byte AI_TryToFaint\n\n"), ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_CHECK_VIABILITY", "AI_SCRIPT_TRY_TO_FAINT"]);
});

test("charmap, macros de party e aliases de TM", () => {
  const charmap = parseFullCharmap("' ' = 00\n'A' = BB\n'B' = BC\n'\\'' = B4\nPKMN = 53 54\n");
  assert.deepEqual(encodeGameString("AB'{PKMN}", charmap), [0xbb, 0xbc, 0xb4, 0x53, 0x54]);
  const parties = parseParties(
    "#define DUMMY \\\n    { \\\n        .lvl = 5, \\\n        .species = SPECIES_EKANS, \\\n    }\nstatic const struct TrainerMonNoItemDefaultMoves sParty_X[] = {DUMMY};\n",
    new Map(),
  );
  assert.deepEqual(parties.get("sParty_X"), [{ iv: 0, lvl: 5, species: "SPECIES_EKANS", heldItem: null, moves: null }]);
  const aliases = tmHmAliases("#define FOREACH_TM(F) \\\n    F(FOCUS_PUNCH) \\\n    F(DRAGON_CLAW)\n\n#define FOREACH_HM(F) \\\n    F(CUT)\n");
  assert.equal(aliases.get("ITEM_TM_DRAGON_CLAW"), "ITEM_TM02");
  assert.equal(aliases.get("ITEM_HM_CUT"), "ITEM_HM01");
});

test("nomes legíveis de mapas e seções", () => {
  assert.equal(humanizeMapName("PewterCity_Gym"), "Pewter City Gym");
  assert.equal(humanizeMapName("MtMoon_B1F"), "Mt. Moon B1F");
  assert.equal(humanizeMapName("Route3"), "Route 3");
  assert.equal(titleCase("POKéMON LEAGUE"), "Pokémon League");
  assert.equal(titleCase("DIGLETT'S CAVE"), "Diglett's Cave");
  assert.equal(titleCase("LT. SURGE"), "Lt. Surge");
});
