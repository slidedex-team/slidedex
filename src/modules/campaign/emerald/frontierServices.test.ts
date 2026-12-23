import assert from "node:assert/strict";
import { test } from "node:test";
import { seededRng } from "../../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, startScript, type PartyMember } from "../script.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";
import { frontierState } from "./frontier.js";
import type { TrainerRecords } from "./tvMix.js";

function trainer(map: string, ...members: Partial<PartyMember>[]): Player {
  const p = player(loadWorld("hoenn"));
  Object.assign(p, { state: { ...newHoennGame(), map }, playerName: "Brendan", trainerId: 4, rng: seededRng(1), localTime: () => ({ days: 1, hours: 10, minutes: 0 }), speciesHeight: () => 5 });
  members.forEach((member, index) => p.members.push({ id: index + 1, dex: 263, level: 20, moves: ["tackle"], friendship: 70, ...member }));
  return p;
}
const paused = (p: Player) => p.state.script?.pause;
/** Fala com alguém: cada resposta é o número escolhido; numa escolha de Pokémon ou de golpe, a posição. */
async function talk(p: Player, label: string, ...answers: number[]): Promise<string> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, label, mapEntry);
  await settle(p);
  while (p.state.script && answers.length) {
    const kind = paused(p)!.kind;
    const value = answers.shift()!;
    if (kind === "party" || kind === "forget-move") {
      p.state.vars[kind === "party" ? "VAR_0x8004" : "VAR_0x8005"] = value;
      await resumeScript(p);
    } else await answerScript(p, value, mapEntry);
    await settle(p);
  }
  return p.state.frames.map((frame) => frame.text).join(" ");
}

test("Battle Frontier: os Battle Points viram prêmio, com a janela dos pontos e a descrição de cada um", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_EXCHANGE_SERVICE_CORNER");
  frontierState(p.state).points = 70;
  await talk(p, "BattleFrontier_ExchangeServiceCorner_EventScript_HoldItemClerk");
  const pause = paused(p);
  assert.ok(pause?.kind === "choice" && pause.about?.length === 9 && pause.about.every(Boolean));
  assert.equal(p.state.session.boxes?.battlePoints, 70);
  await answerScript(p, 4, mapEntry);
  await settle(p);
  await answerScript(p, 1, mapEntry);
  await settle(p);
  assert.equal(p.bag.get("ITEM_BRIGHT_POWDER"), 1);
  assert.equal(frontierState(p.state).points, 6);
});

test("Battle Frontier: o tutor cobra só quando o Pokémon aprende", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_LOUNGE7", {});
  frontierState(p.state).points = 30;
  const learn = async (result: number) => {
    await talk(p, "BattleFrontier_Lounge7_EventScript_ChooseLeftTutorMove", 1, 1);
    assert.deepEqual(paused(p), { kind: "tutor", move: "seismic-toss" });
    p.state.vars.VAR_RESULT = result;
    await resumeScript(p);
    await settle(p);
  };
  await learn(0);
  assert.equal(frontierState(p.state).points, 30);
  await learn(1);
  assert.equal(frontierState(p.state).points, 6);
});

test("Battle Frontier: o apostador fica com os pontos e paga o dobro a quem venceu", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_LOUNGE3");
  const frontier = frontierState(p.state);
  frontier.points = 20;
  p.state.vars.VAR_FRONTIER_GAMBLER_CHALLENGE = 9;
  assert.match(await talk(p, "BattleFrontier_Lounge3_EventScript_AskToEnterChallenge", 1, 1, 1), /Battle\s+Arena/);
  assert.equal(frontier.points, 10);
  assert.equal(Number(p.state.vars.VAR_FRONTIER_GAMBLER_STATE), 1);
  assert.equal(p.state.vars.VAR_FRONTIER_GAMBLER_SET_CHALLENGE, 9);
  await talk(p, "BattleFrontier_Lounge3_EventScript_WonChallenge");
  assert.equal(frontier.points, 30);
});

test("Battle Frontier: o fanático dá outro conselho conforme a sequência do jogador", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_LOUNGE2");
  const { streaks } = frontierState(p.state);
  p.state.vars.VAR_FRONTIER_MANIAC_FACILITY = 4;
  const heard = new Set<string>();
  for (const streak of [2, 3, 5]) {
    streaks["dome-0-1"] = streak;
    heard.add(await talk(p, "BattleFrontier_Lounge2_EventScript_GiveAdvice"));
  }
  assert.equal(heard.size, 3);
});

test("Battle Frontier: a moça das naturezas e a avaliadora leem o Pokémon escolhido", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_LOUNGE5", {});
  p.partyPokemon = async () => [{ id: 1, data: { nature: "quiet", ivs: { hp: 31, attack: 10, defense: 10, speed: 30, spAttack: 5, spDefense: 5 } } as unknown as PokemonInstance }];
  assert.match(await talk(p, "BattleFrontier_Lounge5_EventScript_NatureGirl", 1, 0), /cheio de\s+dodói/);
  await talk(p, "BattleFrontier_Lounge1_EventScript_ChooseMonToShowBreeder", 0);
  assert.deepEqual([p.state.vars.VAR_0x8005, p.state.vars.VAR_0x8006, p.state.vars.VAR_0x8007], [91, 0, 31]);
});

test("Ranking Hall: os três maiores do servidor em cada nível, e o jogador na frente no empate", async () => {
  const p = trainer("MAP_BATTLE_FRONTIER_RANKING_HALL");
  frontierState(p.state).records["tower-0-0"] = 21;
  p.serverRecords = async (): Promise<TrainerRecords[]> => [
    { userId: "u2", name: "Ana", shows: [], news: [], trends: [], frontier: { "tower-0-0": 35, "tower-0-1": 7 } },
    { userId: "u3", name: "Beto", shows: [], news: [], trends: [], frontier: { "tower-0-0": 21 } },
  ];
  const hall = await talk(p, "BattleFrontier_RankingHall_EventScript_TowerSinglesRecords");
  assert.match(hall, /1\. Ana: 35 vitórias seguidas\s+2\. Brendan: 21 vitórias seguidas\s+3\. Beto: 21/);
  assert.match(hall, /Nível Livre\)\s+1\. Ana: 7 vitórias seguidas\s+2\. ---/);
});
