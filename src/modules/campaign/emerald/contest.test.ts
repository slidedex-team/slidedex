import assert from "node:assert/strict";
import { test } from "node:test";
import { seededRng } from "../../../domain/pokemon/rng.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, runSilently, snapshot, startScript, type PartyMember } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame, type SceneFrame } from "../state.js";
import { loadWorld } from "../world.js";
import { contestData, PLAYER, totalPoints } from "./contestRules.js";
import { emeraldAct } from "./screens.js";

const world = loadWorld("hoenn");
const best = { cool: 255, beauty: 255, cute: 255, smart: 255, tough: 255, sheen: 255 };

function trainer(map: string, member: Partial<PartyMember> = {}, seed = 1): Player {
  const p = player(world);
  Object.assign(p, { state: { ...newHoennGame(), map }, playerName: "Brendan", rng: seededRng(seed), localTime: () => ({ days: 1, hours: 10, minutes: 0 }) });
  p.members.push({ id: 7, dex: 263, name: "ZIGGY", level: 20, moves: ["headbutt", "tail-whip", "growl", "tackle"], friendship: 70, ...member });
  p.giveRibbon = async (id, ribbon) => {
    const owned = p.members.find((entry) => entry.id === id)!;
    owned.ribbons = [...(owned.ribbons ?? []), ribbon];
  };
  return p;
}
const paused = (p: Player) => p.state.script?.pause;
const said = (p: Player) => p.state.frames.map((frame) => frame.text).join(" ");
const act = (p: Player, ...args: (string | number)[]) => {
  p.state.frames = [];
  return emeraldAct({ host: p, state: p.state, userId: "u1", container: {} } as unknown as Session, args.map(String), []);
};
async function start(p: Player, label: string): Promise<void> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, label, mapEntry);
}
async function answer(p: Player, value: number): Promise<void> {
  p.state.frames = [];
  await answerScript(p, value, mapEntry);
  await settle(p);
}
/** A escolha na tela da equipe (o "partyok" do play.ts). */
async function pick(p: Player, party: number): Promise<void> {
  p.state.vars.VAR_0x8004 = party;
  p.state.frames = [];
  await resumeScript(p);
}
/** A recepção: entrar, o rank, a categoria e o Pokémon. */
async function enter(p: Player, rank: number, category: number, party = 0): Promise<void> {
  await start(p, "LilycoveCity_ContestLobby_EventScript_ContestReceptionist");
  await answer(p, 0);
  await answer(p, rank);
  await answer(p, category);
  assert.deepEqual(paused(p), { kind: "party", purpose: "contest" });
  await pick(p, party);
}
/** As cinco apresentações, sempre com o golpe da vez, até a tela de resultado. */
async function appeals(p: Player): Promise<void> {
  assert.equal(paused(p)?.kind, "contest", said(p));
  const moves = p.state.contest!.mons[PLAYER]!.moves.length;
  for (let round = 0; round < 5; round++) {
    await act(p, "play", round, round % moves);
    const pause = paused(p);
    assert.ok(pause?.kind === "contest" && pause.played && pause.before?.appeal === round);
    await act(p, "next");
  }
  assert.equal(paused(p)?.kind, "contest-results", said(p));
}

test("Contest: a recepção dá o Pokéblock Case, e recusa quem não venceu o rank anterior ou está desmaiado", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_CONTEST_LOBBY");
  await start(p, "LilycoveCity_ContestLobby_EventScript_ContestReceptionist");
  assert.equal(p.bag.get("ITEM_POKEBLOCK_CASE"), 1);
  await enter(p, 1, 0);
  assert.deepEqual(paused(p), { kind: "party", purpose: "contest" }, "escolhe de novo");
  assert.match(said(p), /Rank/);
  assert.equal(p.state.contest, undefined);
  await pick(p, 0xff);
  assert.equal(p.state.script, undefined, "desistiu");

  p.members[0]!.fainted = true;
  await enter(p, 0, 0);
  assert.deepEqual(paused(p), { kind: "party", purpose: "contest" }, "desmaiado");
});

