import { AsyncLocalStorage } from "node:async_hooks";
import { eq } from "drizzle-orm";
import { DEFAULT_REGION, REGIONS, versionGroupOf, type RegionId } from "../domain/games.js";
import { afterCommit } from "./atomic.js";
import type { Database } from "./client.js";
import { activeSaves } from "./schema.js";

/**
 * Um save por região (docs/hoenn.md): a linha do save de Kanto usa o ID do Discord e a das outras regiões o ID com o nome
 * da região (123.hoenn). Só os repositórios trocam um pelo outro; fora deles, userId é o ID do Discord e vale o save
 * ativo da pessoa. Uma linha de um save que não é o ativo volta com o nome do save inteiro (123.kanto), que também serve
 * para pedir aquele save.
 */
const active = new Map<string, RegionId>();
const forced = new AsyncLocalStorage<RegionId>();

const isRegion = (value: string | undefined): value is RegionId => value !== undefined && Object.hasOwn(REGIONS, value);

function split(id: string): { user: string; region: RegionId | undefined } {
  const at = id.lastIndexOf(".");
  const region = at > 0 ? id.slice(at + 1) : undefined;
  return isRegion(region) ? { user: id.slice(0, at), region } : { user: id, region: undefined };
}

/** A região do save que vale agora para a pessoa. */
export function regionOf(userId: string): RegionId {
  const { user, region } = split(userId);
  return region ?? forced.getStore() ?? active.get(user) ?? DEFAULT_REGION;
}

/** O jogo do save que vale agora para a pessoa: as telas e as regras saem daqui, nunca da configuração do servidor. */
export const gameOf = (userId: string) => versionGroupOf(regionOf(userId));

/** O ID da linha no banco. */
export function saveKey(userId: string): string {
  const { user } = split(userId);
  const region = regionOf(userId);
  return region === DEFAULT_REGION ? user : user + "." + region;
}

/** De quem é uma linha do banco: o ID do Discord no save que vale agora, ou o nome do save inteiro nos outros. */
export function saveOwner(key: string): string {
  const { user, region = DEFAULT_REGION } = split(key);
  return regionOf(user) === region ? user : user + "." + region;
}

/** O ID do Discord de qualquer um dos dois. */
export const discordId = (id: string): string => split(id).user;

/** O nome inteiro do save de uma pessoa numa região, seja qual for o ativo, para pedir aquele save aos repositórios. */
export const saveIn = (userId: string, region: RegionId): string => discordId(userId) + "." + region;

/** As linhas dos saves que valem agora, com o ID do Discord. */
export function activeRows<T extends { userId: string }>(rows: readonly T[]): T[] {
  return rows.flatMap((row) => {
    const userId = saveOwner(row.userId);
    return split(userId).region ? [] : [userId === row.userId ? row : { ...row, userId }];
  });
}

/** Faz algo no save de uma região, seja qual for o ativo (a Pokémon Box, o site de Kanto). */
export function inRegion<T>(region: RegionId, task: () => T): T {
  return forced.run(region, task);
}

export class SaveRepository {
  constructor(private readonly db: Database) {}

  /** Lê o save ativo de cada pessoa ao ligar (quem nunca trocou de região não tem linha: Kanto). */
  async load(): Promise<void> {
    active.clear();
    for (const row of await this.db.select().from(activeSaves)) if (isRegion(row.region)) active.set(row.userId, row.region);
  }

  /** Troca o save ativo. Quem chama confere antes que a pessoa está livre (sem batalha, troca, viagem ou script). */
  async activate(userId: string, region: RegionId): Promise<void> {
    const user = discordId(userId);
    if (region === DEFAULT_REGION) await this.db.delete(activeSaves).where(eq(activeSaves.userId, user));
    else await this.db.insert(activeSaves).values({ userId: user, region }).onConflictDoUpdate({ target: activeSaves.userId, set: { region } });
    afterCommit(() => (region === DEFAULT_REGION ? active.delete(user) : active.set(user, region)));
  }
}
