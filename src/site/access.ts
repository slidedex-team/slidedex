import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SiteAccessBody } from "../modules/access/SiteAccess.js";
import { cleanText, inviteLink, NAME_MAX, REASON_MAX } from "../modules/access/access.js";

/**
 * O acesso de uma conta no teste fechado:
 * - liberado: usa o site; - fora: não pediu ainda; - fila: na waitlist (o número chega quando o bot grava);
 * - recusado: não foi convocado desta vez; - encerrado: tinha acesso e perdeu; - banido: até quando e por quê;
 * - conferindo: o site ainda não recebeu a lista do bot (ninguém entra sem ela).
 */
export type Access =
  | { situacao: "liberado" | "fora" | "encerrado" | "conferindo" }
  | { situacao: "fila"; numero?: number; em: number }
  | { situacao: "recusado"; numero?: number }
  | { situacao: "banido"; ate?: number; motivo?: string };

interface Joined {
  id: string;
  nome: string;
  motivo: string;
  em: number;
}

/** Pedidos guardados esperando o bot (o bot fora do ar não perde ninguém). */
const MAX_JOINED = 2000;
const ID = /^\d{17,20}$/;

/** Confere o que o bot mandou; undefined: não é uma lista de acesso (a de antes continua valendo). */
export function parseAccess(body: unknown): SiteAccessBody | undefined {
  const input = (body ?? {}) as Record<string, unknown>;
  if (![input.liberados, input.fila, input.encerrados, input.banidos].every(Array.isArray)) return undefined;
  const ids = (list: unknown) => (list as unknown[]).filter((id): id is string => typeof id === "string" && ID.test(id));
  const entries = (list: unknown) => (list as unknown[]).map((entry) => (entry ?? {}) as Record<string, unknown>).filter((entry) => typeof entry.id === "string" && ID.test(entry.id));
  const convite = inviteLink(input.convite);
  const donos = Array.isArray(input.donos) ? ids(input.donos) : [];
  return {
    ...(input.aberto === true ? { aberto: true as const } : {}),
    ...(convite ? { convite } : {}),
    ...(donos.length ? { donos } : {}),
    liberados: ids(input.liberados),
    encerrados: ids(input.encerrados),
    fila: entries(input.fila).map((entry) => ({ id: String(entry.id), numero: Number(entry.numero) || 0, em: Number(entry.em) || 0, situacao: entry.situacao === "recusado" ? "recusado" : "esperando" })),
    banidos: entries(input.banidos).map((entry) => ({ id: String(entry.id), servidor: String(entry.servidor ?? "*"), ...(Number(entry.ate) ? { ate: Number(entry.ate) } : {}), ...(typeof entry.motivo === "string" && entry.motivo ? { motivo: entry.motivo.slice(0, 300) } : {}) })),
  };
}

/**
 * A lista do teste fechado no site: a cópia da do bot (quem manda é o bot) e quem entrou na waitlist por aqui e o bot
 * ainda não gravou. Fica num arquivo, para o site reiniciar já sabendo quem pode entrar.
 */
export class AccessStore {
  private list: SiteAccessBody | undefined;
  private allowed = new Set<string>();
  private ended = new Set<string>();
  private queue = new Map<string, SiteAccessBody["fila"][number]>();
  private readonly joined = new Map<string, Joined>();
  /** Alguém entrou na waitlist: acorda a busca do bot. */
  onJoin: ((userId: string) => void) | undefined;

