import { conditionOf, type PokemonCondition } from "../../../domain/pokemon/condition.js";
import { cryptoRng, random16 } from "../../../domain/pokemon/rng.js";
import { pauseScript, scriptValue, type PartyMember, type ScriptHost } from "../script.js";
import type { CampaignState, ContestWinner, ScriptPause } from "../state.js";
import { CONTEST_CATEGORIES, contestData, pickOpponents, PLAYER, startContest, totalPoints, type Contest, type ContestMon } from "./contestRules.js";
import type { EmeraldPart } from "./parts.js";

/** Os Contests de Lilycove no mapa: a recepção, as salas e o prêmio (contest_util.c e data/scripts/contest_hall.inc). */

/** sContestNames */
export const CONTEST_NAMES = ["Concurso de Estilo", "Concurso de Beleza", "Concurso de Fofura", "Concurso de Inteligência", "Concurso de Força"] as const;
export const CONTEST_RANKS = ["normal", "super", "hyper", "master"] as const;
export const RANK_NAMES = ["Normal Rank", "Super Rank", "Hyper Rank", "Master Rank"] as const;
const MASTER = 3;
const RANK_STRINGS: Record<string, string> = { STDSTRING_NORMAL: "Normal", STDSTRING_SUPER: "Super", STDSTRING_HYPER: "Hyper", STDSTRING_MASTER: "Master" };
/** Os lenços: 20 a mais na condição de quem segura. */
const SCARVES = ["red-scarf", "blue-scarf", "pink-scarf", "green-scarf", "yellow-scarf"];
/** O artista só pinta quem vence o Master Rank com 800 pontos. */
const ARTIST_POINTS = 800;
/** NUM_CONTEST_HALL_WINNERS */
const HALL_WINNERS = 6;
const PAINTING_CAPTIONS = 3;

const DIRECTIONS = { DIR_SOUTH: "down", DIR_NORTH: "up", DIR_WEST: "left", DIR_EAST: "right" } as const;
const directionOf = (token: string | undefined) => DIRECTIONS[token as keyof typeof DIRECTIONS] ?? "down";

const number = (state: CampaignState, name: string): number => Number(state.vars[name] ?? 0) || 0;
const rngOf = (host: Pick<ScriptHost, "rng">) => host.rng ?? cryptoRng;

/** MON_DATA_COOL_RIBBON a MON_DATA_TOUGH_RIBBON: quantos ranks daquela categoria ele já venceu. */
const contestRibbons = (member: Pick<PartyMember, "ribbons">, category: number): number => (member.ribbons ?? []).filter((ribbon) => ribbon.startsWith(CONTEST_CATEGORIES[category] + "-")).length;

/** GetContestEntryEligibility: CANT_ENTER_CONTEST e os outros, de 0 a 4. */
export function contestEligibility(state: CampaignState, member: Pick<PartyMember, "egg" | "fainted" | "ribbons">): 0 | 1 | 2 | 3 | 4 {
  if (member.egg) return 3;
  if (member.fainted) return 4;
  const ribbons = contestRibbons(member, number(state, "VAR_CONTEST_CATEGORY"));
  const rank = number(state, "VAR_CONTEST_RANK");
  return ribbons > rank ? 2 : ribbons === rank ? 1 : 0;
}

/** CreateContestMonFromParty */
function contestMon(host: ScriptHost, member: PartyMember): ContestMon {
  const condition: PokemonCondition = conditionOf(member);
  return {
    species: member.dex,
    name: member.name ?? host.speciesName(member.dex),
    trainer: host.playerName,
    gfx: host.female ? "OBJ_EVENT_GFX_RIVAL_MAY_NORMAL" : "OBJ_EVENT_GFX_RIVAL_BRENDAN_NORMAL",
    moves: member.moves ?? [],
    condition: CONTEST_CATEGORIES.map((name, index) => Math.min(255, condition[name] + (member.heldItem === SCARVES[index] ? 20 : 0))),
    sheen: condition.sheen,
    pokemonId: member.id,
    look: { shiny: member.shiny ?? false, personality: member.personality ?? 0, ...(member.form ? { form: member.form } : {}) },
  };
}

