import { conditionOf, type PokemonCondition } from "../../../domain/pokemon/condition.js";
import { lookSuffix } from "../../look/catalog.js";
import { playerGraphics } from "../render.js";
import { cryptoRng, random16 } from "../../../domain/pokemon/rng.js";
import { pauseScript, pushScriptText, scriptValue, type PartyMember, type ScriptHost } from "../script.js";
import type { CampaignState, ContestWinner, ScriptPause } from "../state.js";
import { CONTEST_CATEGORIES, contestData, isPlayer, pickOpponents, PLAYER, playerOf, startContest, totalPoints, type Contest, type ContestMon } from "./contestRules.js";
import { televiseContest } from "./contestTv.js";
import { countForFans } from "./fanClub.js";
import type { EmeraldPart } from "./parts.js";
import { awardRibbon } from "./ribbons.js";
import type { Rng } from "../../../domain/pokemon/types.js";

/** Os Contests de Lilycove no mapa: a recepção, as salas e o prêmio (contest_util.c e data/scripts/contest_hall.inc). */

/** sContestNames */
export const CONTEST_NAMES = ["Concurso de Estilo", "Concurso de Beleza", "Concurso de Fofura", "Concurso de Inteligência", "Concurso de Força"] as const;
export const CONTEST_RANKS = ["normal", "super", "hyper", "master"] as const;
/** sContestRankNames: o último é CONTEST_RANK_LINK, o dos quadros dos Concursos em grupo. */
export const RANK_NAMES = ["Normal Rank", "Super Rank", "Hyper Rank", "Master Rank", "em grupo"] as const;
const MASTER = 3;
const LINK = 4;
export const rankOf = (contest: Contest): number => (contest.players ? LINK : contest.rank);
/** contestLinkResults para em 9999. */
const MAX_LINK_RESULTS = 9999;
const RANK_STRINGS: Record<string, string> = { STDSTRING_NORMAL: "Normal", STDSTRING_SUPER: "Super", STDSTRING_HYPER: "Hyper", STDSTRING_MASTER: "Master" };
/** Os lenços: 20 a mais na condição de quem segura. */
const SCARVES = ["red-scarf", "blue-scarf", "pink-scarf", "green-scarf", "yellow-scarf"];
/** O artista só pinta quem vence o Master Rank com 800 pontos. */
const ARTIST_POINTS = 800;
const FANCOUNTER_FINISHED_CONTEST = 2;
/** NUM_CONTEST_HALL_WINNERS */
const HALL_WINNERS = 6;
const PAINTING_CAPTIONS = 3;

const DIRECTIONS = { DIR_SOUTH: "down", DIR_NORTH: "up", DIR_WEST: "left", DIR_EAST: "right" } as const;
const directionOf = (token: string | undefined) => DIRECTIONS[token as keyof typeof DIRECTIONS] ?? "down";

const number = (state: CampaignState, name: string): number => Number(state.vars[name] ?? 0) || 0;
const rngOf = (host: Pick<ScriptHost, "rng">) => host.rng ?? cryptoRng;
type Contestant = Pick<ScriptHost, "state" | "playerName" | "trainerId" | "rng">;

/** MON_DATA_COOL_RIBBON a MON_DATA_TOUGH_RIBBON: quantos ranks daquela categoria ele já venceu. */
export const contestRibbons = (member: Pick<PartyMember, "ribbons">, category: number): number => (member.ribbons ?? []).filter((ribbon) => ribbon.startsWith(CONTEST_CATEGORIES[category] + "-")).length;

/** GetContestEntryEligibility: CANT_ENTER_CONTEST e os outros, de 0 a 4. */
export function contestEligibility(state: CampaignState, member: Pick<PartyMember, "egg" | "fainted" | "ribbons">): 0 | 1 | 2 | 3 | 4 {
  if (member.egg) return 3;
  if (member.fainted) return 4;
  const ribbons = contestRibbons(member, number(state, "VAR_CONTEST_CATEGORY"));
  const rank = number(state, "VAR_CONTEST_RANK");
  return ribbons > rank ? 2 : ribbons === rank ? 1 : 0;
}

/** CreateContestMonFromParty */
export function contestMon(member: Omit<PartyMember, "level"> & { name: string }, trainer: string, gfx: string): ContestMon {
  const condition: PokemonCondition = conditionOf(member);
  return {
    species: member.dex,
    name: member.name,
    trainer,
    gfx,
    moves: member.moves ?? [],
    condition: CONTEST_CATEGORIES.map((name, index) => Math.min(255, condition[name] + (member.heldItem === SCARVES[index] ? 20 : 0))),
    sheen: condition.sheen,
    pokemonId: member.id,
    look: { shiny: member.shiny ?? false, personality: member.personality ?? 0, ...(member.form ? { form: member.form } : {}) },
  };
}

