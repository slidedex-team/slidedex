import assert from "node:assert/strict";
import { test } from "node:test";
import { seededRng } from "../../../domain/pokemon/rng.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { player, type Player } from "../playthroughKit.js";
import { answerScript, runSilently, startScript, type PartyMember } from "../script.js";
import type { Session } from "../service.js";
import { newHoennGame, type CampaignState } from "../state.js";
import { loadWorld } from "../world.js";
import { championRibbons } from "./champion.js";
import { resetContestLady } from "./contestLady.js";
import { playRound, startContest, type Contest, type ContestMon } from "./contestRules.js";
import { televiseContest } from "./contestTv.js";
import { finishWords, type WordsPause } from "./easyChat.js";
import { frontierState } from "./frontier.js";
import { host as challenger, startChallenge } from "./frontierKit.js";
import { emeraldParts } from "./parts.js";
import { emeraldAct } from "./screens.js";
import { putShow, tvOf } from "./tv.js";
import { showStep, type ShowKind } from "./tvShows.js";

const LOBBY = "MAP_LILYCOVE_CITY_CONTEST_LOBBY";
const best = { cool: 255, beauty: 255, cute: 255, smart: 255, tough: 255, sheen: 255 };
const MOVES = ["headbutt", "tail-whip", "growl", "tackle"];

function trainer(map: string, member: Partial<PartyMember> = {}): Player {
  const p = player(loadWorld("hoenn"));
  Object.assign(p, { state: { ...newHoennGame(), map }, playerName: "Brendan", trainerId: 4, rng: seededRng(1), localTime: () => ({ days: 1, hours: 10, minutes: 0 }), seenSpecies: async () => new Set([263]) });
  p.members.push({ id: 7, dex: 263, name: "ZIGGY", level: 20, moves: MOVES, friendship: 70, condition: best, ...member });
  p.giveRibbon = async (id, ribbon) => {
    const owned = p.members.find((entry) => entry.id === id)!;
    owned.ribbons = [...(owned.ribbons ?? []), ribbon];
  };
  return p;
}
const showOf = (state: CampaignState, kind: ShowKind) => tvOf(state).shows.find((show) => show?.kind === kind);
const paused = (p: Player) => p.state.script?.pause;
const act = (p: Player, ...args: (string | number)[]) => {
  p.state.frames = [];
  return emeraldAct({ host: p, state: p.state, userId: "u1", container: {} } as unknown as Session, args.map(String), []);
};
async function answer(p: Player, value: number): Promise<void> {
  p.state.frames = [];
  await answerScript(p, value, mapEntry);
  await settle(p);
}
/** Fala com alguém até o fim: um número responde Sim/Não, uma palavra preenche a janela. */
async function talk(p: Player, label: string, ...answers: (number | string)[]): Promise<string> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, label, mapEntry);
  await settle(p);
  while (p.state.script) {
    const pause = paused(p);
    if (pause?.kind === "words") {
      assert.equal(finishWords(p, pause as WordsPause, [String(answers.shift())]), undefined);
      await resumeScript(p);
      await settle(p);
    } else if (pause?.kind === "yesno") await answer(p, answers.shift() as number);
    else assert.fail("parou em " + JSON.stringify(pause));
  }
  return p.state.frames.map((frame) => frame.text).join(" ");
}
/** Do balcão ao fim de um Contest de Normal Rank. */
async function contest(p: Player, category: number): Promise<void> {
  p.state.script = undefined;
  await startScript(p, "LilycoveCity_ContestLobby_EventScript_ContestReceptionist", mapEntry);
  await settle(p);
  for (const value of [0, 0, category]) await answer(p, value);
  p.state.vars.VAR_0x8004 = 0;
  await resumeScript(p);
  await settle(p);
  for (let round = 0; round < 5; round++) {
    await act(p, "play", round, round % 4);
    await act(p, "next");
  }
  assert.equal(paused(p)?.kind, "contest-results");
  await act(p, "ok");
  await settle(p);
  assert.equal(p.state.script, undefined);
}

test("Contest na TV: o repórter aparece no saguão, faz as duas perguntas e o Bravo Trainer vai ao ar", async () => {
  const p = trainer(LOBBY);
  p.state.flags.push("FLAG_HIDE_LILYCOVE_CONTEST_HALL_REPORTER");
  await runSilently(p, "LilycoveCity_ContestLobby_OnTransition", mapEntry);
  assert.ok(p.state.flags.includes("FLAG_HIDE_LILYCOVE_CONTEST_HALL_REPORTER"), "sem Contest não há repórter");
  await contest(p, 2);
  assert.ok(!p.state.flags.includes("FLAG_HIDE_LILYCOVE_CONTEST_HALL_REPORTER"), "o repórter espera o jogador voltar");
  const said = await talk(p, "LilycoveCity_ContestLobby_EventScript_Reporter", 1, "FELIZ", "FOFO");
  assert.match(said, /Concurso de Fofura/);
  const show = showOf(p.state, "BRAVO_TRAINER_POKEMON_PROFILE");
  assert.ok(show?.kind === "BRAVO_TRAINER_POKEMON_PROFILE" && show.active);
  assert.deepEqual([show.species, show.nickname, show.category, show.rank, show.result, show.move, show.words], [263, "ZIGGY", 2, 0, 0, "headbutt", ["FELIZ", "FOFO"]]);
  await talk(p, "LilycoveCity_ContestLobby_EventScript_Reporter");
  assert.equal(p.state.vars.SLIDEDEX_STAT_GOT_INTERVIEWED, 1, "enquanto o programa não passa, ele não pergunta de novo");
});

