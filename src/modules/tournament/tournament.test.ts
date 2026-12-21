import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { ClockLease } from "../../core/clockLease.js";
import { openDatabase } from "../../db/client.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { flatLevel, linkBattleHooks, lobbyCard, setLobbyLevel, setPicks, startTeamBattle, teamAction } from "../multibattle/MultiBattleService.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { closeRound, pairRound, pendingMatch, recordWin, roundName, ROUND_MS, startTournament, type Tournament } from "./rules.js";
import { joinTournament, leaveTournament, openTournament, playMatch, resetTournaments, startNow, TournamentHerald, tournamentBattleEnded, tournamentCard, tournamentIn } from "./service.js";

const data = await GameData.load();
const NOW = Date.UTC(2026, 11, 20, 18);
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

function base(players: string[]): Tournament {
  return { id: "t1", guildId: "g", channelId: "c", openedBy: "adm", status: "inscricoes", createdAt: NOW, closesAt: NOW, players, rounds: [] };
}

/** Um sorteio que não embaralha (a ordem fica a das inscrições). */
const keep = () => 0.999;

test("torneio: a chave em pares, com o ímpar passando direto, e o nome de cada rodada", () => {
  const round = pairRound(["a", "b", "c"], keep);
  assert.deepEqual(round.map((match) => [match.a, match.b, match.winner]), [["a", "b", undefined], ["c", null, "c"]]);
  assert.equal(new Set(pairRound(["a", "b", "c", "d"]).flatMap((match) => [match.a, match.b])).size, 4);
  assert.deepEqual([roundName(1, 2), roundName(2, 1), roundName(4, 0), roundName(8, 0)], ["Final", "Semifinal", "Quartas de final", "1ª rodada"]);
});

test("torneio: com menos de 2 inscritos é cancelado; com mais, vai até o campeão e o vice", () => {
  assert.equal(startTournament(base(["a"]), NOW).cancelled, true);
  let t = startTournament(base(["a", "b", "c", "d"]), NOW, keep);
  assert.equal(t.status, "andamento");
  assert.equal(t.deadline, NOW + ROUND_MS);
  assert.equal(recordWin(t, "a", "c", NOW), undefined, "só contra o adversário da rodada");
  t = recordWin(t, "a", "b", NOW)!;
  assert.equal(t.rounds.length, 1, "a rodada só fecha com todas as partidas");
  t = recordWin(t, "d", "c", NOW + 1000)!;
  assert.equal(t.rounds.length, 2);
  assert.deepEqual([t.rounds[1]![0]!.a, t.rounds[1]![0]!.b], ["a", "d"], "a final é entre os vencedores, na ordem da chave");
  assert.equal(t.deadline, NOW + 1000 + ROUND_MS, "rodada nova, prazo novo");
  t = recordWin(t, "d", "a", NOW + 2000)!;
  assert.deepEqual([t.status, t.champion, t.runnerUp], ["fim", "d", "a"]);
});

test("torneio: no fim do prazo, quem chamou passa por W.O.; ninguém chamou, os dois saem", () => {
  let t = startTournament(base(["a", "b", "c", "d", "e"]), NOW, keep);
  assert.deepEqual(t.rounds[0]!.map((match) => [match.a, match.b]), [["a", "b"], ["c", "d"], ["e", null]]);
  t = { ...t, rounds: [t.rounds[0]!.map((match) => (match.a === "a" ? { ...match, ready: ["b"] } : match))] };
  assert.equal(closeRound(t, NOW + ROUND_MS - 1), t, "antes do prazo nada muda");
  const closed = closeRound(t, NOW + ROUND_MS);
  assert.deepEqual(closed.rounds[0]!.map((match) => [match.winner, match.how]), [["b", "wo"], [null, "ninguem"], ["e", "bye"]]);
  assert.deepEqual([closed.rounds[1]![0]!.a, closed.rounds[1]![0]!.b], ["b", "e"]);
  const both = { ...t, rounds: [t.rounds[0]!.map((match) => ({ ...match, ready: [match.a, ...(match.b ? [match.b] : [])] }))] };
  assert.ok(["a", "b"].includes(closeRound(both, NOW + ROUND_MS, () => 0.1).rounds[0]![0]!.winner!), "os dois chamaram: sorteio");
  const nobody = closeRound(startTournament(base(["a", "b"]), NOW, keep), NOW + ROUND_MS);
  assert.deepEqual([nobody.status, nobody.champion], ["fim", undefined]);
});

