import { cryptoRng } from "../../../domain/pokemon/rng.js";
import { HOENN_ROAMER_LEVEL, initRoamer } from "../roamer.js";
import { getVar, pushScriptText, scriptText, scriptValue, setFlag, type Outcome } from "../script.js";
import type { CampaignState } from "../state.js";
import { editionDetails } from "../editionDetails.js";
import type { EmeraldContext, EmeraldPart } from "./parts.js";
import { gabbyOf, gameStat, newsOnAir, notAnotherOutbreak, otherSeenSpecies, playersHouseNews, pokeNewsActive, putRecordMixShow, randomActiveShow, setTelevisions, tvOf } from "./tv.js";
import { random16 } from "./random.js";
import { placeName, POKENEWS, TV_OFF, TV_ON } from "./tvData.js";
import { enterSafari, leaveSafari, startGambling } from "./tvEvents.js";
import { showStep } from "./tvShows.js";

/** Os comandos e specials da TV: assistir (EventScript_TV), as notícias, a Gabby e o Ty e o que põe um programa no ar. */

/** outbreakDaysLeft */
const OUTBREAK_DAYS = 2;

/** DoTVShow: uma fala do programa em VAR_0x8004; VAR_RESULT = TRUE na última. */
async function doShow({ host, state, collectText }: EmeraldContext): Promise<void> {
  const tv = tvOf(state);
  const show = tv.shows[Number(getVar(state, "VAR_0x8004"))];
  if (!show) {
    state.vars.VAR_RESULT = 1;
    return;
  }
  const seen = (await host.seenSpecies?.()) ?? new Set<number>();
  const { text, next } = showStep(show, tv.step ?? 0, {
    host,
    species: (dex) => host.speciesName(dex),
    move: (id) => host.moveName?.(id) ?? id,
    item: (id) => host.itemName(id),
    random: (n) => random16(host) % n,
    otherSeen: (excluded) => otherSeenSpecies(host, seen, excluded),
  });
  tv.step = next === "done" ? 0 : next;
  state.vars.VAR_RESULT = next === "done" ? 1 : 0;
  if (next === "done") {
    show.active = false;
    // StartMassOutbreak
    if (show.kind === "MASS_OUTBREAK") tv.outbreak = { species: show.species, map: show.map, level: show.level, moves: show.moves, days: OUTBREAK_DAYS };
  }
  if (collectText) pushScriptText(host, text);
}

/** DoPokeNews: a contagem regressiva de um evento ou o aviso de que ele é hoje. */
function doNews({ host, state, collectText }: EmeraldContext): void {
  const news = newsOnAir(state);
  state.vars.VAR_RESULT = news ? 1 : 0;
  if (!news) return;
  const today = news.days === 0;
  // a contagem só volta ao ar no dia seguinte (UpdatePokeNewsCountdown)
  news.state = today ? "active" : "inactive";
  if (!today) state.strVars.STR_VAR_1 = String(news.days);
  const which = !today ? "Upcoming" : (host.localTime?.().hours ?? 12) < 20 ? "Ongoing" : "Ending";
  if (collectText) pushScriptText(host, scriptText(host, "gPokeNewsText" + POKENEWS[news.kind] + "_" + which));
}

/** GabbyAndTyGetBattleNum: depois da sexta batalha eles só giram entre as três rotas. */
const gabbyBattle = (state: CampaignState): number => {
  const battles = tvOf(state).gabby?.battles ?? 0;
  return battles > 5 ? (battles % 3) + 6 : battles;
};
const GABBY_AND_TY = ["", "ROUTE111_1", "ROUTE118_1", "ROUTE120_1", "ROUTE111_2", "ROUTE118_2", "ROUTE120_2", "ROUTE111_3", "ROUTE118_3"];

function beforeGabbyInterview(state: CampaignState): void {
  const gabby = gabbyOf(state);
  const battle = tvOf(state).battle;
  gabby.battles = Math.min(255, gabby.battles + 1);
  [gabby.mon1, gabby.mon2] = battle?.mons ?? [0, 0];
  if (battle?.move) gabby.move = battle.move;
  else delete gabby.move;
  gabby.damaged = battle?.damaged ?? false;
  gabby.lostMon = Boolean(battle?.faints);
  gabby.healed = Boolean(battle?.heals);
  gabby.threwBall ||= Boolean(battle?.balls || battle?.master);
  gabby.onAir = false;
  if (!gabby.move) setFlag(state, "FLAG_TEMP_SKIP_GABBY_INTERVIEW");
}

/** DoTVShowInSearchOfTrainers: o programa da Gabby e do Ty sobre a última entrevista. */
function doGabbyShow({ host, state, collectText }: EmeraldContext): void {
  const tv = tvOf(state);
  const gabby = gabbyOf(state);
  const step = tv.step ?? 0;
  state.vars.VAR_RESULT = 0;
  if (step === 0) {
    state.strVars.STR_VAR_1 = gabby.map ? placeName(host.world, gabby.map) : "";
    tv.step = gabby.battles > 1 ? 1 : 2;
  } else if (step === 1) tv.step = 2;
  else if (step === 2) tv.step = !gabby.damaged ? 4 : gabby.threwBall ? 5 : gabby.healed ? 6 : gabby.lostMon ? 7 : 3;
  else if (step === 8) {
    Object.assign(state.strVars, { STR_VAR_1: gabby.quote ?? "", STR_VAR_2: host.speciesName(gabby.mon1), STR_VAR_3: host.speciesName(gabby.mon2) });
    state.vars.VAR_RESULT = 1;
    tv.step = 0;
    gabby.onAir = false;
  } else {
    if (step === 3) Object.assign(state.strVars, { STR_VAR_1: host.speciesName(gabby.mon1), STR_VAR_2: gabby.move ? (host.moveName?.(gabby.move) ?? gabby.move) : "", STR_VAR_3: host.speciesName(gabby.mon2) });
    tv.step = 8;
  }
  if (collectText) pushScriptText(host, scriptText(host, "gTVInSearchOfTrainersText0" + step));
}

