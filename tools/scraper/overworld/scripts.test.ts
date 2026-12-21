import assert from "node:assert/strict";
import { test } from "node:test";
import { parseScriptFile, type CampaignScripts } from "./scripts.js";

test("parseScriptFile: o nome dado com .set vira a flag de verdade, como o .equ", () => {
  // data/maps/SevenIsland_SevaultCanyon_House/scripts.inc
  const source = [
    ".set DID_CHANSEY_DANCE, FLAG_TEMP_2",
    ".equ PLAYER_X_POS, VAR_0x8004",
    "SevenIsland_SevaultCanyon_House_EventScript_ChanseyDanceMan::",
    "\tgoto_if_set DID_CHANSEY_DANCE, SevenIsland_SevaultCanyon_House_EventScript_AlreadyDanced",
    "\tsetflag DID_CHANSEY_DANCE",
    "\tgetplayerxy PLAYER_X_POS, VAR_0x8005",
    "\tend",
  ].join("\n");
  const into: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  parseScriptFile(source, into);
  assert.deepEqual(into.scripts.SevenIsland_SevaultCanyon_House_EventScript_ChanseyDanceMan, [
    ["goto_if_set", "FLAG_TEMP_2", "SevenIsland_SevaultCanyon_House_EventScript_AlreadyDanced"],
    ["setflag", "FLAG_TEMP_2"],
    ["getplayerxy", "VAR_0x8004", "VAR_0x8005"],
    ["end"],
  ]);
});