test("torneio: inscrições, a sala no nível 50 sem escolha e o fim da batalha que leva ao campeão", async () => {
  resetTournaments();
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, battles: new BattleRepository(db), teamBattles: new TeamBattleRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  for (const [index, userId] of ["u1", "u2", "u3"].entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    if (userId !== "u3") await game.addPokemon(userId, createPokemon(data, { species: 25, level: 10 + index, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false }, seededRng(index + 1)), null);
  }
  const opened = await openTournament(container, "g", "c", "adm", 0, NOW);
  assert.ok("tournament" in opened);
  assert.equal(opened.tournament.closesAt, NOW + 2 * 3_600_000, "2 horas se não disser");
  assert.ok("error" in (await openTournament(container, "g", "c", "adm", 1, NOW)), "um por vez");
  assert.match(await joinTournament(container, "g", "u1"), /Inscrito! Você é o 1º/);
  assert.match(await joinTournament(container, "g", "u1"), /já está inscrito/);
  assert.match(await joinTournament(container, "g", "u3"), /pelo menos 1 Pokémon/);
  assert.ok("error" in (await startNow(container, "g", NOW)), "precisa de 2");
  assert.match(await joinTournament(container, "g", "u2"), /2º/);
  assert.match(await leaveTournament(container, "g", "u2"), /saiu/);
  await joinTournament(container, "g", "u2");
  assert.match(textOf({ components: [tournamentCard(container, tournamentIn("g"), "u1", true)] }), /inscrições abertas.*Inscritos \(2\)/);
  assert.ok("tournament" in (await startNow(container, "g", NOW)));
  assert.match(textOf({ components: [tournamentCard(container, tournamentIn("g"), "u2", false)] }), /Final.*A sua partida é contra <@u1>/);
  const played = await playMatch(container, "g", "c", "u1", async (userId) => "T" + userId);
  assert.ok("row" in played);
  assert.equal(played.opponent, "u2");
  assert.ok(flatLevel(played.row), "nível 50");
  assert.match(textOf(lobbyCard(container, played.row)), /Partida do torneio/);
  assert.doesNotMatch(textOf(lobbyCard(container, played.row)), /Nível dos Pokémon/);
  assert.doesNotMatch(textOf(lobbyCard(container, played.row)), /escolhe o formato/);
  assert.ok("error" in (await setLobbyLevel(container, played.row, "u1", false)), "não dá para tirar o nível 50");
  assert.deepEqual(pendingMatch(tournamentIn("g")!, "u1")!.ready, ["u1"]);
  linkBattleHooks.tournament = (c, battle, result) => tournamentBattleEnded(c, battle, result, NOW);
  let row = played.row;
  for (const userId of ["u1", "u2"]) {
    const picked = await setPicks(container, row, userId, []);
    assert.ok("row" in picked);
    row = picked.row;
  }
  const started = await startTeamBattle(container, row);
  assert.ok("row" in started);
  const before = (await trainers.find("u1"))!.money;
  const result = await teamAction(container, started.row, "u2", { kind: "forfeit" });
  assert.ok(result.finished);
  const done = tournamentIn("g")!;
  assert.deepEqual([done.status, done.champion, done.runnerUp], ["fim", "u1", "u2"]);
  assert.equal((await trainers.find("u1"))!.money - before, 20_000);
  linkBattleHooks.tournament = undefined;
  resetTournaments();
});
test("torneio: o site recebe a chave e o aviso quando abre, começa uma rodada e acaba", async () => {
  resetTournaments();
  const events: { estado: string; rodada?: string; userId?: string }[] = [];
  const lists: unknown[][] = [];
  const client = { guilds: { cache: new Map() }, users: { cache: new Map() } } as never;
  const herald = new TournamentHerald(client, {} as Container, { event: (event) => void events.push(event as never), tournaments: (list) => void lists.push(list) });
  const open = base(["a", "b"]);
  herald.changed(undefined, open, NOW);
  const started = startTournament(open, NOW, keep);
  herald.changed(open, started, NOW);
  const done = recordWin(started, "a", "b", NOW)!;
  herald.changed(started, done, NOW);
  herald.changed(done, done, NOW);
  assert.deepEqual(events.map((event) => [event.estado, event.rodada, event.userId]), [["inscricoes", undefined, undefined], ["rodada", "Final", undefined], ["fim", undefined, "a"]]);
  await herald.pushSite(NOW);
  const last = lists.at(-1) as { guildId: string; servidor: string; nomes: Record<string, string> }[];
  assert.equal(last.length, 0, "só os que estão no mapa do bot (este teste não salvou nenhum)");
  linkBattleHooks.tournament = undefined;
  resetTournaments();
});

