import type { Container } from "../../core/container.js";
import type { Rng } from "../../domain/pokemon/types.js";
import type { ScriptHost } from "../campaign/script.js";
import { mapEntry, resumeScript, settle, speakerOf } from "../campaign/engine.js";
import { startScript } from "../campaign/script.js";
import { newHoennGame, type CampaignState, type SceneFrame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { renderOverworld } from "../campaign/render.js";
import { frameGroup, renderDialogue } from "../campaign/service.js";
import { askMove, choiceImage, moveName, resultsClip, roundClip, type Stage } from "../campaign/emerald/contestScreens.js";
import { canAppeal, CONTESTANTS, isPlayer, pickOpponents, playRound, startContest, type Contest, type ContestMon, type ContestStep } from "../campaign/emerald/contestRules.js";

/**
 * O Concurso em grupo (contest_link.c e o ramo de link de contest_hall.inc). O script da sala roda num save só dele: as
 * falas passam sozinhas, como no jogo com o cabo, e as pausas dele dizem quando é a hora das apresentações e do resultado.
 */
export interface LinkContestGame {
  hall: CampaignState;
  phase: "scene" | "choose" | "round" | "results" | "over";
  /** Quando a tela de agora passa sozinha (na escolha, o prazo); vazio até ela aparecer no canal. */
  until?: number;
  /** Quanto tempo a tela de agora fica. */
  holdMs?: number;
  /** O golpe de cada jogador nesta apresentação. */
  choices: (number | undefined)[];
  round?: { before: Contest; played: ContestStep[] };
  /** O que aconteceu na última animação, para a tela seguinte. */
  summary?: string;
  /** O fim do GIF do resultado. */
  ending?: Buffer;
}

export interface LinkContestPlayer {
  mon: ContestMon;
  /** highestRank: quantas fitas da categoria o Pokémon tem. */
  ribbons: number;
  /** gameCleared */
  champion: boolean;
}

/** Cada jogador tem este tempo para escolher o golpe; depois disso a conexão cai. */
export const CHOICE_MS = 5 * 60_000;
/** Sem a animação, o resumo fica este tempo. */
const SUMMARY_MS = 15_000;
/** AddTextPrinter com velocidade 4 no link e NUM_FRAMES_AUTO_SCROLL_DELAY no fim da fala, em quadros de 1/60 s. */
const LETTER_FRAMES = 4;
const SCROLL_FRAMES = 49;
/** As falas de uma mesma cena saem juntas na tela: ler tudo leva menos tempo que as letras de uma em uma. */
const MAX_SCENE_MS = 15_000;
/** VAR_CONTEST_RANK no Concurso em grupo. */
const MASTER = 3;

export const contestOf = (game: LinkContestGame): Contest => game.hall.contest!;

function hallHost(state: CampaignState, rng?: Rng): ScriptHost {
  const rivalName = "";
  return {
    world: loadWorld("hoenn"),
    state,
    ...(rng ? { rng } : {}),
    playerName: "",
    rivalName,
    speakerOf: (gfx) => speakerOf(gfx, rivalName),
    female: false,
    itemName: (constant) => constant,
    speciesDex: () => undefined,
    speciesName: String,
    addItem: async () => false,
    removeItem: async () => false,
    hasItem: async () => false,
    giveMon: async () => undefined,
    heal: async () => undefined,
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 0,
    spendMoney: async () => false,
    party: async () => [],
    tradeMon: async () => undefined,
  };
}

/** As falas da sala; as do saguão (a entrada e a saída) ficam de fora, porque são de cada um. */
function keepHall(game: LinkContestGame): void {
  // quem fala já vem no texto ("Apresentadora:", "Juiz:")
  game.hall.frames = game.hall.frames.filter((frame) => frame.map.startsWith("MAP_CONTEST_HALL") && frame.text).map(({ speaker: _, ...frame }) => frame);
}

/** Task_LinkContest_SetUpContestEm: os NPCs do maior rank que algum dos Pokémon já venceu, e os de depois da Liga só se todos a venceram. */
export async function newLinkContest(category: number, players: LinkContestPlayer[], rng: Rng): Promise<LinkContestGame> {
  const rank = Math.max(0, Math.max(...players.map((player) => player.ribbons)) - 1);
  const npcs = pickOpponents(category, rank, players.every((player) => player.champion), rng, CONTESTANTS - players.length);
  const contest: Contest = { ...startContest(category, MASTER, [...players.map((player) => player.mon), ...npcs], rng), players: players.length };
  const hall: CampaignState = { ...newHoennGame(), map: "MAP_LILYCOVE_CITY_CONTEST_LOBBY", contest };
  hall.vars.VAR_CONTEST_CATEGORY = category;
  hall.flags.push("FLAG_HIDE_CONTEST_POKE_BALL");
  const host = hallHost(hall, rng);
  await startScript(host, "LilycoveCity_ContestLobby_EventScript_StartLinkContest", mapEntry);
  await settle(host);
  const game: LinkContestGame = { hall, phase: "scene", choices: [] };
  keepHall(game);
  return game;
}

/** Quem ainda não escolheu o golpe desta apresentação (quem não pode se apresentar não escolhe). */
export function choosing(game: LinkContestGame): number[] {
  const contest = contestOf(game);
  return contest.mons.flatMap((_, who) => (isPlayer(contest, who) && canAppeal(contest, who) && game.choices[who] === undefined ? [who] : []));
}

/** Task_SelectedMove: escolhido, só falta esperar os outros. */
export function chooseMove(game: LinkContestGame, who: number, appeal: number, move: number): boolean {
  const contest = contestOf(game);
  if (game.phase !== "choose" || contest.appeal !== appeal || !choosing(game).includes(who) || !contest.mons[who]!.moves[move]) return false;
  game.choices[who] = move;
  return true;
}

function show(game: LinkContestGame, phase: LinkContestGame["phase"]): void {
  game.phase = phase;
  delete game.until;
  delete game.holdMs;
}

/** O que vem depois das falas: a pausa em que o script da sala parou. */
function followScript(game: LinkContestGame): void {
  const pause = game.hall.script?.pause?.kind;
  show(game, game.hall.frames.length ? "scene" : pause === "contest" ? "choose" : pause === "contest-results" ? "results" : "over");
}

async function goOn(game: LinkContestGame, rng: Rng): Promise<void> {
  await resumeScript(hallHost(game.hall, rng));
  keepHall(game);
  followScript(game);
}

/** Passa para a tela seguinte na hora dela; late são os jogadores que deixaram o prazo da escolha acabar. */
export async function tickLinkContest(game: LinkContestGame, now: number, rng: Rng): Promise<{ changed: boolean; late?: number[] }> {
  if (game.phase === "over") return { changed: false };
  const contest = contestOf(game);
  if (game.phase === "choose" && !choosing(game).length) {
    const before = structuredClone(contest);
    game.round = { before, played: playRound(contest, game.choices, rng) };
    game.choices = [];
    show(game, "round");
    return { changed: true };
  }
  if (game.until === undefined || now < game.until) return { changed: false };
  if (game.phase === "choose") return { changed: false, late: choosing(game) };
  if (game.phase === "scene") {
    game.hall.frames.splice(0, frameGroup(game.hall.frames));
    followScript(game);
  } else if (game.phase === "round" && !contest.standings) show(game, "choose");
  else await goOn(game, rng);
  return { changed: true };
}

/** A tela apareceu no canal: o tempo dela começa a contar. */
export function linkContestShown(game: LinkContestGame, now: number): void {
  if (game.holdMs !== undefined) game.until ??= now + game.holdMs;
}

const readingMs = (frames: readonly SceneFrame[]): number => Math.min(MAX_SCENE_MS, frames.reduce((total, { text }) => total + ((text.length * LETTER_FRAMES + SCROLL_FRAMES) * 1000) / 60, 0));

export interface LinkContestView {
  text: string;
  image?: { png: Buffer; name: string; description: string } | undefined;
}

/** A tela de agora, a mesma para todos. */
export async function linkContestView(container: Container, game: LinkContestGame): Promise<LinkContestView> {
  const stage: Stage = { container, host: { world: loadWorld("hoenn") } };
  const contest = contestOf(game);
  if (game.phase === "scene") {
    const frames = game.hall.frames.slice(0, frameGroup(game.hall.frames));
    game.holdMs = readingMs(frames);
    const png = await renderOverworld(stage.host.world, frames[0]!, { female: false, versionGroup: "emerald" }).catch((error: unknown) => {
      container.logger?.warn("Falha ao desenhar a sala do Concurso", error);
      return undefined;
    });
    return { text: renderDialogue(container, frames, { player: "", rival: "", region: "hoenn" }), image: png && { png, name: "salao.png", description: "A sala do Concurso" } };
  }
  if (game.phase === "choose") {
    game.holdMs = CHOICE_MS;
    return { text: game.summary ?? "", ...(await choiceImage(stage, contest, 0, askMove(stage, contest))) };
  }
  if (game.phase === "over") return { text: game.summary ?? "", image: game.ending && { png: game.ending, name: "resultado.png", description: "O resultado do Concurso" } };
  const { clip, head, summary } = game.phase === "round" ? await roundClip(stage, game.round!.before, game.round!.played) : await resultsClip(stage, contest);
  game.summary = summary;
  game.holdMs = clip?.delayMs ?? SUMMARY_MS;
  if (game.phase === "results" && clip) game.ending = clip.png;
  if (!clip) return { text: summary };
  return { text: head, image: { png: clip.gif, name: game.phase === "round" ? "apresentacoes.gif" : "resultado.gif", description: game.phase === "round" ? "As apresentações desta rodada" : "O resultado do Concurso" } };
}

/** O nome do golpe escolhido, para o aviso de quem escolheu. */
export const chosenMove = (container: Container, game: LinkContestGame, who: number, move: number): string => moveName({ container }, contestOf(game).mons[who]!.moves[move]);
