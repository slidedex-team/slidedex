import { randomUUID } from "node:crypto";
import type { RoomRepository } from "../db/repositories/RoomRepository.js";

/** Quanto vale a posse do relógio sem renovar: os relógios batem de minuto em minuto, então sobra folga. */
export const CLOCK_LEASE_MS = 90_000;

/**
 * Os relógios que pagam ou anunciam (temporada, torneio, aparições, Hora do Rush, eventos do dono, prêmio do chat) só
 * rodam na instância que segura o relógio: uma linha em rooms com o dono e a validade, lida e gravada com a linha
 * travada (RoomRepository.update). No deploy, a instância nova espera a velha soltar (no desligar) ou a posse vencer.
 */
export class ClockLease {
  readonly owner = randomUUID();
  private until = 0;
  private released = false;
  private readonly leading = new Map<string, boolean>();

  constructor(
    private readonly rooms: RoomRepository,
    private readonly ttlMs = CLOCK_LEASE_MS,
  ) {}

  /** Esta instância segura o relógio agora (pega ou renova a posse se puder). */
  async held(now = Date.now()): Promise<boolean> {
    if (this.released) return false;
    if (this.until - now > this.ttlMs / 2) return true;
    const mine = await this.rooms.update<{ owner: string }, boolean>(
      "clock",
      ["relogio"],
      (current) => {
        const holder = current.get("relogio")?.owner;
        if (holder && holder !== this.owner) return { result: false, save: [] };
        return { result: true, save: [{ id: "relogio", data: { owner: this.owner }, expiresAt: now + this.ttlMs }] };
      },
      now,
    );
    this.until = mine ? now + this.ttlMs : 0;
    return mine;
  }

  /**
   * A vez de um relógio: skip (outra instância segura), took (acabou de pegar: o estado guardado na memória pode estar
   * velho e deve ser relido do banco) ou lead (já segurava).
   */
  async turn(name: string, now = Date.now()): Promise<"skip" | "took" | "lead"> {
    const held = await this.held(now);
    const before = this.leading.get(name) ?? false;
    this.leading.set(name, held);
    return held ? (before ? "lead" : "took") : "skip";
  }

  /** Ao desligar: solta a posse na hora (a instância nova não espera vencer) e não pega de novo. */
  async release(now = Date.now()): Promise<void> {
    this.released = true;
    if (!this.until) return;
    this.until = 0;
    await this.rooms.update<{ owner: string }, void>(
      "clock",
      ["relogio"],
      (current) => ({ result: undefined, save: current.get("relogio")?.owner === this.owner ? [{ id: "relogio", data: { owner: this.owner }, expiresAt: now }] : [] }),
      now,
    );
  }
}

/** A vez do relógio na instância (sem a trava, como nos testes e sem banco: sempre lead). */
export function clockTurn(clock: ClockLease | undefined, name: string, now = Date.now()): Promise<"skip" | "took" | "lead"> {
  return clock ? clock.turn(name, now) : Promise.resolve("lead");
}
