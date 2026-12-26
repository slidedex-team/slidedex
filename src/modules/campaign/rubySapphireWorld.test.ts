import assert from "node:assert/strict";
import { test } from "node:test";
import { withEdition } from "./edition.js";
import { mapEntry } from "./engine.js";
import { has, hoennPlayer } from "./playthroughKit.js";
import { runSilently } from "./script.js";
import { loadWorld } from "./world.js";
import { hoennMapScreen } from "../region-map-render/campaignMap.js";

const base = loadWorld("hoenn");
const EDITIONS = ["ruby", "sapphire"] as const;

/** Quem está à vista no mapa assim que o jogo começa. */
async function newGame(edition: (typeof EDITIONS)[number]) {
  const p = hoennPlayer(withEdition(base, edition));
  await runSilently(p, "EventScript_ResetAllMapFlags", mapEntry);
  return { p, visible: (map: string) => p.world.maps[map]!.objects.filter((object) => !object.flag || !has(p, object.flag)).map((object) => object.id) };
}

test("Ruby e Sapphire: no começo do jogo está escondido quem o cartucho esconde", async () => {
  for (const edition of EDITIONS) {
    const { visible } = await newGame(edition);
    const sootopolis = visible("MAP_SOOTOPOLIS_CITY");
    for (const id of ["3", "4", "6", "7", "8", "9", "11"]) assert.ok(sootopolis.includes(id), edition + ": morador " + id + " de Sootopolis");
    for (const id of ["1", "2"]) assert.ok(!sootopolis.includes(id), edition + ": a mulher " + id + " da Cave of Origin só vem depois");
    const house = visible("MAP_MOSSDEEP_CITY_STEVENS_HOUSE");
    assert.ok(house.includes("1") && !house.includes("3"), edition + ": o Steven em casa, sem a bola do Dive no chão");
    const falls = visible("MAP_METEOR_FALLS_1F_1R");
    assert.deepEqual(["5", "6", "7", "8", "9"].filter((id) => falls.includes(id)), ["5", "6"], edition + ": só a equipe vilã em Meteor Falls");
  }
});

test("Ruby e Sapphire: a Liga abre o mesmo pós-game do Emerald", async () => {
  for (const edition of EDITIONS) {
    const { p, visible } = await newGame(edition);
    assert.ok(p.world.scripts.scripts.RS_EverGrandeCity_HallOfFame_EventScript_EnterHallOfFame!.some(([op, label]) => op === "call" && label === "EverGrandeCity_HallOfFame_EventScript_SetGameClearFlags"));
    await runSilently(p, "EverGrandeCity_HallOfFame_EventScript_SetGameClearFlags", mapEntry);
    assert.equal(Number(p.state.vars.VAR_DEX_UPGRADE_JOHTO_STARTER_STATE), 1, edition + ": a Pokédex Nacional e os iniciais de Johto");
    assert.equal(Number(p.state.vars.VAR_FOSSIL_MANIAC_STATE), 1, edition + ": o Desert Underpass");
    assert.ok(has(p, "FLAG_HIDE_SAFARI_ZONE_SOUTH_CONSTRUCTION_WORKERS") && !has(p, "FLAG_HIDE_SAFARI_ZONE_SOUTH_EAST_EXPANSION"), edition + ": a parte nova da Safari Zone");
    assert.ok(visible("MAP_SLATEPORT_CITY_HARBOR").includes("LOCALID_SLATEPORT_HARBOR_SS_TIDAL"), edition + ": o S.S. Tidal no porto");
  }
});

test("Ruby e Sapphire: o Scott e o Match Call do Birch entram nas cenas do cartucho, com a equipe da versão", () => {
  for (const edition of EDITIONS) {
    const { scripts, texts } = { scripts: withEdition(base, edition).scripts.scripts, texts: withEdition(base, edition).texts };
    const does = (label: string, ...command: string[]) => scripts[label]!.some((line) => line.join(" ") === command.join(" "));
    assert.ok(does("RS_SlateportCity_OceanicMuseum_2F_EventScript_CaptStern", "setvar", "VAR_SLATEPORT_OUTSIDE_MUSEUM_STATE", "1"));
    assert.ok(does("RS_SlateportCity_OceanicMuseum_2F_EventScript_CaptStern", "call_if_eq", "VAR_REGISTER_BIRCH_STATE", "0", "SlateportCity_OceanicMuseum_2F_EventScript_ReadyRegisterBirch"));
    assert.ok(does("RS_SlateportCity_Harbor_EventScript_EvilTeamEscapeScene", "setflag", "FLAG_HIDE_LILYCOVE_MOTEL_SCOTT"));
    assert.ok(does("RS_MossdeepCity_StevensHouse_EventScript_StevenGivesDive", "setflag", "FLAG_HIDE_MOSSDEEP_CITY_SCOTT"));
    assert.match(texts.SlateportCity_Text_YouDroveTeamAquaAway!, edition === "ruby" ? /Equipe Magma/ : /Equipe Aqua/);
  }
});

test("Ruby e Sapphire: toda porta e todo warp leva a um mapa que existe, e o chão da Sky Pillar é o rachado", () => {
  for (const edition of EDITIONS) {
    const world = withEdition(base, edition);
    for (const [label, commands] of Object.entries(world.scripts.scripts)) {
      if (!label.startsWith("RS_")) continue;
      for (const [op, map] of commands) if (/^(warp|setescapewarp|setholewarp|setdivewarp)/.test(op!) && map!.startsWith("MAP_")) assert.ok(world.maps[map!], edition + ": " + label + " leva a " + map);
    }
    for (const map of Object.values(world.maps)) if (!base.maps[map.id] || map.warps !== base.maps[map.id]!.warps) for (const warp of map.warps) assert.ok(warp.dest === "MAP_DYNAMIC" || world.maps[warp.dest]?.warps[warp.destWarp], edition + ": porta de " + map.id + " para " + warp.dest);
    for (const floor of ["1F", "2F", "3F", "4F", "5F"]) assert.ok(!JSON.stringify(world.scripts.scripts["SkyPillar_" + floor + "_OnTransition"]).includes("CleanFloor"), edition + ": Sky Pillar " + floor);
  }
});

test("Ruby e Sapphire: os mapas que só eles têm aparecem no mapa de Hoenn, no lugar certo", () => {
  for (const edition of EDITIONS) {
    const world = withEdition(base, edition);
    const at = (map: string) => hoennMapScreen({ ...hoennPlayer(world).state, edition, map }, "male", "wall").cursor;
    for (const map of Object.keys(world.maps).filter((id) => !base.maps[id])) assert.notDeepEqual(at(map), { x: 0, y: 0 }, edition + " " + map);
    assert.deepEqual(at("MAP_MAGMA_HIDEOUT_1F"), { x: 19, y: 3 }, edition + ": o esconderijo fica em Lilycove");
  }
});
