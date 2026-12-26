import type { RaidFoe } from "../../domain/battle/index.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { TwinSpot } from "../region/twin.js";

/** Quem já entrou na raid. */
export interface RaidFighter {
  /** o HP que tirou do chefe, somando todas as batalhas dele nesta raid */
  damage: number;
  /** está na batalha agora */
  inside: boolean;
  /** quando entrou ou jogou o último turno */
  at: number;
  /** o HP total do chefe no fim do último turno dele (para contar o que os outros fizeram) */
  seen: number;
  /** ids dos Pokémon que lutaram nas batalhas que já acabaram */
  party: number[];
  /** a batalha que estava aberta quando a raid acabou já foi encerrada (com a EXP, se ganhou) */
  paid?: boolean;
}

/**
 * Raid: duas vezes por dia um chefe forte aparece para todo mundo de um servidor (num lugar de Kanto e, com Hoenn liberada, num de lá). Quem está lá entra e
 * batalha ao mesmo tempo que os outros, cada um na sua batalha, e todos tiram o mesmo HP. Só dá EXP: não dá para capturar.
 */
export interface Raid extends TwinSpot {
  id: string;
  guildId: string;
  /** o horário da agenda (ou "dono", a que o dono do bot começou) */
  slot: string;
  /** o chefe, com o HP da barra de agora e o status */
  pokemon: PokemonInstance;
  /** o HP de uma barra (o HP normal dele) */
  maxHp: number;
  /** barras cheias que ainda vêm depois da de agora, e quantas são ao todo */
  bars: number;
  maxBars: number;
  start: number;
  end: number;
  state: "active" | "defeated" | "gone";
  fighters: Record<string, RaidFighter>;
  /** quem deu o último golpe */
  winner?: string;
  endedAt?: number;
  /** derrotado e com a EXP de quem já tinha saído guardada no banco */
  settled?: boolean;
  /** o fim já foi avisado (o site conta uma vez só) */
  told?: boolean;
  /** cresce a cada mudança: o que está na memória só perde para um mais novo do banco */
  version: number;
  /** o cartão no canal, que acompanha o HP */
  card?: { channelId: string; messageId: string };
}

/** A EXP guardada de quem ajudou e não estava mais na batalha quando o chefe caiu. */
export interface RaidClaim {
  raidId: string;
  userId: string;
  pokemon: PokemonInstance;
  dealt: number;
  /** ids dos Pokémon que lutaram */
  party: number[];
  /** EXP em Dobro valendo quando o chefe caiu */
  bonus: number;
  until: number;
}

/** As horas de Brasília em que as raids começam, todos os dias. */
export const RAID_HOURS: readonly number[] = [13, 20];
/** O aviso sai antes, para dar tempo de chegar no lugar. */
export const RAID_NOTICE_MS = 15 * 60_000;
export const RAID_MS = 60 * 60_000;
/** Se o bot estava desligado na hora, a raid ainda começa até aqui. */
const RAID_LATE_MS = 20 * 60_000;
/** Quantos batalham ao mesmo tempo. Quem fica parado por RAID_AWAY_MS não segura a vaga. */
export const RAID_ROOM = 8;
export const RAID_AWAY_MS = 5 * 60_000;
/** Barras de HP com um treinador, e quantas entram com cada treinador novo. */
export const RAID_BARS = 4;
export const RAID_BARS_EACH = 2;
/** Quanto tempo a EXP guardada espera. */
export const RAID_CLAIM_MS = 7 * 86_400_000;
const BRT_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

/** Os chefes, no estágio do nível. Sem lendários (cada um deles é único na história). */
export const RAID_POOL: readonly { stages: readonly (readonly [string, number])[]; min: number }[] = [
  { stages: [["bulbasaur", 0], ["ivysaur", 16], ["venusaur", 32]], min: 10 },
  { stages: [["charmander", 0], ["charmeleon", 16], ["charizard", 36]], min: 10 },
  { stages: [["squirtle", 0], ["wartortle", 16], ["blastoise", 36]], min: 10 },
  { stages: [["machop", 0], ["machoke", 28], ["machamp", 40]], min: 10 },
  { stages: [["geodude", 0], ["graveler", 25], ["golem", 38]], min: 10 },
  { stages: [["growlithe", 0], ["arcanine", 36]], min: 10 },
  { stages: [["dratini", 0], ["dragonair", 30], ["dragonite", 55]], min: 15 },
  { stages: [["larvitar", 0], ["pupitar", 30], ["tyranitar", 55]], min: 15 },
  { stages: [["bagon", 0], ["shelgon", 30], ["salamence", 50]], min: 15 },
  { stages: [["nidorino", 0], ["nidoking", 36]], min: 16 },
  { stages: [["nidorina", 0], ["nidoqueen", 36]], min: 16 },
  { stages: [["kadabra", 0], ["alakazam", 38]], min: 20 },
  { stages: [["gyarados", 0]], min: 20 },
  { stages: [["metang", 0], ["metagross", 45]], min: 20 },
  { stages: [["rhyhorn", 0], ["rhydon", 42]], min: 20 },
  { stages: [["snorlax", 0]], min: 25 },
  { stages: [["lapras", 0]], min: 25 },
  { stages: [["electabuzz", 0]], min: 25 },
  { stages: [["magmar", 0]], min: 25 },
  { stages: [["aerodactyl", 0]], min: 30 },
  { stages: [["steelix", 0]], min: 35 },
  { stages: [["gengar", 0]], min: 40 },
];