test("torneio: duas inscrições ao mesmo tempo entram as duas, e quem entra enquanto o admin começa não reabre as inscrições", async () => {
  resetTournaments();
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, trainers, pokemon, bag, game, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  for (const [index, userId] of ["u1", "u2", "u3"].entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: "male", clockOffset: 0 });
    await game.addPokemon(userId, createPokemon(data, { species: 25, level: 10 + index, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false }, seededRng(index + 1)), null);
  }
  await openTournament(container, "g", "c", "adm", 1, NOW);
  await Promise.all([joinTournament(container, "g", "u1"), joinTournament(container, "g", "u2")]);
  assert.deepEqual([...tournamentIn("g")!.players].sort(), ["u1", "u2"], "as duas inscrições ficam");
  const [late] = await Promise.all([joinTournament(container, "g", "u3"), startNow(container, "g", NOW)]);
  assert.equal(tournamentIn("g")!.status, "andamento", "o torneio que começou continua em andamento");
  assert.deepEqual([...tournamentIn("g")!.players].sort(), ["u1", "u2"]);
  assert.match(late, /Não tem torneio com inscrições abertas/);
  resetTournaments();
});

test("torneio: a final decidida enquanto o relógio fecha outro servidor não é desfeita pelo prazo nem paga duas vezes", async () => {
  resetTournaments();
  const earned: string[] = [];
  const container = {
    trainers: { find: async () => ({}), earn: async (userId: string) => void earned.push(userId) },
    game: { party: async () => [{ data: { isEgg: false } }] },
    config: { discord: { prefix: "." } },
  } as unknown as Container;
  const herald = new TournamentHerald({ channels: { fetch: async () => null } } as never, container);
  let armed = false;
  let finished = false;
  (herald as unknown as { announce: (tournament: Tournament) => Promise<void> }).announce = async (tournament) => {
    if (!armed || finished || tournament.guildId !== "A") return;
    finished = true;
    const b = tournamentIn("B")!;
    await tournamentBattleEnded(container, { guildId: "B", players: [{ torneio: b.id }] } as never, { winners: ["b1"], losers: ["b2"], draw: false } as never, NOW + ROUND_MS);
  };
  for (const [guildId, players] of [["A", ["a1", "a2"]], ["B", ["b1", "b2"]]] as const) {
    await openTournament(container, guildId, "c" + guildId, "adm", 1, NOW);
    for (const userId of players) await joinTournament(container, guildId, userId);
    assert.ok("tournament" in (await startNow(container, guildId, NOW)));
  }
  armed = true;
  await herald.tick(NOW + ROUND_MS);
  assert.ok(finished);
  assert.deepEqual([tournamentIn("B")!.champion, tournamentIn("B")!.runnerUp], ["b1", "b2"], "o resultado da batalha fica");
  assert.deepEqual(earned.filter((id) => id.startsWith("b")).sort(), ["b1", "b2"], "cada finalista recebe uma vez");
  herald.stop();
  linkBattleHooks.tournament = undefined;
  resetTournaments();
});

test("torneio no deploy: a instância que pega o relógio relê o banco e não fecha de novo a rodada que a outra já resolveu", async () => {
  resetTournaments();
  const base0 = {
    trainers: { find: async () => ({}), earn: async () => undefined },
    game: { party: async () => [{ data: { isEgg: false } }] },
    config: { discord: { prefix: "." } },
  };
  await openTournament(base0 as unknown as Container, "g", "c", "adm", 1, NOW);
  for (const userId of ["a", "b"]) await joinTournament(base0 as unknown as Container, "g", userId);
  assert.ok("tournament" in (await startNow(base0 as unknown as Container, "g", NOW)));
  const stale = tournamentIn("g")!;
  const finished = recordWin(stale, "a", "b", NOW + 1000)!;
  const rooms = new RoomRepository(await openDatabase("memory:"));
  await rooms.save("tournament", "g", finished, NOW + 40 * 86_400_000);
  const container = { ...base0, rooms, clock: new ClockLease(rooms) } as unknown as Container;
  const herald = new TournamentHerald({ channels: { fetch: async () => null }, guilds: { cache: new Map() }, users: { cache: new Map() } } as never, container);
  const announced: string[] = [];
  (herald as unknown as { announce: (tournament: Tournament) => Promise<void> }).announce = async (tournament) => void announced.push(tournament.status);
  await herald.tick(NOW + ROUND_MS);
  assert.deepEqual([tournamentIn("g")!.status, tournamentIn("g")!.champion], ["fim", "a"], "vale o que a outra instância gravou");
  assert.deepEqual(announced, [], "sem aviso repetido");
  assert.equal((await rooms.get<Tournament>("tournament", "g", NOW))!.champion, "a", "e o banco não é sobrescrito");
  herald.stop();
  linkBattleHooks.tournament = undefined;
  resetTournaments();
});
