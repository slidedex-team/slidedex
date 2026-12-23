import assert from "node:assert/strict";
import { test } from "node:test";
import type { StringSelectMenuBuilder } from "discord.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, startScript } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { hoennPlaces } from "../../region-map-render/hoenn.js";
import { frontierData } from "./frontierData.js";
import { visitorClass } from "./visitingHouse.js";
import { wallMapScreen } from "./wallMapScreen.js";

const HOUSE = "MAP_SOOTOPOLIS_CITY_MYSTERY_EVENTS_HOUSE_1F";
const visitor = { userId: "2", name: "misty", female: true, facilityClass: "FACILITY_CLASS_PICNICKER", greeting: "Vamos lá amiga", won: "Você venceu!", lost: "Eu venci!" };

function trainer(): Player {
  const p = player(loadWorld("hoenn"));
  Object.assign(p, { state: newHoennGame(), playerName: "Brendan" });
  p.members.push(...[1, 2, 3].map((id) => ({ id, dex: 263, level: 20, moves: ["tackle"], friendship: 70, pokemon: {} as PokemonInstance })));
  return p;
}
const said = (p: Player) => p.state.frames.map((frame) => frame.text).join(" ");
/** Segue o script até uma pausa do tipo pedido, dizendo sim no caminho. */
async function until(p: Player, kind: string): Promise<void> {
  for (let guard = 0; guard < 40 && p.state.script?.pause?.kind !== kind; guard++) {
    const pause = p.state.script?.pause;
    if (pause?.kind === "yesno") await answerScript(p, 1, mapEntry);
    else if (p.state.script) await resumeScript(p);
    else await settle(p);
  }
  assert.equal(p.state.script?.pause?.kind, kind);
}

test("Sootopolis: sem visitante, a escada fica fechada e o senhor só gosta de ver batalhas", async () => {
  const p = trainer();
  await mapEntry.enterMap(p, HOUSE, 3, 5, "up");
  await settle(p);
  assert.notEqual(p.state.vars.VAR_TEMP_1, 1);
  await startScript(p, "SootopolisCity_MysteryEventsHouse_1F_EventScript_OldMan", mapEntry);
  assert.equal(p.state.script?.pause?.kind === "yesno", false);
});

for (const [outcome, farewell] of [[1, /Você venceu!/], [2, /Eu venci!/]] as const) {
  test("Sootopolis: o visitante espera embaixo com o desenho da classe dele, luta e se despede (resultado " + outcome + ")", async () => {
    const p = trainer();
    p.visitingTrainer = async () => visitor;
    await mapEntry.enterMap(p, HOUSE, 3, 5, "up");
    await settle(p);
    assert.equal(p.state.vars.VAR_TEMP_1, 1);
    p.state.frames = [];
    p.state.vars.VAR_FACING = 2;
    await startScript(p, "SootopolisCity_MysteryEventsHouse_1F_EventScript_OldMan", mapEntry);
    assert.match(said(p), /misty/);
    await until(p, "party");
    p.state.strVars.SLIDEDEX_HALF_PARTY = "1,2,3";
    await answerScript(p, 1, mapEntry);
    p.state.frames = [];
    await until(p, "battle");
    assert.equal(p.state.map, "MAP_SOOTOPOLIS_CITY_MYSTERY_EVENTS_HOUSE_B1F");
    assert.equal(p.state.vars.VAR_OBJ_GFX_ID_0, frontierData().classes.FACILITY_CLASS_PICNICKER!.gfx);
    assert.match(said(p), /Vamos lá amiga/);
    assert.deepEqual(p.state.script?.pause, { kind: "battle", trainer: "EREADER", early: false, tower: true, ereader: true });
    p.state.vars.SLIDEDEX_BATTLE_OUTCOME = outcome;
    p.state.frames = [];
    for (let guard = 0; guard < 20 && ((p.state.map as string) !== HOUSE || p.state.script || p.state.vars.VAR_SOOTOPOLIS_MYSTERY_EVENTS_STATE); guard++) {
      if (p.state.script) await resumeScript(p);
      else await settle(p);
    }
    assert.match(said(p), farewell);
    assert.equal(p.state.map, HOUSE);
    assert.equal(p.state.vars.VAR_SOOTOPOLIS_MYSTERY_EVENTS_STATE, 0, "o senhor já comentou a batalha");
  });
}

test("a classe do visitante sai dos bytes do ID dele, entre as da Battle Tower", () => {
  const { male, female } = frontierData().towerClasses;
  assert.deepEqual([male.length, female.length], [30, 20]);
  assert.equal(visitorClass(false, 0x0102, 0x0304), male[10]);
  assert.equal(visitorClass(true, 0xffff, 0xffff), female[1020 % 20]);
  for (const name of [...male, ...female]) assert.ok(frontierData().classes[name]?.gfx && frontierData().classes[name]?.pic, name);
});

test("o mapa da parede do Centro Pokémon abre com o cursor no jogador, aponta um lugar e fecha", async () => {
  const p = trainer();
  await mapEntry.enterMap(p, "MAP_OLDALE_TOWN_POKEMON_CENTER_1F", 7, 5, "up");
  await settle(p);
  p.state.frames = [];
  await startScript(p, "EventScript_RegionMap", mapEntry);
  await until(p, "wall-map");
  const session = { userId: "1", host: p, state: p.state, container: {} } as unknown as Session;
  const pause = () => p.state.script!.pause as { kind: "wall-map"; at?: { x: number; y: number } };
  const first = await wallMapScreen.view(session, pause());
  assert.match(first.text!, /Você está em \*\*Oldale Town\*\*/);
  assert.ok(first.image!.png.length > 1000);
  assert.ok(first.rows.length <= 5);
  for (const component of first.rows.flatMap((line) => line.components)) component.toJSON();
  const all = hoennPlaces(p.state.flags);
  const offered = first.rows.flatMap((line) => line.components).flatMap((component) => ("options" in component ? component.options : []));
  assert.equal(offered.length, all.length, "todo lugar conhecido está num select");
  assert.ok(all.filter((place) => place.kind === "route").length > 25);
  const place = all.find(({ name }) => /rustboro/i.test(name))!;
  await wallMapScreen.act(session, pause(), ["p", "0"], [place.x + "." + place.y + ".0"]);
  const second = await wallMapScreen.view(session, pause());
  assert.match(second.text!, /rustboro/i);
  assert.ok((second.rows[0]!.components[0] as StringSelectMenuBuilder).options.length > 0);
  await wallMapScreen.act(session, pause(), ["p", "0"], ["99.99.0"]);
  assert.deepEqual(pause().at, { x: place.x, y: place.y }, "um lugar que não existe não move o cursor");
  await wallMapScreen.act(session, pause(), ["h"], []);
  assert.equal(pause().at, undefined);
  await wallMapScreen.act(session, pause(), ["ok"], []);
  assert.equal(p.state.script, undefined);
});
