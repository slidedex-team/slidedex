import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { applyResults, choose, createRoom, forgetRoom, joinMenu, joinOptions, leave, moveMenu, restoreRooms, roomMessage, roomShown, startIfReady, tickContest, tickRoom, useMove, type MinigameRoom } from "./MinigameService.js";
import { choosing, CHOICE_MS, contestOf, newLinkContest, type LinkContestPlayer } from "./linkContest.js";
import { mapEntry, resumeScript, settle } from "../campaign/engine.js";
import { answerScript, startScript, type PartyMember } from "../campaign/script.js";
import { player, type Player } from "../campaign/playthroughKit.js";
import { newHoennGame, type CampaignState } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { contestData, playRound, startContest, totalPoints, type ContestMon } from "../campaign/emerald/contestRules.js";
import { contestMon } from "../campaign/emerald/contest.js";
import { emeraldAct } from "../campaign/emerald/screens.js";
import type { Session } from "../campaign/service.js";
import { DEFAULT_RED_LOOK, lookSuffix, withRedPiece } from "../look/catalog.js";

const LOBBY = "MAP_LILYCOVE_CITY_CONTEST_LOBBY";
const best = { cool: 255, beauty: 255, cute: 255, smart: 255, tough: 255, sheen: 255 };
const MOVES = ["headbutt", "tail-whip", "growl", "tackle"];

function trainer(member: Partial<PartyMember> = {}): Player {
  const p = player(loadWorld("hoenn"));
  Object.assign(p, { state: { ...newHoennGame(), map: LOBBY }, playerName: "Brendan", rng: seededRng(1), localTime: () => ({ days: 1, hours: 10, minutes: 0 }) });
  p.members.push({ id: 7, dex: 263, name: "ZIGGY", level: 20, moves: MOVES, friendship: 70, ...member });
  p.giveRibbon = async (id, ribbon) => {
    const owned = p.members.find((entry) => entry.id === id)!;
    owned.ribbons = [...(owned.ribbons ?? []), ribbon];
  };
  return p;
}
const paused = (p: Player) => p.state.script?.pause;
const said = (p: Player) => p.state.frames.map((frame) => frame.text).join(" ");
async function answer(p: Player, value: number): Promise<void> {
  p.state.frames = [];
  await answerScript(p, value, mapEntry);
  await settle(p);
}

/** O balcão do Concurso em grupo: participar, salvar, o modo, a categoria e o Pokémon. */
async function enter(p: Player, mode: number, category: number): Promise<void> {
  p.state.frames = [];
  p.state.script = undefined;
  await startScript(p, "LilycoveCity_ContestLobby_EventScript_LinkContestReceptionist", mapEntry);
  await answer(p, 0);
  while (paused(p)?.kind === "yesno") await answer(p, 1);
  await answer(p, mode);
  await answer(p, category);
  assert.deepEqual(paused(p), { kind: "party", purpose: "contest" }, said(p));
  p.state.vars.VAR_0x8004 = 0;
  p.state.frames = [];
  await resumeScript(p);
}

test("Concurso em grupo: o balcão inscreve o Pokémon, chama os treinadores no Modo E e no Modo G, e cancelar se despede", async () => {
  const p = trainer();
  await enter(p, 0, 2);
  assert.deepEqual(paused(p), { kind: "minigame", game: "contest", category: 2, pokemonId: 7 }, said(p));
  assert.equal(p.state.contest, undefined);
  await answer(p, 5);
  assert.equal(p.state.script, undefined);
  assert.match(said(p), /participe outra/);
  await enter(p, 1, 0);
  assert.deepEqual(paused(p), { kind: "minigame", game: "contest", category: 0, pokemonId: 7, full: true });
});

test("Concurso em grupo: o quadro do saguão mostra em que lugar o jogador ficou em cada categoria", async () => {
  const p = trainer();
  p.state.minigames = { linkContests: [[0, 0, 0, 0], [0, 0, 0, 0], [3, 1, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0]] };
  await startScript(p, "LilycoveCity_ContestLobby_EventScript_LinkContestResults", mapEntry);
  assert.match(said(p), /Resultados de Brendan/);
  assert.match(said(p), /Fofura: 1º 3 · 2º 1 · 3º 0 · 4º 2/);
  assert.equal(p.state.script, undefined);
});

