import { ButtonStyle } from "discord.js";
import { battleStyleOf, DOME_FINAL, domeMatch, domeName, matchOf, ROUND_MATCHES, speciesIn, statsTextOf, TRAINER_PLAYER, TREE_ORDER, TREE_ROW, tuckerMons, type DomeState } from "./dome.js";
import { renderDomeScreen, type DomeArrows, type DomeMatchCard, type DomeSide, type DomeTrainerCard, type DomeTree } from "../../hoenn-render/dome.js";
import { trainerCatalog } from "../../battle/npcBattle.js";
import { heroOf, lookSuffix } from "../../look/catalog.js";
import type { TrainerData } from "../../../domain/trainers/types.js";
import { row, selectMenu } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import { scriptText } from "../script.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { frontierState } from "./frontier.js";
import { frontierData } from "./frontierData.js";
import { TRAINER_FRONTIER_BRAIN } from "./frontierParty.js";
import { press, screenId, type EmeraldView } from "./screen.js";

export type DomePause = Extract<ScriptPause, { screen: "dome" }>;

const TITLE = "TORNEIO DE BATALHA";
const TRAINERS = 16;
const PLAYER_CLASS = "TRAINER_CLASS_RIVAL";
const BRAIN_TRAINER = "TRAINER_TUCKER";
const MAX_TOTAL_EVS = 510;
/** sBattleDomeOpponentStyleTexts, na ordem de DOME_BATTLE_STYLE_*. */
const STYLES = ["RiskDisaster", "EndureLongBattles", "VariesTactics", "ToughWinningPattern", "UsesVeryRareMove", "UsesStartlingMoves", "ConstantlyWatchesHP", "StoresAndLoosesPower", "EnfeeblesFoes", "PrefersLuckTactics", "RegalAtmosphere", "PowerfulLowPPMoves", "EnfeebleThenAttack", "BattlesWhileEnduring", "UpsetsFoesEmotionally", "StrongAndStraightforward", "AggressivelyStrongMoves", "CleverlyDodgesAttacks", "UsesUpsettingMoves", "UsesPopularMoves", "HasPowerfulComboMoves", "UsesHighProbabilityMoves", "AggressivelySpectacularMoves", "EmphasizesOffenseOverDefense", "EmphasizesDefenseOverOffense", "AttacksQuicklyStrongMoves", "UsesAddedEffectMoves", "UsesBalancedMixOfMoves"];
const STATS = ["HP", "Atk", "Def", "Speed", "SpAtk", "SpDef"];
/** sBattleDomeOpponentStatsTexts: os pares e depois cada um, primeiro os que a equipe prioriza e depois os que descuida. */
const STAT_LABELS = [...["Emphasizes", "Neglects"].flatMap((verb) => [...STATS.flatMap((first, index) => STATS.slice(index + 1).map((second) => verb + first + "And" + second)), ...STATS.map((stat) => verb + stat)]), "RaisesMonsWellBalanced"];
/** sBattleDomeWinTexts, na ordem de DOME_TEXT_*. */
const WIN_TEXTS = ["LetTheBattleBegin", "TrainerWonUsingMove", "TrainerBecameChamp", "TrainerWonByDefault", "TrainerWonOutrightByDefault", "TrainerWonNoMoves", "TrainerWonOutrightNoMoves"];
/** sBattleDomeMatchNumberTexts */
const MATCH_TEXTS = [...Array.from({ length: 8 }, (_, index) => "Round1Match" + (index + 1)), ...Array.from({ length: 4 }, (_, index) => "Round2Match" + (index + 1)), "SemifinalMatch1", "SemifinalMatch2", "FinalMatch"];

/** As fichas têm uma linha só: a quebra do texto do jogo vira espaço. */
const domeText = (session: Session, name: string): string => scriptText(session.host, "BattleDome_Text_" + name).replace(/\s*\\n\s*/g, " ");
const speciesName = (session: Session, dex: number): string => session.host.speciesName(dex).toUpperCase();

/** Os EVs, a natureza e os golpes dos três, como a ficha os lê. */
function partyOf(session: Session, dome: DomeState, id: number): { moves: string[]; evs: number[]; nature: number }[] {
  const trainer = dome.trainers[id]!.id;
  if (trainer === TRAINER_PLAYER) return dome.player ?? [];
  if (trainer === TRAINER_FRONTIER_BRAIN) return tuckerMons(session.state);
  return dome.mons[id]!.map((index) => {
    const mon = frontierData().mons[index]!;
    const bits = [0, 1, 2, 3, 4, 5].map((stat) => (mon.evs >> stat) & 1);
    const each = Math.trunc(MAX_TOTAL_EVS / bits.reduce((sum, bit) => sum + bit, 0));
    return { moves: mon.moves, nature: mon.nature, evs: bits.map((bit) => bit * each) };
  });
}