export const TV_PART: EmeraldPart = {
  async command({ host, state }, op, args): Promise<Outcome | undefined> {
    if (op === "playslotmachine") startGambling(state, "slots", Number(state.vars.SLIDEDEX_COINS ?? 0));
    if (op !== "getpokenewsactive") return undefined;
    state.vars.VAR_RESULT = pokeNewsActive(host, Number(scriptValue(host, args[0]))) ? 1 : 0;
    return "next";
  },
  async special(context, name, result): Promise<Outcome | undefined> {
    const { host, state } = context;
    const tv = tvOf(state);
    switch (name) {
      case "ResetTVShowState":
        tv.step = 0;
        return "next";
      case "CheckForPlayersHouseNews":
        result(playersHouseNews(host));
        return "next";
      case "TurnOnTVScreen":
      case "TurnOffTVScreen":
        setTelevisions(host, name === "TurnOnTVScreen" ? TV_ON : TV_OFF);
        return "next";
      case "IsGabbyAndTyShowOnTheAir":
        result(tv.gabby?.onAir ? 1 : 0);
        return "next";
      case "GetRandomActiveShowIdx":
        result(randomActiveShow(host) ?? 255);
        return "next";
      case "GetNextActiveShowIfMassOutbreak":
        result(notAnotherOutbreak(state, Number(getVar(state, "VAR_0x8004"))) ?? 255);
        return "next";
      case "GetSelectedTVShow":
        result(tv.shows[Number(getVar(state, "VAR_0x8004"))] ? 1 : 0);
        return "next";
      case "DoTVShow":
        await doShow(context);
        return "next";
      case "DoPokeNews":
        doNews(context);
        return "next";
      case "DoTVShowInSearchOfTrainers":
        doGabbyShow(context);
        return "next";
      case "GabbyAndTyBeforeInterview":
        beforeGabbyInterview(state);
        return "next";
      case "GabbyAndTyAfterInterview": {
        const gabby = gabbyOf(state);
        const { damaged, lostMon, healed, threwBall } = gabby;
        Object.assign(gabby, { last: { damaged, lostMon, healed, threwBall }, onAir: true, map: state.map });
        state.vars.SLIDEDEX_STAT_GOT_INTERVIEWED = gameStat(state, "GOT_INTERVIEWED") + 1;
        return "next";
      }
      case "GabbyAndTyGetBattleNum":
        result(gabbyBattle(state));
        return "next";
      case "GabbyAndTyGetLastQuote": {
        const gabby = gabbyOf(state);
        if (gabby.quote) state.strVars.STR_VAR_1 = gabby.quote;
        result(gabby.quote ? 1 : 0);
        delete gabby.quote;
        return "next";
      }
      case "GabbyAndTyGetLastBattleTrivia": {
        const last = tv.gabby?.last;
        result(!last?.damaged ? 1 : last.threwBall ? 2 : last.healed ? 3 : last.lostMon ? 4 : 0);
        return "next";
      }
      case "GetGabbyAndTyLocalIds": {
        const [route, party] = (GABBY_AND_TY[gabbyBattle(state)] ?? "").split("_");
        if (route) Object.assign(state.vars, { VAR_0x8004: "LOCALID_" + route + "_GABBY_" + party, VAR_0x8005: "LOCALID_" + route + "_TY_" + party });
        return "next";
      }
      case "InitRoamer": {
        // MULTI_TV_LATI: vermelho (0) é a Latias e azul (1), o Latios. Em Ruby e Sapphire é a versão que decide (ROAMER_SPECIES)
        const own = editionDetails(host.world.edition)?.roamer;
        if (own) {
          state.vars.VAR_ROAMER_POKEMON = Number(own === "SPECIES_LATIOS");
          result(state.vars.VAR_ROAMER_POKEMON);
        }
        const species = host.speciesDex(own ?? (Number(getVar(state, "VAR_0x8004")) ? "SPECIES_LATIOS" : "SPECIES_LATIAS"));
        const pokemon = species ? host.createMon?.(species, HOENN_ROAMER_LEVEL) : undefined;
        if (pokemon) initRoamer(state, pokemon, host.rng ?? cryptoRng);
        return "next";
      }
      // o resto é igual ao do FireRed
      case "EnterSafariMode":
        enterSafari(state);
        return undefined;
      case "ExitSafariMode":
        leaveSafari(host);
        return undefined;
      case "TryPutTreasureInvestigatorsOnAir":
        putRecordMixShow(host, "TREASURE_INVESTIGATORS", () => ({ item: String(getVar(state, "VAR_0x8005")), map: state.map }));
        return "next";
      case "TryPutLotteryWinnerReportOnAir":
        putRecordMixShow(host, "LOTTO_WINNER", () => ({ prize: 4 - Number(getVar(state, "VAR_0x8004")), item: String(getVar(state, "VAR_0x8005")) }));
        return "next";
      default:
        return undefined;
    }
  },
};