/** A espécie (pelo nome) do chefe no nível dado: só as famílias que já cabem, no estágio do nível. */
export function raidSpecies(level: number, roll: number): string {
  const fits = RAID_POOL.filter((entry) => level >= entry.min);
  const entry = fits[Math.floor(roll * fits.length) % fits.length]!;
  return [...entry.stages].reverse().find(([, from]) => level >= from)![0];
}

/** O nível: a mediana do Pokémon mais forte de cada um que já passou pelo lugar, mais 5, entre 12 e 75. */
export function raidLevel(levels: number[]): number {
  const sorted = [...levels].sort((a, b) => a - b);
  const middle = sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
  return Math.max(12, Math.min(75, middle + 5));
}

/** O horário que vale agora: do aviso até o último momento em que a raid ainda pode começar. */
export function raidSlot(now: number): { id: string; start: number } | undefined {
  const day = Math.floor((now - BRT_MS) / DAY_MS) * DAY_MS + BRT_MS;
  for (const hour of RAID_HOURS) {
    const start = day + hour * 3_600_000;
    if (now >= start - RAID_NOTICE_MS && now < start + RAID_LATE_MS) return { id: new Date(start).toISOString(), start };
  }
  return undefined;
}

/** Quando a próxima raid da agenda começa. */
export function nextRaidAt(now: number): number {
  const day = Math.floor((now - BRT_MS) / DAY_MS) * DAY_MS + BRT_MS;
  for (const from of [day, day + DAY_MS]) for (const hour of RAID_HOURS) if (from + hour * 3_600_000 > now) return from + hour * 3_600_000;
  return day + DAY_MS + RAID_HOURS[0]! * 3_600_000;
}

/** Todo o HP que falta: o da barra de agora e o das que ainda vêm. */
export function raidPool(raid: Pick<Raid, "pokemon" | "maxHp" | "bars">): number {
  return raid.bars * raid.maxHp + (raid.pokemon.hp ?? raid.maxHp);
}

export function raidPercent(raid: Pick<Raid, "pokemon" | "maxHp" | "bars" | "maxBars">): number {
  const pool = raidPool(raid);
  return pool <= 0 ? 0 : Math.max(1, Math.round((pool / (raid.maxBars * raid.maxHp)) * 100));
}

/** Mais um treinador: entram mais barras, e a parte do HP que falta continua a mesma. */
export function growRaid(raid: Raid): void {
  const ratio = (raid.maxBars + RAID_BARS_EACH) / raid.maxBars;
  const pool = Math.max(1, Math.round(raidPool(raid) * ratio));
  raid.maxBars += RAID_BARS_EACH;
  raid.bars = Math.ceil(pool / raid.maxHp) - 1;
  raid.pokemon = { ...raid.pokemon, hp: pool - raid.bars * raid.maxHp };
  for (const fighter of Object.values(raid.fighters)) fighter.seen = Math.round(fighter.seen * ratio);
}

export function raidFoeOf(raid: Raid): RaidFoe {
  const { pokemon } = raid;
  return { hp: pokemon.hp ?? raid.maxHp, bars: raid.bars, status: pokemon.status, sleepTurns: pokemon.status === "sleep" ? (pokemon.sleepTurns ?? 0) : 0 };
}

/** Quantos seguram uma vaga agora: estão na batalha e jogaram há pouco (sem contar o except). */
export function raidCrowd(raid: Raid, now: number, except?: string): number {
  return Object.entries(raid.fighters).filter(([userId, fighter]) => userId !== except && fighter.inside && now - fighter.at < RAID_AWAY_MS).length;
}

/** Quem tirou HP, de quem tirou mais para quem tirou menos, com a parte de cada um. */
export function raidShares(raid: Raid): { userId: string; share: number }[] {
  const helpers = Object.entries(raid.fighters).filter(([, fighter]) => fighter.damage > 0);
  const total = helpers.reduce((sum, [, fighter]) => sum + fighter.damage, 0);
  return helpers.sort(([, a], [, b]) => b.damage - a.damage).map(([userId, fighter]) => ({ userId, share: fighter.damage / total }));
}