const mon = (name: string, condition = best): ContestMon => contestMon({ id: 1, dex: 263, name, moves: MOVES, condition }, "T", "OBJ_EVENT_GFX_LINK_BRENDAN");
const entrant = (over: Partial<LinkContestPlayer> = {}): LinkContestPlayer => ({ mon: mon("A"), ribbons: 0, champion: false, ...over });

test("Concurso em grupo: os NPCs completam os quatro, no maior rank que alguém venceu e sem os da Liga se nem todos venceram", async () => {
  const opponent = (name: string, trainerName: string) => contestData().opponents.find((entry) => entry.name === name && entry.trainer === trainerName)!;
  for (let seed = 1; seed <= 6; seed++) {
    const game = await newLinkContest(3, [entrant({ ribbons: 3, champion: true }), entrant()], seededRng(seed));
    const contest = contestOf(game);
    assert.equal(contest.players, 2);
    assert.equal(contest.rank, 3, "vale como Master Rank");
    for (const npc of contest.mons.slice(2)) {
      const entry = opponent(npc.name, npc.trainer);
      assert.ok(entry.pools.includes(3) && entry.rank === 2 && entry.postgame !== true, npc.name);
    }
  }
  const four = await newLinkContest(0, [entrant(), entrant(), entrant(), entrant()], seededRng(1));
  assert.ok(contestOf(four).mons.every((entry) => entry.trainer === "T"));
});

test("Concurso em grupo: a sala do Concurso, no script do jogo, mostra os quatro e para nas apresentações", async () => {
  const game = await newLinkContest(2, [entrant({ mon: mon("ZIGGY") }), entrant({ mon: { ...mon("SKITTY"), gfx: "OBJ_EVENT_GFX_LINK_MAY" } })], seededRng(3));
  const { frames, script, map } = game.hall;
  assert.equal(map, "MAP_CONTEST_HALL_CUTE");
  assert.equal(script?.pause?.kind, "contest");
  const text = frames.map((frame) => frame.text).join(" ");
  assert.match(text, /conectados/);
  for (const { name } of contestOf(game).mons) assert.ok(text.includes(name), name);
  const people = (id: string) => frames[0]!.objects.find((entry) => entry.id === id)?.gfx;
  assert.deepEqual([people("LOCALID_CONTESTANT_1"), people("LOCALID_CONTESTANT_2"), people("LOCALID_CONTESTANT_3")], ["OBJ_EVENT_GFX_LINK_BRENDAN", "OBJ_EVENT_GFX_LINK_MAY", contestOf(game).mons[2]!.gfx]);
  assert.equal(frames[0]!.objects.some((entry) => entry.id === "LOCALID_CONTEST_POKEBALL"), false);
});

test("Concurso em grupo: cada jogador usa o golpe que escolheu e lê a avaliação do próprio Pokémon", () => {
  const rng = seededRng(2);
  const contest = { ...startContest(0, 3, [mon("A"), mon("B"), mon("C"), mon("D")], rng), players: 3 };
  const steps = playRound(contest, [1, 2, 3], rng);
  const used = (who: number) => steps.find((step) => step.kind === "move" && step.who === who);
  assert.deepEqual([0, 1, 2].map((who) => (used(who) as { move: string }).move), ["tail-whip", "growl", "tackle"]);
  assert.deepEqual(steps.flatMap((step) => (step.kind === "text" && step.press ? [step.who] : [])), [0, 1, 2]);
});

interface Save {
  state: CampaignState;
  party: { id: number; data: Record<string, unknown> }[];
  gender: string;
}

const A = "contest-a.hoenn";
const B = "contest-b.hoenn";
const owned = (id: number, nickname: string, over: Record<string, unknown> = {}) => ({ id, data: { species: 263, nickname, level: 20, moves: MOVES.map((move) => ({ move })), hp: 30, isEgg: false, shiny: false, personality: id, condition: best, ...over } });
const save = (over: Partial<Save> = {}): Save => ({ state: { ...newHoennGame(), map: LOBBY }, party: [owned(1, "ZIGGY")], gender: "male", ...over });