function sideOf(session: Session, dome: DomeState, id: number): DomeSide {
  const { trainers, classes } = frontierData();
  const trainer = dome.trainers[id]!.id;
  const pic = trainer === TRAINER_PLAYER ? heroOf(session.host.female) + lookSuffix(session.host.female, session.state.look) : trainer === TRAINER_FRONTIER_BRAIN ? "dome-ace-tucker" : classes[trainers[trainer]!.facilityClass]!.pic!;
  return { name: domeName(session.host, dome, id).toUpperCase(), pic, species: speciesIn(dome, id) };
}

async function trainerCard(session: Session, dome: DomeState, id: number, arrows?: DomeArrows): Promise<DomeTrainerCard> {
  const { trainers, classes } = frontierData();
  const trainer = dome.trainers[id]!.id;
  const cat = await trainerCatalog();
  const data = trainer === TRAINER_FRONTIER_BRAIN ? cat.trainer("emerald", BRAIN_TRAINER)! : ({ trainerClass: trainer === TRAINER_PLAYER ? PLAYER_CLASS : classes[trainers[trainer]!.facilityClass]!.trainerClass, className: "" } as TrainerData);
  const side = sideOf(session, dome, id);
  const party = partyOf(session, dome, id);
  return {
    ...side,
    name: (cat.className("emerald", data) + " " + side.name).trim(),
    speciesNames: side.species.map((dex) => speciesName(session, dex)),
    texts: [
      domeText(session, trainer === TRAINER_FRONTIER_BRAIN ? "PotentialDomeAceTucker" : "Potential" + (id + 1)),
      domeText(session, "Style" + STYLES[battleStyleOf(party.flatMap((mon) => mon.moves))]),
      domeText(session, STAT_LABELS[statsTextOf(party)]!),
    ],
    ...(arrows ? { arrows } : {}),
  };
}

function winText(session: Session, dome: DomeState, match: number): string {
  const { text, winner, move } = domeMatch(dome, match);
  const moveName = move ? (session.container.gameData.move(move)?.displayName ?? move) : "";
  return domeText(session, WIN_TEXTS[text]!)
    .replace("{STR_VAR_1}", winner === undefined ? "" : domeName(session.host, dome, winner))
    .replace("{STR_VAR_2}", moveName);
}

function matchCard(session: Session, dome: DomeState, match: number): DomeMatchCard {
  const { ids, round } = domeMatch(dome, match);
  return {
    title: domeText(session, MATCH_TEXTS[match]!),
    text: winText(session, dome, match),
    sides: ids.map((id) => ({ ...sideOf(session, dome, id), lost: (dome.trainers[id]!.out ?? Infinity) <= round })),
    arrows: { vertical: true, left: true, right: true },
  };
}

/** Task_ShowTourneyTree e, na chave que só mostra a rodada, o que o Task_HandleStaticTourneyTreeInput acende depois. */
function treeOf(session: Session, dome: DomeState, pause: DomePause): DomeTree {
  const { battle } = frontierState(session.state);
  const { lines } = frontierData().dome;
  const reached = (id: number, round: number) => (round >= 0 ? lines[id]![round]! : []);
  const advance = dome.trainers.map((trainer, id) => reached(id, trainer.out !== undefined ? trainer.out - 1 : pause.still ? battle - 2 : pause.previous ? battle : battle - 1));
  const winners = pause.still ? dome.trainers.map((trainer, id) => (trainer.out === undefined ? reached(id, battle - 1) : [])) : [];
  return {
    title: TITLE,
    trainers: dome.trainers.map((trainer, id) => ({ name: domeName(session.host, dome, id).toUpperCase(), row: TREE_ROW[id]!, state: trainer.id === TRAINER_PLAYER ? "player" : trainer.out === undefined ? "in" : "out" })),
    lines: [...advance, ...winners].flat(),
    ...(pause.still ? {} : { cursor: pause.cursor }),
  };
}

/** Quantas rodadas a chave deixa ver (sLastMatchCardNum). */
const lastMatch = (session: Session): number => TRAINERS + ROUND_MATCHES[Math.min(frontierState(session.state).battle, DOME_FINAL) + 1]! - 1;

/** O que a ficha aberta mostra: o treinador ou a partida (sInfoCard->pos). */
function shownIn(dome: DomeState, pause: DomePause): { trainer: number } | { match: number } {
  const { card, cursor, pos = 0 } = pause;
  if (card === "match") {
    const match = cursor - TRAINERS;
    return pos === 1 ? { match } : { trainer: domeMatch(dome, match).ids[pos ? 1 : 0]! };
  }
  const trainer = TREE_ORDER[cursor]!;
  return pos ? { match: matchOf(trainer, pos - 1) } : { trainer };
}

/** SpriteCB_HorizontalScrollArrow e SpriteCB_VerticalScrollArrow. */
function arrowsOf(session: Session, dome: DomeState, { card, cursor, pos = 0 }: DomePause): DomeArrows {
  if (card === "match") return { vertical: pos === 1, left: pos !== 0, right: pos <= 1 };
  const { out } = dome.trainers[TREE_ORDER[cursor]!]!;
  return { vertical: pos === 0, left: pos !== 0, right: pos - 1 < (out ?? frontierState(session.state).battle) };
}

