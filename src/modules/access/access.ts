import type { AccessRepository } from "../../db/repositories/AccessRepository.js";
import type { AccessRow } from "../../db/schema.js";

export const REASON_MAX = 200;
export const NAME_MAX = 40;

/** O texto que a pessoa escreveu, numa linha só, sem caracteres de controle ou invisíveis e no tamanho certo. */
export const cleanText = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, max) : "");

/**
 * Quem pode usar o SlideDex no teste fechado: a tabela access_list e uma cópia em memória, porque todo comando, clique e
 * mensagem passa por aqui. Só entra quem está "allowed" (e o dono do bot, sempre). Se o banco não responder, ninguém passa.
 */
export class AccessList {
  private readonly rows = new Map<string, AccessRow>();
  private loading: Promise<void> | undefined;
  /** A lista mudou: o site recebe a nova na hora. */
  onChange: (() => void) | undefined;

  constructor(
    private readonly repository: AccessRepository,
    private readonly isOwner: (userId: string) => boolean,
  ) {}

  private load(): Promise<void> {
    this.loading ??= this.repository.all().then(
      (rows) => {
        for (const row of rows) this.rows.set(row.userId, row);
      },
      (error: unknown) => {
        this.loading = undefined;
        throw error;
      },
    );
    return this.loading;
  }

  async allowed(userId: string): Promise<boolean> {
    if (this.isOwner(userId)) return true;
    await this.load();
    return this.rows.get(userId)?.status === "allowed";
  }

  async get(userId: string): Promise<AccessRow | undefined> {
    await this.load();
    return this.rows.get(userId);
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

/** O motivo para não atender a pessoa agora (undefined: pode usar). Sem a lista (o SlideDex aberto), todo mundo pode. */
export async function accessBlock(container: { access?: AccessList; config: { site: { url: string } } }, userId: string): Promise<string | undefined> {
  const { access } = container;
  if (!access) return undefined;
  try {
    return (await access.allowed(userId)) ? undefined : closedText(await access.get(userId), container.config.site.url);
  } catch {
    return "🔒 Não consegui conferir o seu acesso agora. Tente de novo em instantes.";
  }
}
