import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import type { CampaignState, FameCheckerEntry } from "./state.js";

/** As 16 pessoas na ordem de include/constants/fame_checker.h (FAMECHECKER_OAK = 0 ... FAMECHECKER_GIOVANNI = 15). */
export const FAME_CHECKER_PERSONS = ["ProfOak", "Daisy", "Brock", "Misty", "LtSurge", "Erika", "Koga", "Sabrina", "Blaine", "Lorelei", "Bruno", "Agatha", "Lance", "Bill", "MrFuji", "Giovanni"] as const;
export type FameCheckerPersonKey = (typeof FAME_CHECKER_PERSONS)[number];
export const FAME_CHECKER_ITEM = "fame-checker";
const FACTS = 6;
const GIOVANNI = 15;

export interface FameCheckerFact {
  question: string;
  text: string;
  location: string;
  object: string;
  /** OBJ_EVENT_GFX_* do ícone (sFameCheckerArrayNpcGraphicsIds). */
  icon: string;
}

export interface FameCheckerPerson {
  index: number;
  key: FameCheckerPersonKey;
  name: string;
  /** "De: ... Para: {PLAYER}", que aparece quando os 6 fatos foram descobertos. */
  quote: string;
  facts: FameCheckerFact[];
}

interface Generated {
  key: FameCheckerPersonKey;
  name: string;
  quote: string;
  facts: { question: string; text: string; location: string; object: string; icon: string }[];
}

type Translations = Record<string, { en: string; pt: string }>;

let cache: FameCheckerPerson[] | undefined;

/** data/generated/fame-checker.json com o texto de data/translations/pt-BR/fame-checker.json (o inglês se faltar). */
export function fameCheckerPersons(): FameCheckerPerson[] {
  if (cache) return cache;
  const generated = JSON.parse(readFileSync(path.join(paths.generatedData, "fame-checker.json"), "utf8")) as Generated[];
  const pt = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "fame-checker.json"), "utf8")) as Translations;
  const tr = (key: string, en: string) => (pt[key]?.en === en && pt[key]?.pt ? pt[key]!.pt : en);
  cache = generated.map((person, index) => ({
    index,
    key: person.key,
    name: tr(person.key + ".name", person.name),
    quote: tr(person.key + ".quote", person.quote),
    facts: person.facts.map((fact, i) => ({
      question: tr(person.key + "." + i + ".question", fact.question),
      text: tr(person.key + "." + i + ".text", fact.text),
      location: tr("location." + fact.location, fact.location),
      object: tr("object." + fact.object, fact.object),
      icon: fact.icon,
    })),
  }));
  return cache;
}

/** ResetFameChecker: todo mundo fora da lista, menos o Prof. Oak, que já começa colorido. */
export function fameCheckerOf(state: CampaignState): FameCheckerEntry[] {
  const saved = state.fameChecker ?? [];
  return FAME_CHECKER_PERSONS.map((_, index) => saved[index] ?? { pick: index === 0 ? 2 : 0, facts: 0 });
}

export function fameCheckerPersonIndex(constant: string): number | undefined {
  const index = ["OAK", "DAISY", "BROCK", "MISTY", "LTSURGE", "ERIKA", "KOGA", "SABRINA", "BLAINE", "LORELEI", "BRUNO", "AGATHA", "LANCE", "BILL", "MRFUJI", "GIOVANNI"].indexOf(constant.replace(/^FAMECHECKER_/, ""));
  return index >= 0 ? index : Number.isInteger(Number(constant)) && Number(constant) >= 0 && Number(constant) < FAME_CHECKER_PERSONS.length ? Number(constant) : undefined;
}

const PICK_STATES: Record<string, 0 | 1 | 2> = { FCPICKSTATE_NO_DRAW: 0, FCPICKSTATE_SILHOUETTE: 1, FCPICKSTATE_COLORED: 2 };

/** UpdatePickStateFromSpecialVar8005: NO_DRAW não muda nada e a sombra não apaga quem já está colorido. */
export function setFameCheckerPick(state: CampaignState, person: number, pick: string | number): void {
  const value = typeof pick === "number" ? pick : (PICK_STATES[pick] ?? Number(pick));
  if (person < 0 || person >= FAME_CHECKER_PERSONS.length || !(value >= 0 && value < 3)) return;
  const entries = fameCheckerOf(state);
  const entry = entries[person]!;
  if (value === 0 || (value === 1 && entry.pick === 2)) return;
  entry.pick = value as 0 | 1 | 2;
  state.fameChecker = entries;
}

/** SetFlavorTextFlagFromSpecialVars: liga o fato e põe a pessoa na lista (ao menos como sombra). */
export function unlockFameCheckerFact(state: CampaignState, person: number, fact: number): boolean {
  if (person < 0 || person >= FAME_CHECKER_PERSONS.length || !(fact >= 0 && fact < FACTS)) return false;
  const entries = fameCheckerOf(state);
  const entry = entries[person]!;
  const fresh = !(entry.facts & (1 << fact));
  entry.facts |= 1 << fact;
  state.fameChecker = entries;
  setFameCheckerPick(state, person, 1);
  return fresh;
}

export function hasFameCheckerFact(entry: FameCheckerEntry, fact: number): boolean {
  return Boolean(entry.facts & (1 << fact));
}

/** HasUnlockedAllFlavorTextsForCurrentPerson. */
export function knowsEverything(entry: FameCheckerEntry): boolean {
  return (entry.facts & 0x3f) === 0x3f;
}

/**
 * FC_PopulateListMenu: quem não está como NO_DRAW, na ordem das constantes; depois de vencer o Giovanni no Ginásio de
 * Viridian (AdjustGiovanniIndexIfBeatenInGym), ele passa para logo depois do Blaine, antes da Elite dos Quatro.
 */
export function fameCheckerList(state: CampaignState, giovanniBeaten: boolean): number[] {
  const entries = fameCheckerOf(state);
  const order = FAME_CHECKER_PERSONS.map((_, i) => (giovanniBeaten ? (i === 9 ? GIOVANNI : i > 9 ? i - 1 : i) : i));
  return order.filter((index) => entries[index]!.pick !== 0);
}