export async function domeView(session: Session, pause: DomePause): Promise<EmeraldView> {
  const { dome } = frontierState(session.state);
  if (!dome) return { text: "O torneio ainda não começou.", rows: [row(press(session, "Fechar", ["close"]))] };
  const draw = async (screen: Parameters<typeof renderDomeScreen>[0], description: string) => ({ image: { png: await renderDomeScreen(screen), name: "domo.png", description } });

  if (pause.card) {
    const arrows = pause.card === "opponent" ? undefined : arrowsOf(session, dome, pause);
    const shown = shownIn(dome, pause);
    const image = "trainer" in shown ? await draw({ trainer: await trainerCard(session, dome, shown.trainer, arrows) }, "Ficha de " + domeName(session.host, dome, shown.trainer)) : await draw({ match: { ...matchCard(session, dome, shown.match), ...(arrows ? { arrows } : {}) } }, domeText(session, MATCH_TEXTS[shown.match]!));
    if (!arrows) return { ...image, rows: [row(press(session, "Fechar", ["close"], ButtonStyle.Primary))] };
    return {
      ...image,
      rows: [
        row(
          press(session, "◀", ["left"], ButtonStyle.Secondary, !arrows.left),
          press(session, "▲", ["up"], ButtonStyle.Secondary, !arrows.vertical),
          press(session, "▼", ["down"], ButtonStyle.Secondary, !arrows.vertical),
          press(session, "▶", ["right"], ButtonStyle.Secondary, !arrows.right),
          press(session, "Ver a chave", ["tree"], ButtonStyle.Primary),
        ),
      ],
    };
  }

  const tree = await draw({ tree: treeOf(session, dome, pause) }, "A chave do torneio");
  if (pause.still) return { ...tree, rows: [row(press(session, "Continuar", ["close"], ButtonStyle.Primary))] };
  const trainers = TREE_ORDER.map((id, position) => ({ label: domeName(session.host, dome, id), value: String(position), description: dome.trainers[id]!.out !== undefined ? "Fora do torneio" : dome.trainers.filter((trainer) => trainer.out === undefined).length === 1 ? "Campeão do torneio" : "Ainda no torneio" }));
  const matches = Array.from({ length: lastMatch(session) - TRAINERS + 1 }, (_, match) => ({
    label: domeText(session, MATCH_TEXTS[match]!),
    value: String(TRAINERS + match),
    description: domeMatch(dome, match).ids.map((id) => domeName(session.host, dome, id)).join(" contra "),
  }));
  return {
    ...tree,
    rows: [
      row(selectMenu(screenId(session, "sel", "trainer"), "Ver um treinador", trainers, pause.cursor < TRAINERS ? String(pause.cursor) : undefined)),
      row(selectMenu(screenId(session, "sel", "match"), "Ver uma partida", matches, pause.cursor >= TRAINERS ? String(pause.cursor) : undefined)),
      row(press(session, "Fechar", ["close"], ButtonStyle.Primary)),
    ],
  };
}

/** Task_GetInfoCardInput: para onde cada seta leva. */
function move(session: Session, dome: DomeState, pause: DomePause, verb: string): void {
  const arrows = arrowsOf(session, dome, pause);
  const [first, last] = pause.card === "match" ? [TRAINERS, lastMatch(session)] : [0, TRAINERS - 1];
  const pos = pause.pos ?? 0;
  if (verb === "up" && arrows.vertical) pause.cursor = pause.cursor === first ? last : pause.cursor - 1;
  else if (verb === "down" && arrows.vertical) pause.cursor = pause.cursor === last ? first : pause.cursor + 1;
  else if (verb === "left" && arrows.left) pause.pos = pos - 1;
  else if (verb === "right" && arrows.right) pause.pos = pos + 1;
}

export async function domeAct(session: Session, pause: DomePause, [verb]: string[], [picked]: string[]): Promise<void> {
  const { dome } = frontierState(session.state);
  if (verb === "close" || !dome) {
    await resumeScript(session.host);
    return;
  }
  if (pause.still || pause.card === "opponent") return;
  if (verb === "sel") {
    const position = Number(picked);
    if (!Number.isInteger(position) || position < 0 || position > lastMatch(session)) return;
    Object.assign(pause, position < TRAINERS ? { cursor: position, card: "trainer", pos: 0 } : { cursor: position, card: "match", pos: 1 });
  } else if (verb === "tree" && pause.card) {
    // o cursor da chave para em quem a ficha mostrava
    const shown = shownIn(dome, pause);
    pause.cursor = "trainer" in shown ? TREE_ROW[shown.trainer]! : TRAINERS + shown.match;
    delete pause.card;
    delete pause.pos;
  } else if (pause.card && verb) move(session, dome, pause, verb);
}