function fakeContainer(saves: Record<string, Save>, stored = new Map<string, unknown>()): Container {
  return {
    config: { discord: { prefix: "." } },
    trainers: { find: async (userId: string) => (saves[userId] ? { userId, gender: saves[userId]!.gender } : undefined) },
    campaigns: {
      get: async (userId: string) => (saves[userId] ? { userId, state: structuredClone(saves[userId]!.state) } : undefined),
      save: async (userId: string, state: CampaignState) => {
        saves[userId]!.state = state;
      },
    },
    rooms: {
      save: async (_kind: string, id: string, data: unknown) => void stored.set(id, structuredClone(data)),
      delete: async (_kind: string, id: string) => void stored.delete(id),
      list: async () => [...stored.values()],
    },
    game: { party: async (userId: string) => saves[userId]?.party ?? [] },
    gameData: { species: () => ({ name: "zigzagoon", displayName: "Zigzagoon", types: ["normal"] }), move: (name: string) => ({ id: 33, name, displayName: name, target: "SELECTED" }), item: () => undefined },
    emojis: { item: () => "", pokemon: () => "", ui: () => "" },
  } as unknown as Container;
}

const room4 = { kind: "contest", guildId: "g", channelId: "c", category: 2 } as const;
const textOf = async (container: Container, room: MinigameRoom, now = 0) => JSON.stringify((await roomMessage(container, room, now)).components);

/** Abre a sala com os dois prontos. */
async function open(container: Container): Promise<MinigameRoom> {
  const created = await createRoom(container, { ...room4, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: B, name: "Beto" }] }, 0);
  assert.ok("room" in created, JSON.stringify(created));
  const { room } = created;
  assert.deepEqual(room.players.map((entry) => entry.ready), [true, false], "quem abriu já inscreveu o Pokémon no balcão");
  assert.notEqual(typeof (await joinMenu(container, room, B)), "string");
  assert.equal(await choose(container, room, B, "1"), undefined);
  return room;
}

/** O relógio da sala até a tela pedida, mostrando cada uma. */
async function until(container: Container, room: MinigameRoom, from: number, done: () => boolean, turn?: () => void): Promise<number> {
  const rng = seededRng(9);
  let now = from;
  for (let guard = 0; guard < 200 && !done(); guard++) {
    if (room.dirty) {
      room.dirty = false;
      await roomMessage(container, room, now);
      roomShown(room, now);
    }
    if (room.contest?.phase === "choose") turn?.();
    now += room.contest?.phase === "choose" ? 100 : 60_000;
    if (await tickContest(room, now, rng)) await applyResults(container, room);
  }
  assert.ok(done(), "a sala não chegou lá: " + room.contest?.phase);
  return now;
}

