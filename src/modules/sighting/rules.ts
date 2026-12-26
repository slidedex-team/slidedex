import type { MajorStatus, PokemonInstance } from "../../domain/pokemon/types.js";
import type { TwinSpot } from "../region/twin.js";

/**
 * Aparições: de 2 a 3 vezes por dia, um Pokémon forte aparece para todo mundo de um servidor (num lugar de Kanto e, com Hoenn liberada, num de lá). Quem
 * vai até lá no jogo pode enfrentar; fugir ou perder deixa ele com o HP e o status de como a batalha acabou, para o
 * próximo. Some quando alguém captura ou derrota, ou depois de 3 horas.
 */
export interface Sighting extends TwinSpot {
  id: string;
  guildId: string;
  pokemon: PokemonInstance;
  maxHp: number;
  start: number;
  end: number;
  state: "active" | "caught" | "defeated" | "gone";
  /** quem está batalhando com ele agora (uma batalha por vez) e até quando a vez é dele */
  battler?: { userId: string; until: number };
  /** o HP que cada um tirou */
  damage: Record<string, number>;
  /** quem capturou ou derrotou */
  winner?: string;
  endedAt?: number;
}

export const SIGHTING_MS = 3 * 3_600_000;
/** O tempo de uma batalha: passou disso, a vez fica livre para outro. */
export const SIGHTING_TURN_MS = 10 * 60_000;
/** Entre o fim de uma e o começo da próxima. */
export const SIGHTING_GAP_MS: readonly [number, number] = [2 * 3_600_000, 5 * 3_600_000];
/** Aparições só começam das 10h às 22h de Brasília. */
export const SIGHTING_HOURS: readonly [number, number] = [10, 22];
const BRT_MS = 3 * 3_600_000;

/**
 * Quem pode aparecer: Pokémon fortes ou difíceis de achar, em famílias que crescem com o nível (o estágio vem do nível
 * de quem joga no servidor). Sem lendários.
 */
export const SIGHTING_POOL: readonly { stages: readonly (readonly [string, number])[]; min: number }[] = [
  { stages: [["dratini", 0], ["dragonair", 30], ["dragonite", 55]], min: 10 },
  { stages: [["larvitar", 0], ["pupitar", 30], ["tyranitar", 55]], min: 10 },
  { stages: [["bagon", 0], ["shelgon", 30], ["salamence", 50]], min: 10 },
  { stages: [["beldum", 0], ["metang", 20], ["metagross", 45]], min: 10 },
  { stages: [["eevee", 0]], min: 5 },
  { stages: [["chansey", 0]], min: 15 },
  { stages: [["kangaskhan", 0]], min: 15 },
  { stages: [["tauros", 0]], min: 15 },
  { stages: [["scyther", 0]], min: 15 },
  { stages: [["pinsir", 0]], min: 15 },
  { stages: [["heracross", 0]], min: 15 },
  { stages: [["porygon", 0]], min: 15 },
  { stages: [["lapras", 0]], min: 20 },
  { stages: [["snorlax", 0]], min: 20 },
  { stages: [["skarmory", 0]], min: 20 },
  { stages: [["absol", 0]], min: 20 },
  { stages: [["aerodactyl", 0]], min: 25 },
];

/** A espécie (pelo nome) que pode aparecer no nível dado: só as famílias que já cabem, no estágio do nível. */
export function sightingSpecies(level: number, roll: number): string {
  const fits = SIGHTING_POOL.filter((entry) => level >= entry.min);
  const entry = fits[Math.floor(roll * fits.length) % fits.length]!;
  return [...entry.stages].reverse().find(([, from]) => level >= from)![0];
}

/** O nível: a mediana do mais forte de cada um que já passou pelo lugar, mais 2, entre 8 e 70. */
export function sightingLevel(levels: number[]): number {
  if (!levels.length) return 8;
  const sorted = [...levels].sort((a, b) => a - b);
  const middle = sorted[Math.floor((sorted.length - 1) / 2)]!;
  return Math.max(8, Math.min(70, middle + 2));
}

/** Onde: um lugar com mato pelo qual alguém do servidor já passou (quanto mais gente passou, mais chance). */
export function sightingPlace(visits: Map<string, number>, roll: number): string | undefined {
  const list = [...visits.entries()].filter(([, count]) => count > 0).sort(([a], [b]) => a.localeCompare(b));
  const total = list.reduce((sum, [, count]) => sum + count, 0);
  if (!total) return undefined;
  let pick = roll * total;
  for (const [map, count] of list) {
    pick -= count;
    if (pick < 0) return map;
  }
  return list[list.length - 1]![0];
}

