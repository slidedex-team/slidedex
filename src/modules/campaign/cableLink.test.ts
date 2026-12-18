import assert from "node:assert/strict";
import { test } from "node:test";
import { allSeated, battleOrder, isLinkRoom, linkRoom, linkedWith, matchLink, seatedOf, seatFacing, seatLabel, seatOfScript } from "./cableClub.js";
import type { CampaignState, ScriptPause } from "./state.js";
import { loadWorld } from "./world.js";

const world = loadWorld();
const waiting = (pause: ScriptPause) => ({ script: { stack: [], pause } }) as Pick<CampaignState, "script">;

test("salas de link: Trade Center e os dois Colosseums estão no jogo, com as cadeiras e as falas em português", () => {
  for (const id of ["MAP_TRADE_CENTER", "MAP_BATTLE_COLOSSEUM_2P", "MAP_BATTLE_COLOSSEUM_4P"]) {
    assert.ok(world.maps[id], id);
    assert.ok(isLinkRoom(id));
  }
  assert.ok(!isLinkRoom("MAP_UNION_ROOM"));
  assert.deepEqual(world.maps.MAP_TRADE_CENTER!.coords.map((coord) => [coord.x, coord.y, seatOfScript(coord.script)]), [[4, 5, 0], [7, 5, 1]]);
  assert.deepEqual(world.maps.MAP_BATTLE_COLOSSEUM_4P!.coords.map((coord) => seatOfScript(coord.script)).sort(), [0, 1, 2, 3]);
  // o código C chama estes scripts nas salas (overworld.c)
  for (const label of ["TradeCenter_ConfirmLeaveRoom", "CableClub_EventScript_DoLinkRoomExit", "TradeCenter_EventScript_Attendant", "BattleColosseum_2P_EventScript_Attendant"]) assert.ok(world.scripts.scripts[label], label);
  assert.equal(world.texts.Text_TakeSeatStartTrade, "Sente-se, por favor, e comece\\na sua troca.");
  assert.match(world.texts.Text_TerminateLinkIfYouLeaveRoom!, /encerrada/);
  assert.match(world.texts.Text_TakeSeatStartBattle!, /batalha/);
  // SpawnLinkPlayers: cada jogador aparece ao lado do anterior, nas saídas da sala
  assert.deepEqual(linkRoom("trade"), { map: "MAP_TRADE_CENTER", x: 5, y: 8 });
  assert.deepEqual(linkRoom("double"), { map: "MAP_BATTLE_COLOSSEUM_2P", x: 6, y: 8 });
  assert.deepEqual(linkRoom("multi"), { map: "MAP_BATTLE_COLOSSEUM_4P", x: 5, y: 8 });
});

test("cabo: quem chega entra no grupo de quem chamou; a multi só liga quando os 4 entraram; outro serviço não liga", () => {
  const leader = waiting({ kind: "link", mode: "trade", waiting: ["b"] });
  assert.deepEqual(matchLink("b", "trade", undefined, [{ userId: "a", state: leader }]), { kind: "join", leader: "a", members: ["a", "b"], ready: true });
  assert.deepEqual(matchLink("b", "single", undefined, [{ userId: "a", state: leader }]), { kind: "diff", leader: "a", mode: "trade" });
  assert.equal(matchLink("c", "trade", undefined, [{ userId: "a", state: leader }]), undefined);

  const multi = waiting({ kind: "link", mode: "battle", format: "multi", partner: "c", waiting: ["b", "c", "d"] });
  const joined = waiting({ kind: "link", mode: "battle", format: "multi", joined: "a" });
  assert.deepEqual(matchLink("b", "multi", undefined, [{ userId: "a", state: multi }]), { kind: "join", leader: "a", members: ["a", "b", "c", "d"], ready: false });
  assert.equal((matchLink("d", "multi", undefined, [{ userId: "a", state: multi }, { userId: "b", state: joined }]) as { ready: boolean }).ready, false);
  assert.equal((matchLink("d", "multi", undefined, [{ userId: "a", state: multi }, { userId: "b", state: joined }, { userId: "c", state: joined }]) as { ready: boolean }).ready, true);
});

test("cadeiras: todos sentados em lugares diferentes; a multi junta as cadeiras 0 e 2 contra 1 e 3", () => {
  const link = { mode: "trade" as const, members: ["a", "b"], id: 0 };
  const seated = (seat: number | undefined, map = "MAP_TRADE_CENTER") => ({ map, link: { ...link, ...(seat === undefined ? {} : { seat }) }, script: seat === undefined ? undefined : { stack: [], pause: { kind: "seat" as const } } });
  assert.equal(allSeated(link, seatedOf(link, new Map([["a", seated(0)], ["b", seated(undefined)]]))), false);
  assert.equal(allSeated(link, seatedOf(link, new Map([["a", seated(0)], ["b", seated(0)]]))), false, "a mesma cadeira não vale");
  assert.equal(allSeated(link, seatedOf(link, new Map([["a", seated(0)], ["b", seated(1, "MAP_VIRIDIAN_CITY_POKEMON_CENTER_2F")]]))), false);
  const both = seatedOf(link, new Map([["a", seated(1)], ["b", seated(0)]]));
  assert.equal(allSeated(link, both), true);
  assert.deepEqual(battleOrder(both), ["b", "a"]);
  assert.deepEqual(battleOrder(new Map([["a", 1], ["b", 0], ["c", 3], ["d", 2]])), ["b", "d", "a", "c"]);
  // GetDirectionForEventScript e os nomes no menu
  assert.equal(seatFacing(0), "right");
  assert.equal(seatFacing(3), "left");
  assert.equal(seatLabel("MAP_TRADE_CENTER", 1), "Sentar à direita");
  assert.equal(seatLabel("MAP_BATTLE_COLOSSEUM_4P", 2), "Lado esquerdo (embaixo)");
  assert.ok(linkedWith({ link }, "b"));
  assert.ok(!linkedWith({ link }, "z"));
  assert.ok(!linkedWith({}, "b"));
});