export const winnerOf = (contest: Contest): number => Math.max(0, contest.standings?.indexOf(0) ?? 0);
const playerWon = (contest: Contest | undefined): contest is Contest => contest?.standings?.[PLAYER] === 0;
const inspires = (contest: Contest | undefined): boolean => playerWon(contest) && contest.rank === MASTER && totalPoints(contest)[PLAYER]! >= ARTIST_POINTS;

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
function contestWinner(host: ScriptHost, contest: Contest): ContestWinner {
  const { species, name, trainer, look } = contest.mons[winnerOf(contest)]!;
  return { species, name, trainer, category: contest.category, rank: contest.rank, caption: contest.category * PAINTING_CAPTIONS + (random16(rngOf(host)) % PAINTING_CAPTIONS), ...(look ? { look } : {}) };
}

export function saveContestWinner(host: ScriptHost, contest: Contest): void {
  const { state } = host;
  const winner = contestWinner(host, contest);
  const { caption, ...hall } = winner;
  state.contestWinners = { ...state.contestWinners, artist: winner, hall: [hall, ...(state.contestWinners?.hall ?? [])].slice(0, HALL_WINNERS) };
  const count = (stat: string) => (state.vars["SLIDEDEX_STAT_" + stat] = number(state, "SLIDEDEX_STAT_" + stat) + 1);
  count("ENTERED_CONTEST");
  if (playerWon(contest)) count("WON_CONTEST");
}

export const contestPart: EmeraldPart = {
  async command({ host, state, run }, op, args) {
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
      case "getpokenewsactive":
        // as notícias da TV (a do Blend Master, entre elas) ainda não existem
        state.vars.VAR_RESULT = 0;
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
    const member = async () => (await host.party()).find((owned) => owned.id === contest?.mons[PLAYER]?.pokemonId);
    const give = async (ribbon: string) => {
      const owned = await member();
      if (owned && !owned.ribbons?.includes(ribbon)) await host.giveRibbon?.(owned.id, ribbon);
    };
    switch (name) {
      // só os Contests com cabo usam
      case "LinkContestTryShowWirelessIndicator":
      case "LinkContestTryHideWirelessIndicator":
      case "LinkContestWaitForConnection":
      case "LoadLinkContestPlayerPalettes":
        return "next";
      case "InterviewBefore":
        // sem a TV não há entrevista: o repórter do saguão fica como se já tivesse feito a dele
        if (state.map !== "MAP_LILYCOVE_CITY_CONTEST_LOBBY") return undefined;
        state.vars.VAR_RESULT = 1;
        return "next";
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
          state.contest = startContest(category, rank, [...pickOpponents(category, rank, state.flags.includes("FLAG_SYS_GAME_CLEAR"), rng), contestMon(host, owned)], rng);
        }
        state.vars.VAR_RESULT = answer;
        return "next";
      }
      case "SetContestTrainerGfxIds":
        contest?.mons.slice(0, PLAYER).forEach((mon, index) => (state.vars["VAR_OBJ_GFX_ID_" + index] = mon.gfx));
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
        state.vars.VAR_0x8004 = PLAYER;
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
        const has = (await member())?.ribbons?.includes("artist") ?? true;
        if (!has && inspires(contest)) await give("artist");
        result(!has && inspires(contest) ? 1 : 0);
        return "next";
      }
      case "SaveMuseumContestPainting":
        if (playerWon(contest)) state.contestWinners = { ...state.contestWinners, museum: { ...state.contestWinners?.museum, [contest.category]: contestWinner(host, contest) } };
        return "next";
      case "CountPlayerMuseumPaintings":
        result(Object.keys(state.contestWinners?.museum ?? {}).length);
        return "next";
      default:
        return undefined;
    }
  },
};