export const winnerOf = (contest: Contest): number => Math.max(0, contest.standings?.indexOf(0) ?? 0);
const playerWon = (contest: Contest | undefined): contest is Contest => contest?.standings !== undefined && winnerOf(contest) === playerOf(contest);
const inspires = (contest: Contest | undefined): boolean => playerWon(contest) && contest.rank === MASTER && totalPoints(contest)[winnerOf(contest)]! >= ARTIST_POINTS;

/** Os seis quadros do salão: os dos Contests do jogador e, enquanto não bastam, os de gDefaultContestWinners. */
const hallWinners = (state: CampaignState): ContestWinner[] => [...(state.contestWinners?.hall ?? []), ...contestData().winners].slice(0, HALL_WINNERS);

const MUSEUM = ["COOL", "BEAUTY", "CUTE", "SMART", "TOUGH"].map((name) => "CONTEST_WINNER_MUSEUM_" + name);

export type Painting = Omit<Extract<ScriptPause, { kind: "painting" }>, "kind">;

/** SetContestWinnerForPainting: o quadro de cada CONTEST_WINNER_*. */
function paintingOf(state: CampaignState, id: string): Painting | undefined {
  if (id === "CONTEST_WINNER_ARTIST") return state.contestWinners?.artist && { place: "artist", winner: state.contestWinners.artist };
  const category = MUSEUM.indexOf(id);
  const winner = category >= 0 ? state.contestWinners?.museum?.[category] : hallWinners(state)[Number(id.replace("CONTEST_WINNER_HALL_", "")) - 1];
  return winner && { place: category >= 0 ? "museum" : "hall", winner };
}

/** PrintContestPaintingCaption: o quadro que o artista mostra não tem legenda. */
export function paintingCaption(host: Pick<ScriptHost, "world">, { place, winner }: Painting): string | undefined {
  if (place === "artist") return undefined;
  const label = place === "hall" ? "gContestHallPaintingCaption" : "gContestPainting" + ["Cool", "Beauty", "Cute", "Smart", "Tough"][winner.category] + (((winner.caption ?? 0) % PAINTING_CAPTIONS) + 1);
  const words = place === "hall" ? [CONTEST_NAMES[winner.category] + " " + RANK_NAMES[winner.rank], winner.trainer, winner.name] : [winner.name];
  return (host.world.texts[label] ?? "").replace(/\{STR_VAR_(\d)\}/g, (_, index: string) => words[Number(index) - 1] ?? "");
}

/** SaveContestWinner: os quadros do salão andam uma vaga; o do museu troca o da categoria. */
function contestWinner(contest: Contest, rng: Rng): ContestWinner {
  const { species, name, trainer, look } = contest.mons[winnerOf(contest)]!;
  return { species, name, trainer, category: contest.category, rank: rankOf(contest), caption: contest.category * PAINTING_CAPTIONS + (random16(rng) % PAINTING_CAPTIONS), ...(look ? { look } : {}) };
}

/** O que Task_ShowContestResults grava: o quadro, as contagens, os fãs e o que vai para a TV. */
export function saveContestWinner(host: Contestant, contest: Contest): void {
  const { state } = host;
  const rng = rngOf(host);
  const winner = contestWinner(contest, rng);
  const { caption, ...hall } = winner;
  state.contestWinners = { ...state.contestWinners, artist: winner, hall: [hall, ...(state.contestWinners?.hall ?? [])].slice(0, HALL_WINNERS) };
  const count = (stat: string) => (state.vars["SLIDEDEX_STAT_" + stat] = number(state, "SLIDEDEX_STAT_" + stat) + 1);
  if (!contest.players) count("ENTERED_CONTEST");
  if (playerWon(contest)) count(contest.players ? "WON_LINK_CONTEST" : "WON_CONTEST");
  countForFans(host, FANCOUNTER_FINISHED_CONTEST);
  televiseContest(host, contest, rng);
}

/** Task_ShowContestResults no Concurso em grupo: a colocação, o quadro e, para quem encantou o artista, a visita dele. */
export function saveLinkContest(host: Contestant, contest: Contest & { me: number }): void {
  const { state } = host;
  const results = ((state.minigames ??= {}).linkContests ??= CONTEST_CATEGORIES.map(() => [0, 0, 0, 0]));
  const row = results[contest.category]!;
  const place = contest.standings![contest.me]!;
  row[place] = Math.min(MAX_LINK_RESULTS, row[place]! + 1);
  saveContestWinner(host, contest);
  if (!inspires(contest)) return;
  state.contest = contest;
  state.vars.VAR_CONTEST_CATEGORY = contest.category;
  state.vars.VAR_LILYCOVE_CONTEST_LOBBY_STATE = 2;
}

