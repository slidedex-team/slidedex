import type { AccessRepository } from "../../db/repositories/AccessRepository.js";
import type { AccessRow } from "../../db/schema.js";

export const REASON_MAX = 200;
export const NAME_MAX = 40;

/** O texto que a pessoa escreveu, numa linha só, sem caracteres de controle ou invisíveis e no tamanho certo. */
export const cleanText = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max) : "");

/** O convite de um servidor do Discord, sempre no mesmo formato (undefined: não é um convite). */
export function inviteLink(value: unknown): string | undefined {
  const code = typeof value === "string" ? /^<?(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/([\w-]{2,64})\/?>?$/i.exec(value.trim())?.[1] : undefined;
  return code && "https://discord.gg/" + code;
}

/**
 * Quem pode usar o SlideDex no teste fechado: a tabela access_list e uma cópia em memória, porque todo comando, clique e
 * mensagem passa por aqui. Só entra quem está "allowed" (e o dono do bot, sempre), até o dono abrir as portas para todo
 * mundo (.adm portas abrir). Se o banco não responder, ninguém passa.
 */
export class AccessList {
  private readonly rows = new Map<string, AccessRow>();
  private loading: Promise<void> | undefined;
  private inviteUrl: string | undefined;
  private doors = false;
  private hoenn = false;
  /** A lista mudou: o site recebe a nova na hora. */
  onChange: (() => void) | undefined;

  constructor(
    private readonly repository: AccessRepository,
    private readonly isOwner: (userId: string) => boolean,
    /** SLIDEDEX_ABERTO=1: aberto sempre, e o .adm portas fechar não fecha. */
    readonly forcedOpen = false,
  ) {}

  private load(): Promise<void> {
    this.loading ??= this.read().catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  private async read(): Promise<void> {
    const rows = await this.repository.all();
    this.inviteUrl = await this.repository.invite();
    this.doors = await this.repository.doorsOpen();
    this.hoenn = await this.repository.hoennOpen();
    for (const row of rows) this.rows.set(row.userId, row);
  }

  /** Todo mundo pode usar o SlideDex, mesmo fora da lista. */
  async isOpen(): Promise<boolean> {
    if (this.forcedOpen) return true;
    await this.load();
    return this.doors;
  }

  /** Abre ou fecha para todo mundo, na hora e sem reiniciar. Fechando, a lista volta a valer. */
  async setOpen(open: boolean, by: string, now = Date.now()): Promise<void> {
    await this.load();
    await this.repository.setDoors(open, by, now);
    this.doors = open;
    this.onChange?.();
  }

  /** O dono já liberou Hoenn (.adm hoenn abrir)? Até lá, só ele entra. */
  async hoennOpen(): Promise<boolean> {
    await this.load();
    return this.hoenn;
  }

  /** Libera ou tranca a entrada em Hoenn, na hora e sem reiniciar. */
  async setHoenn(open: boolean, by: string, now = Date.now()): Promise<void> {
    await this.load();
    await this.repository.setHoenn(open, by, now);
    this.hoenn = open;
  }

  /** Está na lista de quem foi liberado (com as portas abertas ou não). */
  async allowed(userId: string): Promise<boolean> {
    if (this.isOwner(userId)) return true;
    await this.load();
    return this.rows.get(userId)?.status === "allowed";
  }

  async get(userId: string): Promise<AccessRow | undefined> {
    await this.load();
    return this.rows.get(userId);
  }

  /** O convite do servidor que o site mostra para quem foi liberado e ainda não joga. */
  async invite(): Promise<string | undefined> {
    await this.load();
    return this.inviteUrl;
  }

  async setInvite(link: string | undefined): Promise<void> {
    await this.load();
    await this.repository.setInvite(link);
    this.inviteUrl = link;
    this.onChange?.();
  }

  /** As linhas da tabela, pela ordem de inscrição (os liberados direto, sem número, vêm antes). */
  async list(status?: AccessRow["status"]): Promise<AccessRow[]> {
    await this.load();
    return [...this.rows.values()].filter((row) => !status || row.status === status).sort((a, b) => (a.number ?? 0) - (b.number ?? 0) || a.userId.localeCompare(b.userId));
  }

  /** Libera, recusa ou tira o acesso. */
  async decide(userId: string, status: "allowed" | "refused" | "removed", by: string, now = Date.now()): Promise<void> {
    await this.load();
    this.rows.set(userId, await this.repository.decide(userId, status, by, new Date(now)));
    this.onChange?.();
  }

  /** Tira da waitlist, como se nunca tivessem entrado; quem está liberado continua liberado. */
  async leave(userIds: string[]): Promise<void> {
    await this.load();
    await this.repository.leave(userIds);
    for (const id of userIds) {
      const row = this.rows.get(id);
      if (row?.status === "waiting" || row?.status === "refused") this.rows.delete(id);
      else if (row) this.rows.set(id, { ...row, number: null, reason: "", requestedAt: null });
    }
    this.onChange?.();
  }

  /** O pedido que chegou do site. created: entrou agora (false: já estava na lista, na fila ou já teve resposta). */
  async join(userId: string, name: string, reason: string, now = Date.now()): Promise<{ row: AccessRow; created: boolean }> {
    await this.load();
    const known = this.rows.get(userId);
    if (known) return { row: known, created: false };
    const row = await this.repository.join(userId, cleanText(name, NAME_MAX), cleanText(reason, REASON_MAX), new Date(now));
    this.rows.set(userId, row);
    this.onChange?.();
    return { row, created: true };
  }
}

/** O aviso para quem ainda não pode usar o bot (a resposta do comando ou do botão). */
export function closedText(row: AccessRow | undefined, siteUrl: string): string {
  if (row?.status === "waiting") return "🔒 Você está na waitlist do SlideDex com a inscrição nº " + row.number + ". Se for convocado para o teste, eu te aviso por mensagem direta.";
  if (row?.status === "refused") return "🔒 O SlideDex está em teste fechado e você não foi convocado desta vez.";
  if (row?.status === "removed") return "🔒 O seu acesso ao teste do SlideDex foi encerrado. O seu progresso continua guardado.";
  return "🔒 O SlideDex ainda está em teste fechado. Entre na waitlist em " + siteUrl.replace(/\/$/, "") + " para tentar uma vaga no teste.";
}

/** O motivo para não atender a pessoa agora (undefined: pode usar). Com as portas abertas (ou sem a lista, nos testes), todo mundo pode. */
export async function accessBlock(container: { access?: AccessList; config: { site: { url: string } } }, userId: string): Promise<string | undefined> {
  const { access } = container;
  if (!access) return undefined;
  try {
    return (await access.isOpen()) || (await access.allowed(userId)) ? undefined : closedText(await access.get(userId), container.config.site.url);
  } catch {
    return "🔒 Não consegui conferir o seu acesso agora. Tente de novo em instantes.";
  }
}