test("Concurso em grupo de ponta a ponta com dois jogadores: o palco, os golpes em segredo, o resultado, o quadro e a fita do artista", async () => {
  const saves = { [A]: save(), [B]: save({ gender: "female", party: [owned(1, "MINA", { condition: undefined })] }) };
  saves[A]!.state.flags.push("FLAG_HIDE_LILYCOVE_MUSEUM_CURATOR");
  const red = withRedPiece(DEFAULT_RED_LOOK, "roupa", "rocket");
  saves[A]!.state.look = red;
  const stored = new Map<string, unknown>();
  const container = fakeContainer(saves, stored);
  const room = await open(container);
  await startIfReady(container, room, 0);
  assert.equal(room.status, "playing");
  const contest = contestOf(room.contest!);
  assert.deepEqual(contest.mons.slice(0, 2).map((entry) => [entry.name, entry.trainer, entry.gfx]), [["ZIGGY", "Ana", "OBJ_EVENT_GFX_RED_NORMAL" + lookSuffix(false, red)], ["MINA", "Beto", "OBJ_EVENT_GFX_GREEN_NORMAL"]], "o personagem de cada um, com o visual escolhido");
  assert.match(await textOf(container, room), /4 jogadores|conectados/);
  assert.match(String(await moveMenu(container, room, A)), /Espere/);

  let now = await until(container, room, 0, () => room.contest!.phase === "choose");
  assert.equal(typeof (await moveMenu(container, room, A, 2)), "object");
  assert.equal(useMove(container, room, A, 1, 2), undefined, "o botão de outra apresentação");
  assert.equal(useMove(container, room, A, 0, 2), "growl");
  assert.equal(useMove(container, room, A, 0, 1), undefined, "não dá para trocar");
  const card = await textOf(container, room, now);
  assert.match(card, new RegExp("✅ <@" + A.replace(".", "\\.") + ">"));
  assert.match(card, new RegExp("⏳ <@" + B.replace(".", "\\.") + ">"));
  assert.doesNotMatch(card, /growl/, "o golpe escolhido é segredo");
  assert.equal(await tickContest(room, now + 1), false);
  assert.equal(room.contest!.phase, "choose", "espera os dois");
  assert.equal(useMove(container, room, B, 0, 0), "headbutt");

  const everyone = () => {
    const game = room.contest!;
    for (const who of choosing(game)) useMove(container, room, [A, B][who]!, contestOf(game).appeal, contestOf(game).appeal % 4);
  };
  now = await until(container, room, now, () => Boolean(contest.standings), everyone);
  assert.equal(contest.appeal, 5);
  // o teste é do caminho do prêmio: a vitória e os 800 pontos vão garantidos
  contest.status[0]!.total = 400;
  contest.standings = [0, 3, 1, 2];
  assert.ok(totalPoints(contest)[0]! >= 800);
  leave(room, B);
  assert.equal(room.status, "playing", "decidido, ninguém mais cancela");
  await until(container, room, now, () => room.status === "over");
  assert.equal(room.results?.length, 4);
  assert.match(room.results![0]!, /1º \*\*ZIGGY\*\* \(Ana\)/);
  assert.match(await textOf(container, room), /ZIGGY, de Ana, venceu!/);
  assert.equal(stored.size, 0, "o Concurso decidido não volta depois de um reinício");
  forgetRoom(room);

  const [ana, beto] = [saves[A]!.state, saves[B]!.state];
  assert.deepEqual([ana.minigames!.linkContests![2], beto.minigames!.linkContests![2]], [[1, 0, 0, 0], [0, 0, 0, 1]]);
  assert.deepEqual([ana.vars.SLIDEDEX_STAT_WON_LINK_CONTEST, beto.vars.SLIDEDEX_STAT_WON_LINK_CONTEST, ana.vars.SLIDEDEX_STAT_ENTERED_CONTEST], [1, undefined, undefined]);
  for (const state of [ana, beto]) assert.deepEqual([state.contestWinners?.hall?.[0]?.name, state.contestWinners?.hall?.[0]?.rank], ["ZIGGY", 4], "o quadro do salão dos dois");
  assert.deepEqual([ana, beto].map((state) => state.tv?.shows.filter((show) => show?.kind === "CONTEST_LIVE_UPDATES" && show.active && show.name === "Ana").length ?? 0), [1, 0], "o Contest Live Updates é de quem venceu");
  assert.deepEqual([ana.vars.VAR_LILYCOVE_CONTEST_LOBBY_STATE, beto.vars.VAR_LILYCOVE_CONTEST_LOBBY_STATE, beto.contest], [2, undefined, undefined]);

  // de volta ao saguão, o artista procura quem venceu
  const p = trainer({ id: 1 });
  p.state = ana;
  const act = (...args: string[]) => {
    p.state.frames = [];
    return emeraldAct({ host: p, state: p.state, userId: A, container } as unknown as Session, args, []);
  };
  await settle(p);
  const painting = paused(p);
  assert.ok(painting?.kind === "painting" && painting.place === "artist" && painting.winner.name === "ZIGGY", said(p));
  await act("ok");
  await answer(p, 1);
  assert.deepEqual(p.members[0]!.ribbons, ["artist"], "só a fita do artista: o Concurso em grupo não dá a do rank");
  assert.equal(p.state.contestWinners?.museum?.[2]?.name, "ZIGGY");
  assert.ok(p.state.flags.includes("FLAG_CUTE_PAINTING_MADE"));
  assert.equal(p.state.vars.VAR_LILYCOVE_CONTEST_LOBBY_STATE, 0);
  p.state.script = undefined;
  await startScript(p, "LilycoveCity_ContestLobby_EventScript_ContestWinner1", mapEntry);
  const hall = paused(p);
  assert.ok(hall?.kind === "painting" && hall.place === "hall" && hall.winner.rank === 4);
});