export const contestPart: EmeraldPart = {
  async command({ host, state, run, collectText }, op, args) {
    switch (op) {
      case "createvobject": {
        const [gfx, id, x, y, , direction] = args;
        (state.session.audience ??= {})[id!] = { gfx: gfx!, x: Number(x), y: Number(y), facing: directionOf(direction) };
        return "next";
      }
      case "turnvobject": {
        const person = state.session.audience?.[args[0]!];
        if (person) person.facing = directionOf(args[1]);
        return "next";
      }
      case "hideobjectat":
        // SetObjectInvisibility: o jogador some da sala porque quem está no palco é o competidor nº 4
        if (args[0] !== "LOCALID_PLAYER") return undefined;
        state.session.playerHidden = true;
        return "next";
      case "showobjectat":
        if (args[0] !== "LOCALID_PLAYER") return undefined;
        delete state.session.playerHidden;
        return "next";
      case "applymovement": {
        // emote_heart: o coração sobe enquanto a fala do apresentador ainda está na tela
        const frame = state.frames.at(-1);
        if (frame && host.world.scripts.scripts[args[1]!]?.some(([step]) => step === "emote_heart")) (frame.hearts ??= []).push(args[0]!);
        return undefined;
      }
      case "buffercontestname":
        state.strVars[args[0]!] = CONTEST_NAMES[Number(scriptValue(host, args[1]))] ?? "";
        return "next";
      case "bufferstdstring": {
        const name = RANK_STRINGS[String(scriptValue(host, args[1]))];
        if (!name) return undefined;
        state.strVars[args[0]!] = name;
        return "next";
      }
      case "choosecontestmon":
        return pauseScript(host, run, { kind: "party", purpose: "contest" });
      case "showcontestpainting": {
        const painting = paintingOf(state, args[0]!);
        return painting ? pauseScript(host, run, { kind: "painting", ...painting }) : "next";
      }
      case "frontier_results":
        // ShowLinkContestResultsWindow
        if (args[0] !== "FACILITY_LINK_CONTEST") return undefined;
        if (collectText) {
          const rows = CONTEST_CATEGORIES.map((_, category) => CONTEST_NAMES[category]!.replace("Concurso de ", "") + ": " + (state.minigames?.linkContests?.[category] ?? [0, 0, 0, 0]).map((times, place) => place + 1 + "º " + times).join(" · "));
          pushScriptText(host, "Resultados de " + host.playerName + "\\nnos Concursos em grupo\\p" + rows.join("\\n"));
        }
        return "next";
      case "startcontest":
        return state.contest ? pauseScript(host, run, { kind: "contest" }) : "next";
      case "showcontestresults":
        return state.contest?.standings ? pauseScript(host, run, { kind: "contest-results" }) : "next";
      default:
        return undefined;
    }
  },

  async special({ host, state, run, entry }, name, result) {
    const { contest } = state;
    const winner = contest?.mons[winnerOf(contest)];
    const mine = contest && playerOf(contest);
    const member = async () => (await host.party()).find((owned) => mine !== undefined && owned.id === contest?.mons[mine]?.pokemonId);
    const give = async (ribbon: string) => {
      const owned = await member();
      if (owned && !owned.ribbons?.includes(ribbon)) await awardRibbon(host, [owned], ribbon);
    };
    switch (name) {
      // o cabo é o próprio Discord: a sala do Concurso em grupo espera por todos
      case "LinkContestTryShowWirelessIndicator":
      case "LinkContestTryHideWirelessIndicator":
      case "LinkContestWaitForConnection":
      case "LoadLinkContestPlayerPalettes":
        return "next";
      case "TryContestEModeLinkup":
      case "TryContestGModeLinkup": {
        // CreateLinkupTask(2, 4) e (4, 4): em vez de procurar os amigos, o jogador chama os outros treinadores
        const pokemonId = contest?.mons[PLAYER]?.pokemonId;
        delete state.contest;
        return pauseScript(host, run, { kind: "minigame", game: "contest", category: number(state, "VAR_CONTEST_CATEGORY"), ...(pokemonId === undefined ? {} : { pokemonId }), ...(name === "TryContestGModeLinkup" ? { full: true } : {}) });
      }
      case "ClearLinkContestFlags":
        // de volta ao balcão: o Contest de antes não serve para mais nada
        if (state.map === "MAP_LILYCOVE_CITY_CONTEST_LOBBY") delete state.contest;
        return "next";
      case "IsWirelessContest":
      case "IsContestWithRSPlayer":
      case "IsContestDebugActive":
        result(0);
        return "next";
      case "GetContestMultiplayerId":
        state.vars.VAR_RESULT = 4;
        return "next";
      case "GenerateContestRand":
        state.vars.VAR_RESULT = random16(rngOf(host)) % Math.max(1, number(state, "VAR_RESULT"));
        return "next";
      case "TryEnterContestMon": {
        const owned = (await host.party())[number(state, "VAR_0x8004")];
        const answer = owned ? contestEligibility(state, owned) : 0;
        if (owned && (answer === 1 || answer === 2)) {
          const rng = rngOf(host);
          const category = number(state, "VAR_CONTEST_CATEGORY");
          const rank = number(state, "VAR_CONTEST_RANK");
          state.contest = startContest(category, rank, [...pickOpponents(category, rank, state.flags.includes("FLAG_SYS_GAME_CLEAR"), rng), contestMon({ ...owned, name: owned.name ?? host.speciesName(owned.dex) }, host.playerName, playerGraphics(host.female) + lookSuffix(host.female, state.look))], rng);
        }
        state.vars.VAR_RESULT = answer;
        return "next";
      }
      case "SetContestTrainerGfxIds":
      case "SetLinkContestPlayerGfx":
        contest?.mons.filter((_, who) => contest.players || !isPlayer(contest, who)).forEach((mon, index) => (state.vars["VAR_OBJ_GFX_ID_" + index] = mon.gfx));
        return "next";
      case "DoContestHallWarp": {
        const to = state.setWarp;
        if (!to) return "next";
        delete state.setWarp;
        await entry.enterMap(host, to.map, to.x, to.y, "up");
        return "end";
      }
      case "BufferContestTrainerAndMonNames": {
        const mon = contest?.mons[number(state, "VAR_0x8006")];
        state.strVars.STR_VAR_1 = mon?.trainer ?? "";
        state.strVars.STR_VAR_3 = mon?.name ?? "";
        state.vars.VAR_0x8004 = mon?.species ?? 0;
        return "next";
      }
      case "ShowContestEntryMonPic": {
        const mon = contest?.mons[number(state, "VAR_0x8006")];
        if (mon) state.session.monPic = { species: mon.species, x: 10, y: 3, ...(mon.look ? { look: mon.look } : {}) };
        return "next";
      }
      case "HideContestEntryMonPic":
        delete state.session.monPic;
        return "next";
      case "GetContestMonCondition":
        state.vars.VAR_0x8004 = contest?.round1[number(state, "VAR_0x8006")] ?? 0;
        return "next";
      case "GetContestMonConditionRanking": {
        const mine = contest?.round1[number(state, "VAR_0x8006")] ?? 0;
        state.vars.VAR_0x8004 = contest?.round1.filter((points) => points > mine).length ?? 0;
        return "next";
      }
      case "GetContestPlayerId":
        state.vars.VAR_0x8004 = mine ?? PLAYER;
        return "next";
      case "GetContestWinnerId":
        state.vars.VAR_0x8005 = contest ? winnerOf(contest) : 0;
        return "next";
      case "BufferContestWinnerTrainerName":
        state.strVars.STR_VAR_3 = winner?.trainer ?? "";
        return "next";
      case "BufferContestWinnerMonName":
        state.strVars.STR_VAR_1 = winner?.name ?? "";
        return "next";
      case "HasMonWonThisContestBefore": {
        const owned = await member();
        result(contest && owned && contestRibbons(owned, contest.category) > contest.rank ? 1 : 0);
        return "next";
      }
      case "GiveMonContestRibbon":
        if (playerWon(contest)) await give(CONTEST_CATEGORIES[contest.category]! + "-" + CONTEST_RANKS[contest.rank]!);
        return "next";
      case "ShouldReadyContestArtist":
        state.vars.VAR_0x8004 = inspires(contest) ? 1 : 0;
        return "next";
      case "GiveMonArtistRibbon": {
        // no Concurso em grupo dá para vencer sem ter nenhuma fita
        const owned = await member();
        const earned = owned !== undefined && !owned.ribbons?.includes("artist") && inspires(contest);
        if (earned) await give("artist");
        result(earned ? 1 : 0);
        return "next";
      }
      case "SaveMuseumContestPainting":
        if (playerWon(contest)) state.contestWinners = { ...state.contestWinners, museum: { ...state.contestWinners?.museum, [contest.category]: contestWinner(contest, rngOf(host)) } };
        return "next";
      case "CountPlayerMuseumPaintings":
        result(Object.keys(state.contestWinners?.museum ?? {}).length);
        return "next";
      default:
        return undefined;
    }
  },
};