test("Contest: cada um disputado soma 2 pontos no fã-clube, só depois de conhecer os primeiros fãs", async () => {
  const p = trainer(LOBBY);
  await contest(p, 2);
  assert.equal(Number(p.state.vars.VAR_FANCLUB_FAN_COUNTER ?? 0) & 0x7f, 0);
  p.state.vars.VAR_LILYCOVE_FAN_CLUB_STATE = 2;
  await contest(p, 0);
  await contest(p, 1);
  assert.equal(Number(p.state.vars.VAR_FANCLUB_FAN_COUNTER) & 0x7f, 4);
});

test("Spot the Cuties: só quem passa de 4 fitas, com a última que ganhou", async () => {
  const few = trainer(LOBBY, { ribbons: ["smart-normal", "smart-super", "smart-hyper"] });
  await contest(few, 2);
  assert.equal(few.members[0]!.ribbons!.length, 4);
  assert.equal(showOf(few.state, "CUTIES"), undefined);

  const p = trainer(LOBBY, { ribbons: ["smart-normal", "smart-super", "smart-hyper", "smart-master"] });
  await contest(p, 2);
  const show = showOf(p.state, "CUTIES");
  assert.ok(show?.kind === "CUTIES" && !show.active, "só passa na TV de outro treinador");
  assert.deepEqual([show.nickname, show.ribbons, show.ribbon], ["ZIGGY", 5, "CUTE"]);
});

test("Spot the Cuties da Liga: entre os que ganharam a fita agora, o que tem mais fitas", async () => {
  const p = trainer(LOBBY, { ribbons: ["a", "b", "c", "d", "e", "f", "champion"] });
  const five = ["cool-normal", "cool-super", "cool-hyper", "cool-master", "artist"];
  p.members.push({ id: 8, dex: 1, name: "BULBA", level: 50, ribbons: five.slice(1) }, { id: 9, dex: 4, name: "CHARMA", level: 50, ribbons: five }, { id: 10, dex: 7, name: "SQUIRT", level: 50, ribbons: five });
  await championRibbons(p);
  const show = showOf(p.state, "CUTIES");
  assert.ok(show?.kind === "CUTIES");
  assert.deepEqual([show.nickname, show.ribbons, show.ribbon], ["CHARMA", 6, "CHAMPION"]);
  assert.equal(p.state.vars.SLIDEDEX_STAT_RECEIVED_RIBBONS, 1);
  assert.ok(p.members.every((member) => member.ribbons!.includes("champion")));
});

test("Effort Ribbon: a mulher de Slateport só a dá a quem tem os 510 EVs, e uma vez", async () => {
  const p = trainer("MAP_SLATEPORT_CITY", { evTotal: 509 });
  await talk(p, "SlateportCity_EventScript_EffortRibbonWoman");
  assert.equal(p.members[0]!.ribbons, undefined);
  p.members[0]!.evTotal = 510;
  await talk(p, "SlateportCity_EventScript_EffortRibbonWoman");
  await talk(p, "SlateportCity_EventScript_EffortRibbonWoman");
  assert.deepEqual(p.members[0]!.ribbons, ["effort"]);
  assert.equal(p.state.vars.SLIDEDEX_STAT_RECEIVED_RIBBONS, 1);
  assert.ok(p.state.flags.includes("FLAG_SYS_RIBBON_GET"));
});

test("Battle Tower: a fita das 56 vitórias fica no Pokémon", async () => {
  const p = challenger();
  await startChallenge(p);
  const frontier = frontierState(p.state);
  const given: [number, string][] = [];
  p.giveRibbon = async (id, ribbon) => void given.push([id, ribbon]);
  const giveRibbons = async (streak: number) => {
    frontier.streaks["tower-0-0"] = streak;
    frontier.active = ["tower-0-0"];
    for (const part of emeraldParts()) if (await part.command?.({ host: p, state: p.state, run: p.state.script!, collectText: false, entry: mapEntry }, "tower_giveribbons", [])) return p.state.vars.VAR_RESULT;
  };
  assert.equal(await giveRibbons(55), 0);
  assert.equal(await giveRibbons(56), 1);
  assert.deepEqual(given, frontier.selected.slice(0, 3).map((id) => [id, "winning"]));
});

