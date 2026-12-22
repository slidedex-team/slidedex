import { PC_BOX_COUNT, PC_BOX_SIZE, PC_CAPACITY } from "./storage.js";

/**
 * As vagas do PC (gPokemonStoragePtr->boxes[14][30] do pokefirered): cada Pokémon guardado tem caixa e vaga, e tirar um
 * deixa o buraco. O bot guarda a lista no estado da campanha (CampaignState.pcSlots: o id do Pokémon em cada uma das 420
 * vagas, 0 = vazia, sem os zeros do fim) e o banco continua sem posição: a lista é conferida com os Pokémon de verdade
 * toda vez que o PC é montado (layoutPc), então nunca some nem repete ninguém por causa dela.
 */
export const PC_EMPTY = 0;

/** Um lugar do PC: uma vaga de uma caixa (0 a 13, 0 a 29) ou uma posição da equipe (0 a 5). */
export type PcSpot = { box: number; slot: number } | { party: number };

export function parsePcSpot(value: unknown): PcSpot | undefined {
  const spot = value as { box?: unknown; slot?: unknown; party?: unknown } | null;
  if (!spot || typeof spot !== "object") return undefined;
  if (Number.isInteger(spot.party) && (spot.party as number) >= 0 && (spot.party as number) < 6) return { party: spot.party as number };
  if (Number.isInteger(spot.box) && Number.isInteger(spot.slot) && (spot.box as number) >= 0 && (spot.box as number) < PC_BOX_COUNT && (spot.slot as number) >= 0 && (spot.slot as number) < PC_BOX_SIZE) return { box: spot.box as number, slot: spot.slot as number };
  return undefined;
}

export interface PcLayout<T extends { id: number }> {
  /** As 420 vagas (null = vazia). */
  slots: (T | null)[];
  /** Quem não coube (só um PC com mais de 420, de antes do limite): continua aparecendo, à parte. */
  overflow: T[];
  /** A lista para guardar (o id em cada vaga, 0 = vazia, sem os zeros do fim). */
  ids: number[];
  /** A lista guardada mudou (migração, Pokémon novo, solto, trocado, levado para a equipe ou para a Day-Care). */
  changed: boolean;
}

/** Sem os zeros do fim (o JSON do estado fica pequeno). */
export function trimSlots(ids: readonly number[]): number[] {
  let end = ids.length;
  while (end > 0 && !ids[end - 1]) end--;
  return ids.slice(0, end).map((id) => (Number.isInteger(id) && id > 0 ? id : PC_EMPTY));
}

/** A primeira vaga livre a partir da caixa `startBox` (SendMonToPC: a caixa atual e as seguintes, voltando à 1); -1 = PC cheio. */
export function firstFreeSlot(ids: readonly number[], startBox = 0): number {
  const start = (((Math.trunc(startBox) % PC_BOX_COUNT) + PC_BOX_COUNT) % PC_BOX_COUNT) * PC_BOX_SIZE;
  for (let step = 0; step < PC_CAPACITY; step++) {
    const slot = (start + step) % PC_CAPACITY;
    if (!ids[slot]) return slot;
  }
  return -1;
}

/**
 * Confere a lista guardada com os Pokémon que estão mesmo no PC (`boxed`: fora da equipe e da Day-Care, na ordem em
 * que chegaram) e devolve as vagas:
 * - sem lista (save de antes das vagas): todos em ordem a partir da 1ª vaga da CAIXA 1, a mesma tela de antes;
 * - id que não está mais no PC (solto, trocado, na equipe, na Day-Care, de outro dono) libera a vaga;
 * - id repetido fica só na primeira vaga;
 * - quem está no PC e não tem vaga (capturado com a equipe cheia, presente, depositado, recebido numa troca, a Shedinja)
 *   ganha a primeira vaga livre a partir da caixa atual (`startBox`), na ordem em que chegou.
 */
export function layoutPc<T extends { id: number }>(saved: readonly number[] | undefined, boxed: readonly T[], startBox = 0): PcLayout<T> {
  const byId = new Map(boxed.map((mon) => [mon.id, mon]));
  const ids: number[] = new Array(PC_CAPACITY).fill(PC_EMPTY);
  const placed = new Set<number>();
  for (let slot = 0; slot < Math.min(PC_CAPACITY, saved?.length ?? 0); slot++) {
    const id = saved![slot]!;
    if (!id || !byId.has(id) || placed.has(id)) continue;
    ids[slot] = id;
    placed.add(id);
  }
  const overflow: T[] = [];
  for (const mon of boxed) {
    if (placed.has(mon.id)) continue;
    const slot = firstFreeSlot(ids, saved ? startBox : 0);
    if (slot < 0) {
      overflow.push(mon);
      continue;
    }
    ids[slot] = mon.id;
    placed.add(mon.id);
  }
  const next = trimSlots(ids);
  const changed = !saved || next.length !== saved.length || next.some((id, slot) => id !== saved[slot]);
  return { slots: ids.map((id) => (id ? byId.get(id)! : null)), overflow, ids: next, changed };
}

/** MOVE POKéMON: o da vaga `from` vai para `to`; se `to` tem alguém, os dois trocam de lugar. */
export function moveInPc(ids: readonly number[], from: number, to: number): number[] {
  const next = [...ids];
  while (next.length < PC_CAPACITY) next.push(PC_EMPTY);
  const moving = next[from] ?? PC_EMPTY;
  next[from] = next[to] ?? PC_EMPTY;
  next[to] = moving;
  return trimSlots(next);
}

/** Uma vaga válida (0 a 419). */
export const isPcSlot = (slot: unknown): slot is number => Number.isInteger(slot) && (slot as number) >= 0 && (slot as number) < PC_CAPACITY;

/**
 * A versão do PC que a pessoa viu: muda quando muda qualquer vaga, a equipe, o nome ou o papel de parede de uma caixa
 * (ou um Pokémon de lugar, sai ou chega). Uma escrita com a versão de antes é recusada.
 */
export function pcVersion(input: { ids: readonly number[]; party: readonly number[]; overflow?: readonly number[]; boxes?: unknown }): string {
  return fnv(JSON.stringify([trimSlots(input.ids), input.party, input.overflow ?? [], input.boxes ?? {}]));
}

/** Como o site chama um Pokémon do PC nas escritas (qual ele pegou): um apelido curto, sem o número do banco. */
export function pcRef(userId: string, id: number): string {
  return fnv("ref:" + userId + ":" + id);
}

function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return hash.toString(36);
}