/** Lugares onde não aparece: a Safari Zone (a batalha é outra) e a Pokémon Tower (os Fantasmas). */
export function sightingMapAllowed(map: string): boolean {
  return !/^MAP_SAFARI_ZONE|^MAP_POKEMON_TOWER/.test(map);
}

/** A hora de Brasília de um instante. */
function brtHour(at: number): number {
  return new Date(at - BRT_MS).getUTCHours();
}

/** Quando a próxima pode começar: depois do intervalo e dentro do horário (fora dele, no dia seguinte entre 10h e 12h). */
export function nextSightingAt(after: number, roll: number, secondRoll = roll): number {
  const at = after + SIGHTING_GAP_MS[0] + Math.floor(roll * (SIGHTING_GAP_MS[1] - SIGHTING_GAP_MS[0]));
  return inSightingHours(at) ? at : nextOpening(at) + Math.floor(secondRoll * 2 * 3_600_000);
}

export function inSightingHours(at: number): boolean {
  const hour = brtHour(at);
  return hour >= SIGHTING_HOURS[0] && hour < SIGHTING_HOURS[1];
}

/** As 10h de Brasília seguintes a um instante fora do horário. */
function nextOpening(at: number): number {
  const day = Math.floor((at - BRT_MS) / 86_400_000) * 86_400_000 + BRT_MS;
  const opening = day + SIGHTING_HOURS[0] * 3_600_000;
  return opening > at ? opening : opening + 86_400_000;
}

/** A vez de batalhar: livre, ou de quem está com ela e ainda no tempo. */
export function sightingBusy(sighting: Sighting, userId: string, now: number): { userId: string } | undefined {
  const battler = sighting.battler;
  return battler && battler.userId !== userId && battler.until > now ? { userId: battler.userId } : undefined;
}

export function hpPercent(sighting: Pick<Sighting, "pokemon" | "maxHp">): number {
  const hp = sighting.pokemon.hp ?? sighting.maxHp;
  return hp <= 0 ? 0 : Math.max(1, Math.round((hp / sighting.maxHp) * 100));
}

/** Como a batalha acabou (B_OUTCOME_*): 7 capturou, 1 derrotou; o resto (fugiu, perdeu) deixa ele lá. */
export function applySightingBattle(sighting: Sighting, userId: string, outcome: number, foe: { hp: number; status: MajorStatus | null; sleepTurns?: number | null } | undefined, now: number): Sighting {
  const before = sighting.pokemon.hp ?? sighting.maxHp;
  const after = outcome === 7 ? before : outcome === 1 ? 0 : Math.max(0, Math.min(before, foe?.hp ?? before));
  const dealt = outcome === 7 ? 0 : before - after;
  const damage = dealt > 0 ? { ...sighting.damage, [userId]: (sighting.damage[userId] ?? 0) + dealt } : sighting.damage;
  const { battler: _battler, ...rest } = sighting;
  const kept = outcome === 7 || outcome === 1 || !foe?.status ? sighting.pokemon : foe;
  const pokemon = { ...sighting.pokemon, hp: after, status: kept.status, ...(kept.status === "sleep" ? { sleepTurns: kept.sleepTurns ?? null } : {}) };
  if (outcome === 7) return { ...rest, pokemon, damage, state: "caught", winner: userId, endedAt: now };
  if (outcome === 1) return { ...rest, pokemon, damage, state: "defeated", winner: userId, endedAt: now };
  return { ...rest, pokemon, damage };
}

/** O prêmio de quem ajudou (tirou HP): dinheiro pela parte do HP que tirou, no mínimo ₽300. */
export function helperRewards(sighting: Sighting): { userId: string; money: number; share: number }[] {
  const total = Object.values(sighting.damage).reduce((sum, value) => sum + value, 0);
  if (!total) return [];
  return Object.entries(sighting.damage)
    .filter(([, value]) => value > 0)
    .sort(([, a], [, b]) => b - a)
    .map(([userId, value]) => {
      const share = value / total;
      return { userId, share, money: Math.max(300, Math.round((sighting.pokemon.level * 80 * share) / 10) * 10) };
    });
}
