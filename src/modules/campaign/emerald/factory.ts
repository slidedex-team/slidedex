import { randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { TowerMon } from "../trainerTower.js";
import { frontierData, type FacilityMon } from "./frontierData.js";
import { FRONTIER_LVL, FRONTIER_MONS_HIGH_TIER, FRONTIER_STAGES_PER_CHALLENGE, personalityFor, spreadEvs } from "./frontierParty.js";

/** A Battle Factory (battle_factory.c): os Pokémon alugados, a equipe do adversário e o que o atendente conta dela. */

/** struct RentalMon: a linha de gBattleFrontierMons, os IVs e a personalidade (de onde sai a habilidade). */
export interface Rental {
  id: number;
  ivs: number[];
  personality: number;
}

export const FACTORY_PARTY_SIZE = 3;
export const RENTALS = 6;
const UNOWN = 201;
const MAX_IV = 31;

/** sInitialRentalMonRanges: Nível 50 e Nível Livre, por desafio. */
const RANGES: readonly (readonly (readonly [number, number])[])[] = [
  [[110, 199], [162, 266], [267, 371], [372, 467], [468, 563], [564, 659], [660, 755], [372, 849]],
  [[372, 467], [468, 563], [564, 659], [660, 755], [372, 881], [372, 881], [372, 881], [372, 881]],
];

/** sFixedIVTable: [as batalhas do desafio, a última]. */
const FIXED_IVS = [[3, 6], [6, 9], [9, 12], [12, 15], [15, 18], [21, 31], [31, 31], [31, 31]] as const;

/**
 * GetFactoryMonFixedIV; undefined = IVs sorteados. No nono desafio o jogo lê depois do fim da tabela (sInitialRentalMonRanges,
 * que começa em 110): os IVs saem sorteados e, na última batalha, zerados.
 */
export function factoryIv(challenge: number, last: boolean): number | undefined {
  if (challenge === FIXED_IVS.length) return last ? 0 : undefined;
  return FIXED_IVS[Math.min(challenge, FIXED_IVS.length - 1)]![last ? 1 : 0];
}

/** GetFactoryMonId. */
function monId(rng: Rng, lvl: number, challenge: number, better = false): number {
  const [first, last] = RANGES[lvl === FRONTIER_LVL.LEVEL_50 ? 0 : 1]![Math.min(7, challenge + (better && challenge < 7 ? 1 : 0))]!;
  return first + (randomCall(rng) % (last - first + 1));
}

/** GetNumPastRentalsRank: quem já trocou muito recebe mais Pokémon da faixa seguinte. */
export const rentalRank = (swaps: number): number => (swaps < 15 ? 0 : Math.min(5, Math.floor((swaps - 15) / 7) + 1));

/** GenerateInitialRentalMons: os seis oferecidos; por causa do currSpecies, uma espécie pode sair duas vezes. */
export function initialRentals(rng: Rng, lvl: number, streak: number, swaps: number): number[] {
  const challenge = Math.floor(streak / FRONTIER_STAGES_PER_CHALLENGE);
  const rank = rentalRank(swaps);
  return drawRentals(frontierData().mons, (index) => monId(rng, lvl, challenge, index < rank));
}

/** O sorteio dos seis, igual na Factory e na Battle Tent de Slateport. */
export function drawRentals(mons: readonly FacilityMon[], draw: (index: number) => number): number[] {
  const ids: number[] = [];
  let twice = 0;
  while (ids.length < RENTALS) {
    const id = draw(ids.length);
    const { species, item } = mons[id]!;
    if (species === UNOWN) continue;
    const repeated = ids.some((other) => {
      if (other === id) return true;
      if (mons[other]!.species !== species) return false;
      if (twice) return true;
      twice = species;
      return false;
    });
    if (repeated) continue;
    if (item && ids.some((other) => mons[other]!.item === item)) {
      if (species === twice) twice = 0;
      continue;
    }
    ids.push(id);
  }
  return ids;
}

const randomIvs = (rng: Rng): number[] => {
  const [first, second] = [randomCall(rng), randomCall(rng)];
  return [first, first >> 5, first >> 10, second, second >> 5, second >> 10].map((value) => value & MAX_IV);
};

export function rental(rng: Rng, id: number, iv: number | undefined, mons: readonly FacilityMon[] = frontierData().mons): Rental {
  const { nature } = mons[id]!;
  const personality = personalityFor(rng, (value) => value % 25 === nature);
  return { id, personality, ivs: iv === undefined ? randomIvs(rng) : Array<number>(6).fill(iv) };
}

/** CreateFrontierFactorySelectableMons. */
export function rentalsFor(rng: Rng, ids: readonly number[], streak: number, swaps: number): Rental[] {
  const challenge = Math.floor(streak / FRONTIER_STAGES_PER_CHALLENGE);
  const rank = rentalRank(swaps);
  return ids.map((id, index) => rental(rng, id, factoryIv(challenge + (index < rank ? 1 : 0), false)));
}

/** GenerateOpponentMons: a equipe do próximo, sem as espécies que o jogador tem ou viu por último. */
export function opponentMons(rng: Rng, lvl: number, streak: number, rentals: readonly { id: number }[]): number[] {
  const { mons } = frontierData();
  const challenge = Math.floor(streak / FRONTIER_STAGES_PER_CHALLENGE);
  const ids: number[] = [];
  while (ids.length < FACTORY_PARTY_SIZE) {
    const id = monId(rng, lvl, challenge);
    const { species, item } = mons[id]!;
    if (species === UNOWN || rentals.some((other) => mons[other.id]!.species === species)) continue;
    if (lvl === FRONTIER_LVL.LEVEL_50 && id > FRONTIER_MONS_HIGH_TIER) continue;
    if (ids.some((other) => mons[other]!.species === species || (item && mons[other]!.item === item))) continue;
    ids.push(id);
  }
  return ids;
}

/**
 * FillFactoryFrontierTrainerParty: por um erro do jogo, os IVs seguem a sequência da Battle Tower no Nível 50 (towerStreak),
 * e não a da Factory.
 */
export function opponentRentals(rng: Rng, ids: readonly number[], towerStreak: number, battle: number): Rental[] {
  const iv = factoryIv(Math.floor(towerStreak / FRONTIER_STAGES_PER_CHALLENGE), battle >= FRONTIER_STAGES_PER_CHALLENGE - 1);
  return ids.map((id) => rental(rng, id, iv));
}

/** FillFactoryBrainParty: a equipe do Noland é sorteada na hora, com os IVs de dois desafios à frente. */
export function nolandRentals(rng: Rng, lvl: number, streak: number, rentals: readonly { id: number }[]): Rental[] {
  const { mons } = frontierData();
  const challenge = Math.floor(streak / FRONTIER_STAGES_PER_CHALLENGE);
  const iv = factoryIv(challenge + 2, false);
  const team: Rental[] = [];
  while (team.length < FACTORY_PARTY_SIZE) {
    const id = monId(rng, lvl, challenge);
    const { species, item } = mons[id]!;
    if (species === UNOWN || rentals.some((other) => other.id === id)) continue;
    if (lvl === FRONTIER_LVL.LEVEL_50 && id > FRONTIER_MONS_HIGH_TIER) continue;
    if (team.some((other) => mons[other.id]!.species === species || (item && mons[other.id]!.item === item))) continue;
    team.push(rental(rng, id, iv));
  }
  return team;
}

/** SetMonMoveAvoidReturn: com amizade 0, o Return vira Frustration. */
export function rentalMon({ id, ivs, personality }: Rental, otId: number, mons: readonly FacilityMon[] = frontierData().mons): TowerMon {
  const { species, item, moves, evs } = mons[id]!;
  return { species, heldItem: item, moves: moves.map((move) => (move === "return" ? "frustration" : move)), evs: spreadEvs(evs), ivs, abilityNum: personality & 1, personality, otId, nickname: "", friendship: 0 };
}

/** TYPE_*, na ordem do jogo (o 9 é o ???). */
const TYPES = ["normal", "fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel", "mystery", "fire", "water", "grass", "electric", "psychic", "ice", "dragon", "dark"];

/** GetOpponentMostCommonMonType: NUMBER_OF_MON_TYPES se dois tipos empatam. */
export function commonType(ids: readonly number[], typesOf: (species: number) => readonly string[]): number {
  const counts = TYPES.map(() => 0);
  for (const id of ids) for (const type of new Set(typesOf(frontierData().mons[id]!.species))) counts[TYPES.indexOf(type)]!++;
  let first = 0;
  let second = 0;
  for (let type = 1; type < TYPES.length; type++) {
    if (counts[first]! < counts[type]!) first = type;
    else if (counts[first] === counts[type]) second = type;
  }
  if (!counts[first]) return TYPES.length;
  return counts[first]! > counts[second]! || first === second ? first : TYPES.length;
}

/** sMoveStyles e sRequiredMoveCounts, de FACTORY_STYLE_PREPARATION a FACTORY_STYLE_WEATHER. */
const STYLES: readonly { needs: number; moves: string }[] = [
  { needs: 3, moves: "swords-dance growth meditate agility double-team harden minimize withdraw defense-curl barrier focus-energy amnesia acid-armor sharpen conversion conversion-2 belly-drum psych-up charge snatch tail-glow cosmic-power iron-defense howl bulk-up calm-mind dragon-dance" },
  { needs: 3, moves: "sing supersonic disable leech-seed poison-powder stun-spore sleep-powder thunder-wave toxic hypnosis confuse-ray glare poison-gas lovely-kiss spore spider-web sweet-kiss spikes swagger mean-look attract encore torment flatter will-o-wisp taunt yawn imprison snatch teeter-dance grass-whistle block" },
  { needs: 3, moves: "mist recover light-screen haze reflect soft-boiled rest protect detect endure milk-drink heal-bell safeguard baton-pass morning-sun synthesis moonlight swallow wish ingrain magic-coat recycle refresh mud-sport slack-off aromatherapy water-sport" },
  { needs: 2, moves: "guillotine horn-drill double-edge hyper-beam counter fissure bide self-destruct sky-attack explosion flail reversal destiny-bond perish-song pain-split mirror-coat memento grudge facade focus-punch blast-burn hydro-cannon overheat frenzy-plant psycho-boost volt-tackle" },
  { needs: 2, moves: "sand-attack tail-whip leer growl string-shot screech smokescreen kinesis flash cotton-spore spite scary-face charm knock-off sweet-scent feather-dance fake-tears metal-sound tickle" },
  { needs: 2, moves: "mimic metronome mirror-move transform substitute sketch curse present follow-me trick role-play assist skill-swap camouflage" },
  { needs: 2, moves: "sandstorm rain-dance sunny-day hail weather-ball" },
];
const STYLE_OF = new Map([...STYLES].reverse().flatMap(({ moves }, index) => moves.split(" ").map((move) => [move, STYLES.length - index] as const)));

/** GetOpponentBattleStyle: o último estilo com golpes bastantes; com três ou mais, FACTORY_NUM_STYLES. */
export function battleStyle(ids: readonly number[]): number {
  const points = Array<number>(STYLES.length + 1).fill(0);
  for (const id of ids) for (const move of frontierData().mons[id]!.moves) points[STYLE_OF.get(move) ?? 0]!++;
  const styles = STYLES.flatMap(({ needs }, index) => (points[index + 1]! >= needs ? [index + 1] : []));
  return styles.length > 2 ? STYLES.length + 1 : (styles.at(-1) ?? 0);
}

/** GetAiScriptsInBattleFactory: nos primeiros desafios o adversário joga sem pensar. */
export function factoryAi(streak: number, brain: boolean): string[] {
  const challenge = Math.floor(streak / FRONTIER_STAGES_PER_CHALLENGE);
  if (brain || challenge >= 4) return ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"];
  return challenge < 2 ? [] : ["AI_SCRIPT_CHECK_BAD_MOVE"];
}

/** Select_HandleMonSelectionChange: escolhe ou desfaz (as posições dos escolhidos, na ordem). */
export function toggleRental(chosen: readonly number[], position: number): number[] {
  return chosen.includes(position) ? chosen.filter((other) => other !== position) : [...chosen, position];
}

/** Select_AreSpeciesValid. */
export const sameSpecies = (mons: readonly FacilityMon[], rentals: readonly Rental[], positions: readonly number[], position: number): boolean =>
  positions.some((other) => other !== position && mons[rentals[other]!.id]!.species === mons[rentals[position]!.id]!.species);