test("Contest no script do mapa: do balcão ao palco, as cinco apresentações, o resultado e a fita", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_CONTEST_LOBBY", { condition: best });
  const scenes: SceneFrame[] = [];
  await enter(p, 0, 2);
  scenes.push(...p.state.frames);
  assert.equal(p.state.map, "MAP_CONTEST_HALL_CUTE");
  const contest = p.state.contest!;
  assert.equal(contest.mons[PLAYER]!.name, "ZIGGY");
  assert.ok(contest.mons.slice(0, 3).every((mon) => contestData().opponents.some((entry) => entry.name === mon.name && entry.rank === 0 && entry.pools.includes(2))));
  const hall = scenes.filter((frame) => frame.map === "MAP_CONTEST_HALL_CUTE");
  assert.ok(hall.length && hall.every((frame) => frame.playerHidden), "o jogador é o quarto no palco");
  assert.match(hall.map((frame) => frame.text).join(" "), /Normal.*Concurso de Fofura|Concurso de Fofura.*Normal/s);
  assert.equal(hall[0]!.objects.filter((entry) => entry.id.startsWith("audience-")).length, 2);
  assert.equal(hall[0]!.objects.find((entry) => entry.id === "LOCALID_CONTESTANT_1")?.gfx, contest.mons[0]!.gfx);
  const mine = hall.find((frame) => frame.monPic?.species === 263)!;
  assert.match(mine.text, /4/);
  assert.equal(mine.hearts?.length, 8, "255 em tudo encanta a plateia inteira");

  await appeals(p);
  await act(p, "ok");
  scenes.push(...p.state.frames);
  assert.equal(p.state.contest!.standings![PLAYER], 0);
  assert.deepEqual(p.members[0]!.ribbons, ["cute-normal"]);
  assert.ok(p.state.flags.includes("FLAG_SYS_RIBBON_GET"));
  assert.match(said(p), /ZIGGY/);
  assert.equal(p.state.script, undefined);
  assert.equal(p.state.map, "MAP_LILYCOVE_CITY_CONTEST_LOBBY");
  assert.ok(!snapshot(p, "").playerHidden);
  assert.deepEqual([p.state.vars.SLIDEDEX_STAT_ENTERED_CONTEST, p.state.vars.SLIDEDEX_STAT_WON_CONTEST], [1, 1]);

  // o quadro do vencedor no salão, na frente dos que já estavam lá
  await start(p, "LilycoveCity_ContestLobby_EventScript_ContestWinner1");
  const pause = paused(p);
  assert.ok(pause?.kind === "painting" && pause.place === "hall" && pause.winner.name === "ZIGGY" && pause.winner.rank === 0);
  await act(p, "ok");
  assert.equal(p.state.script, undefined);
  await start(p, "LilycoveCity_ContestLobby_EventScript_ContestWinner2");
  const second = paused(p);
  assert.ok(second?.kind === "painting" && second.winner.name === contestData().winners[0]!.name);
});

test("Contest: quem já venceu o rank só ouve os parabéns, e perder não dá fita", async () => {
  const again = trainer("MAP_LILYCOVE_CITY_CONTEST_LOBBY", { condition: best, ribbons: ["cool-normal"] });
  await enter(again, 0, 0);
  assert.equal(paused(again)?.kind, "yesno", "quer entrar mesmo assim?");
  await answer(again, 1);
  await appeals(again);
  await act(again, "ok");
  assert.deepEqual(again.members[0]!.ribbons, ["cool-normal"]);

  const ribbons = ["tough-normal", "tough-super", "tough-hyper"];
  const weak = trainer("MAP_LILYCOVE_CITY_CONTEST_LOBBY", { moves: ["splash"], ribbons });
  await enter(weak, 3, 4);
  await appeals(weak);
  await act(weak, "ok");
  assert.notEqual(weak.state.contest!.standings![PLAYER], 0);
  assert.deepEqual(weak.members[0]!.ribbons, ribbons);
  assert.equal(weak.state.map, "MAP_LILYCOVE_CITY_CONTEST_LOBBY");
});

test("Master Rank com 800 pontos: o prêmio, o artista, a fita dele e o quadro no museu", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_CONTEST_LOBBY", { condition: best, ribbons: ["cool-normal", "cool-super", "cool-hyper", "cool-master"] }, 5);
  p.state.flags.push("FLAG_HIDE_LILYCOVE_MUSEUM_CURATOR");
  await enter(p, 3, 0);
  await answer(p, 1);
  await appeals(p);
  // o teste é do caminho do prêmio: a vitória e os 800 pontos vão garantidos
  p.state.contest!.status[PLAYER]!.total = 400;
  p.state.contest!.standings = [1, 2, 3, 0];
  assert.ok(totalPoints(p.state.contest!)[PLAYER]! >= 800);
  await act(p, "ok");
  assert.equal(p.bag.get("ITEM_LUXURY_BALL"), 1);
  assert.equal(p.state.map, "MAP_LILYCOVE_CITY_CONTEST_LOBBY");
  await settle(p);
  const pause = paused(p);
  assert.ok(pause?.kind === "painting" && pause.place === "artist", JSON.stringify(pause) + said(p));
  await act(p, "ok");
  assert.equal(paused(p)?.kind, "yesno");
  await answer(p, 1);
  assert.ok(p.members[0]!.ribbons!.includes("artist"));
  assert.equal(p.state.contestWinners?.museum?.[0]?.name, "ZIGGY");
  assert.ok(p.state.flags.includes("FLAG_COOL_PAINTING_MADE"));

  p.state.map = "MAP_LILYCOVE_CITY_LILYCOVE_MUSEUM_2F";
  await runSilently(p, "LilycoveCity_LilycoveMuseum_2F_OnLoad", mapEntry);
  await start(p, "LilycoveCity_LilycoveMuseum_2F_EventScript_CoolPainting");
  const shown = paused(p);
  assert.ok(shown?.kind === "painting" && shown.place === "museum" && shown.winner.name === "ZIGGY");
});