test("Contest Lady: com cinco Pokéblocks ela vai ao ar, e a mistura de registros traz outro Pokémon", async () => {
  const p = trainer("MAP_LILYCOVE_CITY_POKEMON_CENTER_1F");
  p.bag.set("ITEM_POKEBLOCK_CASE", 1);
  p.state.contestLady = { category: 1, good: 0, other: 0 };
  for (let day = 0; day < 5; day++) {
    p.state.pokeblocks = [{ color: "blue", spicy: 0, dry: 12, sweet: 0, bitter: 0, sour: 0, feel: 20 }];
    p.state.script = undefined;
    await startScript(p, "LilycoveCity_PokemonCenter_1F_EventScript_LilycoveLady", mapEntry);
    await settle(p);
    await answer(p, 1);
    await act(p, "ok", "0");
    await settle(p);
    assert.equal(p.state.script, undefined);
    assert.equal(showOf(p.state, "LILYCOVE_CONTEST_LADY") !== undefined, day === 4);
    if (day < 4) resetContestLady(p);
  }
  const show = showOf(p.state, "LILYCOVE_CONTEST_LADY");
  assert.ok(show?.kind === "LILYCOVE_CONTEST_LADY" && show.active);
  assert.deepEqual([show.nickname, show.category, show.state], ["VINNY", 1, 1]);
  resetContestLady(p);
  assert.deepEqual([p.state.contestLady!.good, p.state.contestLady!.given], [0, undefined]);
});

const mon = (name: string, trainerName: string, species: number, condition = 255): ContestMon => ({ species, name, trainer: trainerName, gfx: "", moves: MOVES, condition: Array(5).fill(condition), sheen: condition });
function linkContest(seed: number): Contest {
  const rng = seededRng(seed);
  const game: Contest = { ...startContest(2, 3, [mon("ZIGGY", "Ana", 263), mon("MINA", "Beto", 300, 100), mon("A", "Caio", 25, 0), mon("B", "Duda", 1, 0)], rng), players: 2 };
  for (let round = 0; round < 5; round++) playRound(game, [round % 4, 0], rng);
  return game;
}

test("Contest Live Updates: o programa do Concurso em grupo é só de quem venceu e fala do que aconteceu", () => {
  const game = linkContest(3);
  assert.equal(game.standings![0], 0);
  assert.ok(game.live!.mons[1]!.loser & 2, "repetiu o golpe");
  assert.equal(game.live!.mons[0]!.moves[0], "headbutt");
  const [ana, beto] = [trainer(LOBBY), trainer(LOBBY)];
  televiseContest(ana, { ...game, me: 0 }, seededRng(1));
  televiseContest(beto, { ...game, me: 1 }, seededRng(1));
  assert.equal(showOf(beto.state, "CONTEST_LIVE_UPDATES"), undefined);
  const show = showOf(ana.state, "CONTEST_LIVE_UPDATES");
  assert.ok(show?.kind === "CONTEST_LIVE_UPDATES" && show.active);
  assert.deepEqual([show.category, show.winningSpecies, show.round1, show.move], [2, 263, 0, "headbutt"]);
  assert.ok(["Beto", "Caio", "Duda"].includes(show.loser));
  televiseContest(ana, { ...game, me: 0 }, seededRng(2));
  assert.equal(tvOf(ana.state).shows.filter(Boolean).length, 1, "o de antes ainda não passou");
});

test("Contest Live Updates: as marcas de quem se apresenta e de quem fica de fora", () => {
  const rng = seededRng(5);
  const game = startContest(2, 3, [mon("A", "a", 1), mon("B", "b", 2, 200), mon("C", "c", 3, 100), mon("D", "d", 4, 0)], rng);
  game.status[3]!.noMoreTurns = true;
  playRound(game, 1, rng);
  const live = game.live!.mons;
  assert.equal(live[3]!.winner & (1 << 5), 1 << 5);
  assert.equal(live[3]!.moves.length, 0);
  assert.ok(live.slice(0, 3).every((entry) => entry.winner & (1 << 7) && entry.moves.length === 1));
});

test("Contest Live Updates: cada marca do vencedor e do perdedor tem a fala dela até o fim", () => {
  const p = trainer(LOBBY);
  const tools = { host: p, species: (dex: number) => "#" + dex, move: (id: string) => id, item: (id: string) => id, random: () => 0, otherSeen: (dex: number) => dex };
  for (let bit = 0; bit < 8; bit++) {
    putShow(p, 0, "CONTEST_LIVE_UPDATES", { category: 2, winningSpecies: 263, losingSpecies: 300, loser: "Beto", round1: bit % 3, round2: 1, winnerFlag: 1 << bit, loserFlag: 1 << bit, move: "growl" }, true);
    const show = tvOf(p.state).shows[0]!;
    let state = 0;
    for (let guard = 0; guard < 12; guard++) {
      const { text, next } = showStep(show, state, tools);
      assert.ok(text, "marca " + bit + ", fala " + state);
      if (next === "done") break;
      state = next;
    }
    assert.equal(state, 32);
  }
});