test("Concurso em grupo: recusar, sair no meio e deixar o prazo do golpe passar cancelam o Concurso, sem mexer no save", async () => {
  const saves = { [A]: save(), [B]: save() };
  const container = fakeContainer(saves);
  const refused = await createRoom(container, { ...room4, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: B, name: "Beto" }] }, 0);
  assert.ok("room" in refused);
  leave(refused.room, B);
  assert.equal(refused.room.status, "closed");
  assert.match(refused.room.notice!, /Beto.*saiu da sala/);

  const quit = await open(container);
  await startIfReady(container, quit, 0);
  await until(container, quit, 0, () => quit.contest!.phase === "choose");
  leave(quit, A);
  assert.equal(quit.status, "closed");
  assert.match(quit.notice!, /Ana.*saiu do jogo/);
  assert.equal(await tickContest(quit, 1e9), false);
  assert.equal(useMove(container, quit, B, 0, 0), undefined);

  const slow = await open(container);
  await startIfReady(container, slow, 0);
  const now = await until(container, slow, 0, () => slow.contest!.phase === "choose");
  await roomMessage(container, slow, now);
  roomShown(slow, now);
  useMove(container, slow, A, 0, 0);
  await tickContest(slow, now + CHOICE_MS - 1);
  assert.equal(slow.status, "playing");
  await tickContest(slow, now + CHOICE_MS);
  assert.equal(slow.status, "closed");
  assert.match(slow.notice!, /\*\*Beto\*\* não escolheu o golpe a tempo/);

  const idle = await createRoom(container, { ...room4, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: B, name: "Beto" }] }, 0);
  assert.ok("room" in idle, "as salas canceladas não prendem ninguém");
  assert.equal(tickRoom(idle.room, 11 * 60_000), false);
  assert.equal(idle.room.status, "closed");
  for (const { state } of Object.values(saves)) assert.deepEqual([state.minigames, state.contest, state.contestWinners], [undefined, undefined, undefined]);
});

test("Concurso em grupo: quem está em Kanto não entra, o Modo G é só com quatro, e Ovo, desmaiado ou no meio de outro Concurso fica de fora", async () => {
  const saves: Record<string, Save> = { [A]: save(), [B]: save({ party: [owned(1, "OVO", { isEgg: true }), owned(2, "KO", { hp: 0 }), owned(3, "OK")] }), k: save() };
  const container = fakeContainer(saves);
  const kanto = await createRoom(container, { ...room4, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: "k", name: "K" }] }, 0);
  assert.ok("error" in kanto && /não está em Hoenn/.test(kanto.error));
  const two = await createRoom(container, { ...room4, full: true, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: B, name: "Beto" }] }, 0);
  assert.ok("error" in two && /Modo G/.test(two.error));

  const created = await createRoom(container, { ...room4, players: [{ userId: A, name: "Ana", pokemonId: 1 }, { userId: B, name: "Beto" }] }, 0);
  assert.ok("room" in created);
  const { room } = created;
  assert.deepEqual((await joinOptions(container, room, B)).map((option) => option.value), ["3"]);
  saves[B]!.state.map = "MAP_CONTEST_HALL_COOL";
  assert.match(String(await joinMenu(container, room, B)), /Termine primeiro/);
  assert.match(String(await choose(container, room, B, "3")), /Termine primeiro/);
  saves[B]!.state.map = LOBBY;
  assert.equal(await choose(container, room, B, "3"), undefined);
  // desmaiou entre a escolha e o começo: escolhe de novo
  saves[B]!.party[2]!.data.hp = 0;
  await startIfReady(container, room, 0);
  assert.deepEqual([room.status, room.players[1]!.ready], ["lobby", false]);
  assert.match(room.notice!, /Beto/);
  leave(room, A);
});

test("Concurso em grupo: se o bot reinicia no meio, a sala volta para a espera com a mesma categoria", async () => {
  const stored = new Map<string, unknown>();
  const container = fakeContainer({ [A]: save(), [B]: save() }, stored);
  const room = await open(container);
  await startIfReady(container, room, 0);
  const kept = new Map(stored);
  forgetRoom(room);
  const [back] = await restoreRooms(fakeContainer({ [A]: save(), [B]: save() }, kept));
  assert.deepEqual([back?.status, back?.category, back?.contest, back?.players.map((entry) => entry.ready)], ["lobby", 2, undefined, [false, false]]);
  leave(back!, A);
});
