import type { BattleReport } from "../../../domain/battle/results.js";
import { getVar, hasFlag, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { random16, chance } from "./random.js";
import { countDaily, countStat, gameStat, normalSlot, pokeNewsActive, putRecordMixShow, putShow, recordMixSlot, replaceOldShow, tryRandomNews, tryRandomOutbreak, tvOf } from "./tv.js";
import { POKENEWS_SLATEPORT } from "./tvData.js";

/** O que o treinador faz e vira programa de TV (os TryPut*OnAir de tv.c que o jogo chama fora dos scripts). */

type Player = Pick<ScriptHost, "state" | "playerName" | "trainerId">;

const itemConstant = (item: string) => "ITEM_" + item.toUpperCase().replace(/-/g, "_");
const CAUGHT = 7;

/** HandleEndTurn_FinishBattle: a batalha que acabou vai para a TV. */
export function televiseBattle(host: ScriptHost, report: BattleReport, outcome: number, caught?: number): void {
  const { state } = host;
  const tv = tvOf(state);
  tv.battle = { ...report, outcome };
  delete tv.today;
  if (report.offAir) {
    // CB2_EndSafariBattle
    if (tv.safari) {
      tv.safari.pokeblocks += report.pokeblocks ?? 0;
      if (outcome === CAUGHT) tv.safari.caught++;
    }
    return;
  }
  const { seminar } = report;
  if (seminar) putRecordMixShow(host, "BATTLE_SEMINAR", () => seminar);
  const [species] = report.mons;
  const place = { map: state.map };
  // TryPutPokemonTodayOnAir
  tryRandomNews(host);
  tryRandomOutbreak(host);
  if (caught === undefined) {
    if (chance(host, 1) && report.balls > 2 && (outcome === 6 || outcome === 1)) putRecordMixShow(host, "POKEMON_TODAY_FAILED", () => ({ species, foeSpecies: report.foe, balls: Math.min(255, report.balls), outcome, ...place }));
  } else {
    const draft = tv.draft?.kind === "WORLD_OF_MASTERS" ? tv.draft : { kind: "WORLD_OF_MASTERS" as const, steps: gameStat(state, "STEPS"), caught: 0 };
    tv.draft = { ...draft, caught: Math.min(0xffff, draft.caught + 1), caughtSpecies: report.foe, species, ...place };
    chance(host, 1);
    // no jogo o apelido vem antes do fim da batalha; aqui a janela dele abre depois (televiseNickname)
    if (report.balls || report.master) tv.today = { id: caught, species: report.foe, balls: report.master ? 1 : Math.min(255, report.balls), ball: report.master ? "ITEM_MASTER_BALL" : itemConstant(report.ball ?? "poke-ball") };
  }
  if (report.shiny) breakingNews(host, report, outcome);
}

/** TryPutBreakingNewsOnAir: um Pokémon shiny apareceu. */
function breakingNews(host: ScriptHost, report: BattleReport, outcome: number): void {
  const result: 0 | 1 | 2 | 3 | undefined = outcome === CAUGHT ? 0 : outcome === 1 ? 1 : [4, 5, 8].includes(outcome) ? 2 : [6, 10].includes(outcome) ? 3 : undefined;
  if (result === undefined) return;
  putRecordMixShow(host, "BREAKING_NEWS", () => ({
    map: host.state.map,
    species: report.mons[0],
    foeSpecies: report.foe,
    outcome: result,
    ...(result === 0 ? { ball: report.master ? "ITEM_MASTER_BALL" : itemConstant(report.ball ?? "poke-ball"), balls: report.balls + (report.master ? 1 : 0) } : {}),
    ...(result === 1 && report.move ? { move: report.move } : {}),
  }));
}

/** O Pokémon capturado ganhou um apelido diferente do nome da espécie: Pokémon Today. */
export function televiseNickname(host: ScriptHost, pokemonId: number, nickname: string | undefined): void {
  const tv = tvOf(host.state);
  const { today } = tv;
  delete tv.today;
  if (!today || today.id !== pokemonId || !nickname || nickname.toUpperCase() === host.speciesName(today.species).toUpperCase()) return;
  putRecordMixShow(host, "POKEMON_TODAY_CAUGHT", () => ({ species: today.species, nickname, balls: today.balls, ball: today.ball }));
}

/** RecordFishingAttemptForTV: uma sequência de mais de 4 fisgadas (ou de linhadas vazias) que acaba. */
export function televiseFishing(host: ScriptHost, species: number | undefined): void {
  const tv = tvOf(host.state);
  const angler = (tv.angler ??= { bites: 0, fails: 0, species: 0 });
  if (species) angler.species = species;
  if ((species ? angler.fails : angler.bites) > 4) putRecordMixShow(host, "FISHING_ADVICE", () => ({ ...angler }));
  if (species) Object.assign(angler, { fails: 0, bites: Math.min(255, angler.bites + 1) });
  else Object.assign(angler, { bites: 0, fails: Math.min(255, angler.fails + 1) });
}

/** SMARTSHOPPER_NUM_ITEMS */
const PURCHASES = 3;

/** Os incrementgamestat dos scripts de batalha; a captura com a Safari Ball não conta (BattleScript_SuccessBallThrow). */
export function countBattleStats(state: CampaignState, { report, caught, safariBalls }: Pick<NonNullable<CampaignState["battleResult"]>, "report" | "caught" | "safariBalls">): void {
  countStat(state, "USED_SPLASH", report?.splashes ?? 0);
  countStat(state, "USED_STRUGGLE", report?.struggles ?? 0);
  if (caught !== undefined && safariBalls === undefined) countStat(state, "POKEMON_CAPTURES");
}

/** RecordItemPurchase e o GAME_STAT_SHOPPED do BuyMenuSubtractMoney */
export function recordPurchase(state: CampaignState, item: string, quantity: number, price: number): void {
  countStat(state, "SHOPPED");
  const tv = tvOf(state);
  const purchases = (tv.purchases ??= []);
  const same = purchases.find((entry) => entry.item === itemConstant(item));
  if (same) same.quantity = Math.min(255, same.quantity + quantity);
  else if (purchases.length < PURCHASES) purchases.push({ item: itemConstant(item), quantity, price });
}

const NO_SHOPPER = new Set(["MAP_TRAINER_HILL_ENTRANCE", "MAP_BATTLE_FRONTIER_MART"]);

/** TryPutSmartShopperOnAir: quem sai da loja com 20 ou mais de um item só. */
export function televiseShopping(host: ScriptHost): void {
  const tv = tvOf(host.state);
  const purchases = tv.purchases ?? [];
  delete tv.purchases;
  if (NO_SHOPPER.has(host.state.map) || !chance(host, 3)) return;
  const items = [...purchases].sort((a, b) => b.quantity - a.quantity);
  if ((items[0]?.quantity ?? 0) >= 20) putRecordMixShow(host, "SMART_SHOPPER", () => ({ map: host.state.map, items, sale: onSale(host) }));
}

/** GetItemPrice(itemId) >> IsPokeNewsActive(POKENEWS_SLATEPORT) */
export const onSale = (host: Pick<ScriptHost, "state">): boolean => Boolean(host.state.region) && pokeNewsActive(host, POKENEWS_SLATEPORT);
export const martPrice = (host: Pick<ScriptHost, "state">, price: number): number => price >> (onSale(host) ? 1 : 0);

/** EnterSafariMode e ExitSafariMode (TryPutSafariFanClubOnAir) */
export function enterSafari(state: CampaignState): void {
  tvOf(state).safari = { caught: 0, pokeblocks: 0 };
  countStat(state, "ENTERED_SAFARI_ZONE");
}
export function leaveSafari(host: Player): void {
  const tv = tvOf(host.state);
  const { safari } = tv;
  delete tv.safari;
  if (safari) putRecordMixShow(host, "SAFARI_FAN_CLUB", () => safari);
}

/** AlertTVThatPlayerPlayedSlotMachine e AlertTVThatPlayerPlayedRoulette: as fichas de quando o jogador sentou. */
export function startGambling(state: CampaignState, game: "slots" | "roulette", coins: number): void {
  tvOf(state).gamer = { game, coins };
}

/** IncrementDailySlotsUses e IncrementDailyRouletteUses */
export const countGamble = (state: CampaignState, game: "slots" | "roulette"): void => countDaily(state, game === "slots" ? "SLOTS" : "ROULETTE");

/** TryPutFindThatGamerOnAir: levantou com muito mais (200 ou 50) ou muito menos (100 ou 50) fichas do que tinha. */
export function stopGambling(host: Player, coins: number): void {
  const tv = tvOf(host.state);
  const { gamer } = tv;
  delete tv.gamer;
  if (!gamer) return;
  const change = coins - gamer.coins;
  const [won, lost] = gamer.game === "slots" ? [200, 100] : [50, 50];
  if (change < won && change > -lost) return;
  putRecordMixShow(host, "FIND_THAT_GAMER", () => ({ game: gamer.game, won: change > 0, coins: Math.abs(change) }));
}

const SYMBOLS = ["TOWER", "DOME", "PALACE", "ARENA", "FACTORY", "PIKE", "PYRAMID"];

/** TryPutTodaysRivalTrainerOnAir: cada vez que o jogo é aberto, o programa do treinador é refeito. */
export async function televiseRival(host: ScriptHost): Promise<void> {
  const { state } = host;
  const dex = await host.pokedex();
  const symbols = (kind: string) => SYMBOLS.filter((name) => hasFlag(state, "FLAG_SYS_" + name + "_" + kind)).length;
  putRecordMixShow(host, "TODAYS_RIVAL_TRAINER", () => ({
    map: state.map,
    badges: Array.from({ length: 8 }, (_, index) => "FLAG_BADGE0" + (index + 1) + "_GET").filter((flag) => hasFlag(state, flag)).length,
    dex: hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? (dex.nationalCaught ?? dex.caught) : dex.caught,
    silver: symbols("SILVER"),
    gold: symbols("GOLD"),
    battlePoints: Number(getVar(state, "SLIDEDEX_BATTLE_POINTS")) || 0,
  }), true);
}

/** Put3CheersForPokeblocksOnTheAir: quem ficou em primeiro (ou em último) no Berry Blender com outros treinadores. */
export function televiseBlend(host: Player, worst: string, flavor: number, sheen: number): boolean {
  const tv = tvOf(host.state);
  if (normalSlot(tv) === undefined || !replaceOldShow(host.state, "3_CHEERS_FOR_POKEBLOCKS")) return false;
  putShow(host, tv.slot!, "3_CHEERS_FOR_POKEBLOCKS", { worst, flavor, sheen }, true);
  return true;
}

/** TryPutSpotTheCutiesOnAir: ribbon é o nome da fita (CHAMPION, COOL, BEAUTY, CUTE, SMART, TOUGH, WINNING, VICTORY, ARTIST ou EFFORT). */
export const televiseRibbon = (host: Player, nickname: string, ribbons: number, ribbon: string): boolean => putRecordMixShow(host, "CUTIES", () => ({ nickname, ribbons, ribbon }));

/** TryPutSecretBaseVisitOnAir: a base que acabou de ganhar uma decoração (DECOR_*) e a equipe que mora nela. */
export async function televiseBase(host: ScriptHost, decorations: readonly string[]): Promise<void> {
  const party = (await host.party()).filter((member) => !member.egg);
  if (!party.length || recordMixSlot(tvOf(host.state)) === undefined) return;
  const unique = [...new Set(decorations)];
  if (unique.length > 1) {
    for (let swap = 0; swap < unique.length ** 2; swap++) {
      const a = random16(host) % unique.length;
      const b = random16(host) % unique.length;
      [unique[a], unique[b]] = [unique[b]!, unique[a]!];
    }
  }
  const moves = party.map((member) => (member.moves?.length ? member.moves[random16(host) % member.moves.length]! : ""));
  const chosen = random16(host) % party.length;
  putRecordMixShow(host, "SECRET_BASE_VISIT", () => ({
    decorations: unique.slice(0, 4),
    level: Math.floor(party.reduce((sum, member) => sum + member.level, 0) / party.length),
    species: party[chosen]!.dex,
    move: moves[chosen]!,
  }), true);
}

/** TryPutSecretBaseSecretsOnAir: o que o jogador andou fazendo na base de outro treinador, na hora em que sai dela. */
export function televiseBaseSecrets(host: Player, owner: string): void {
  const read = (name: string) => Number(getVar(host.state, "VAR_SECRET_BASE_" + name)) || 0;
  const item = getVar(host.state, "VAR_SECRET_BASE_LAST_ITEM_USED");
  putRecordMixShow(host, "SECRET_BASE_SECRETS", () => ({ owner, steps: read("STEP_COUNTER"), ...(item ? { item: String(item) } : {}), flags: (read("LOW_TV_FLAGS") + read("HIGH_TV_FLAGS") * 0x10000) >>> 0 }));
}