  constructor(
    private readonly file: string | undefined,
    /** Os servidores do site: o ban de um deles vale aqui (o de outro servidor, não). */
    private readonly guilds: string[],
    /** SLIDEDEX_ABERTO=1 no site: aberto mesmo antes de a lista chegar. */
    private readonly forcedOpen = false,
  ) {
    if (!file) return;
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as { lista?: unknown; novos?: Joined[] };
      const list = parseAccess(saved.lista);
      if (list) this.use(list);
      for (const entry of saved.novos ?? []) if (ID.test(entry.id)) this.joined.set(entry.id, entry);
    } catch {
      /* a primeira vez, ou um arquivo quebrado: espera a lista do bot */
    }
  }

  private use(list: SiteAccessBody): void {
    this.list = list;
    this.allowed = new Set(list.liberados);
    this.ended = new Set(list.encerrados);
    this.queue = new Map(list.fila.map((entry) => [entry.id, entry]));
  }

  /** A lista nova do bot. Devolve quem entrou pelo site e ela ainda não tem (undefined: não era uma lista). */
  put(body: unknown): Joined[] | undefined {
    const list = parseAccess(body);
    if (!list) return undefined;
    this.use(list);
    for (const id of this.joined.keys()) if (this.allowed.has(id) || this.ended.has(id) || this.queue.has(id)) this.joined.delete(id);
    this.persist();
    return [...this.joined.values()].slice(0, 500);
  }

  /** As portas estão abertas para todo mundo (os bans continuam valendo). */
  get open(): boolean {
    return this.forcedOpen || this.list?.aberto === true;
  }

  /** Um dono do bot: só para ele o painel (/admin) existe. */
  owner(userId: string): boolean {
    return this.list?.donos?.includes(userId) === true;
  }

  /** Entra só porque as portas estão abertas, sem estar na lista: o site ainda confere o servidor da pessoa. */
  walkIn(userId: string): boolean {
    return this.open && !this.allowed.has(userId);
  }

  /** O convite do servidor: só vai para quem está liberado. */
  inviteFor(userId: string): string | undefined {
    return this.of(userId).situacao === "liberado" ? this.list?.convite : undefined;
  }

  of(userId: string, now = Date.now()): Access {
    if (!this.list) return { situacao: this.forcedOpen ? "liberado" : "conferindo" };
    const bans = this.list.banidos.filter((ban) => ban.id === userId && (ban.ate === undefined || ban.ate > now) && (ban.servidor === "*" || this.guilds.includes(ban.servidor)));
    // com mais de um ban, vale o que acaba por último
    const ban = bans.sort((a, b) => (b.ate ?? Infinity) - (a.ate ?? Infinity))[0];
    if (ban) return { situacao: "banido", ...(ban.ate ? { ate: ban.ate } : {}), ...(ban.motivo ? { motivo: ban.motivo } : {}) };
    if (this.open || this.allowed.has(userId)) return { situacao: "liberado" };
    if (this.ended.has(userId)) return { situacao: "encerrado" };
    const queued = this.queue.get(userId);
    if (queued) return { situacao: queued.situacao === "recusado" ? "recusado" : "fila", ...(queued.numero ? { numero: queued.numero } : {}), em: queued.em };
    const waiting = this.joined.get(userId);
    return waiting ? { situacao: "fila", em: waiting.em } : { situacao: "fora" };
  }

  /** Entra na waitlist (uma vez por conta: quem já está em qualquer situação fica como está). */
  join(user: { id: string; name: string }, motivo: unknown, now = Date.now()): Access | { erro: string } {
    const current = this.of(user.id, now);
    if (current.situacao === "conferindo") return { erro: "Ainda estou conferindo a lista de treinadores. Tente de novo em instantes." };
    if (current.situacao !== "fora") return current;
    if (this.joined.size >= MAX_JOINED) return { erro: "A waitlist está com muitos pedidos agora. Tente de novo mais tarde." };
    this.joined.set(user.id, { id: user.id, nome: cleanText(user.name, NAME_MAX), motivo: cleanText(motivo, REASON_MAX), em: now });
    this.persist();
    this.onJoin?.(user.id);
    return this.of(user.id, now);
  }

  /** Grava num arquivo ao lado e troca: um desligamento no meio não deixa a lista pela metade. */
  private persist(): void {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file + ".novo", JSON.stringify({ lista: this.list, novos: [...this.joined.values()] }));
    renameSync(this.file + ".novo", this.file);
  }
}
