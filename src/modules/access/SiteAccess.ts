import type { Logger } from "../../core/logger.js";
import type { Moderation } from "../moderation/moderation.js";
import type { AccessList } from "./access.js";

/** A lista como o site recebe: ids, a waitlist (número e situação) e os banidos. O que cada um escreveu fica só no bot. */
export interface SiteAccessBody {
  /** As portas estão abertas: a lista não segura ninguém, só os bans. */
  aberto?: true;
  liberados: string[];
  fila: { id: string; numero: number; em: number; situacao: "esperando" | "recusado" }[];
  /** Quem tinha acesso e perdeu. */
  encerrados: string[];
  /** servidor: o id do servidor do ban, ou "*" (todos). */
  banidos: { id: string; servidor: string; ate?: number; motivo?: string }[];
  /** Quem abre o painel /admin (o bot confere de novo a cada pedido). */
  donos?: string[];
  /** O convite do servidor, para quem foi liberado e ainda não joga. */
  convite?: string;
}

export async function siteAccessBody(access: AccessList, moderation: Moderation | undefined, ownerIds: string[], now = Date.now()): Promise<SiteAccessBody> {
  const [rows, bans, convite, open] = await Promise.all([access.list(), moderation?.allBans(now) ?? [], access.invite(), access.isOpen()]);
  const others = rows.filter((row) => !ownerIds.includes(row.userId));
  return {
    ...(open ? { aberto: true as const } : {}),
    ...(convite ? { convite } : {}),
    ...(ownerIds.length ? { donos: ownerIds } : {}),
    liberados: [...ownerIds, ...others.filter((row) => row.status === "allowed").map((row) => row.userId)],
    fila: others.flatMap((row) => (row.status === "waiting" || row.status === "refused" ? [{ id: row.userId, numero: row.number ?? 0, em: row.requestedAt?.getTime() ?? 0, situacao: row.status === "waiting" ? ("esperando" as const) : ("recusado" as const) }] : [])),
    encerrados: others.filter((row) => row.status === "removed").map((row) => row.userId),
    banidos: bans.filter((ban) => !ownerIds.includes(ban.userId)).map((ban) => ({ id: ban.userId, servidor: ban.guildId, ...(ban.until ? { ate: ban.until } : {}), ...(ban.reason ? { motivo: ban.reason } : {}) })),
  };
}

const EVERY_MS = 5 * 60_000;
const RETRY_MS = 20_000;

/**
 * Mantém a lista do site igual à do bot: manda inteira ao ligar, a cada mudança e a cada 5 minutos (o site que perdeu a
 * cópia se acerta sozinho). A resposta traz quem entrou na waitlist pelo site: o bot grava no banco, e a mudança já manda
 * a lista de novo, agora com o número da inscrição.
 */
export class SiteAccess {
  private chain: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | undefined;
  private lastWarning = 0;

  constructor(
    private readonly options: {
      url: string;
      token: string;
      access: AccessList;
      moderation?: Moderation | undefined;
      ownerIds: () => string[];
      logger: Logger;
      /** Alguém entrou na waitlist agora. */
      onJoin?: (entry: { userId: string; name: string; number: number; reason: string }) => void;
      fetch?: typeof fetch;
    },
  ) {}

  start(): Promise<void> {
    this.options.access.onChange = () => void this.push();
    if (this.options.moderation) this.options.moderation.onBanChange = () => void this.push();
    return this.push();
  }

  /** Um envio de cada vez, na ordem das mudanças: o último sempre leva a lista mais nova. */
  push(): Promise<void> {
    this.chain = this.chain.then(async () => {
      let next = EVERY_MS;
      try {
        await this.send();
      } catch (error) {
        next = RETRY_MS;
        if (Date.now() - this.lastWarning > 600_000) {
          this.lastWarning = Date.now();
          this.options.logger.warn("Não consegui mandar a lista de acesso para o site", error);
        }
      }
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.push(), next);
      this.timer.unref?.();
    });
    return this.chain;
  }

  private async send(): Promise<void> {
    const { url, token, access, moderation, ownerIds, logger, onJoin } = this.options;
    const response = await (this.options.fetch ?? fetch)(url.replace(/\/$/, "") + "/api/bot/acesso", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify(await siteAccessBody(access, moderation, ownerIds())),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("O site respondeu " + response.status);
    const { novos } = (await response.json()) as { novos?: unknown };
    for (const entry of Array.isArray(novos) ? novos.slice(0, 500) : []) {
      const { id, nome, motivo, em } = (entry ?? {}) as Record<string, unknown>;
      if (typeof id !== "string" || !/^\d{17,20}$/.test(id)) continue;
      const { row, created } = await access.join(id, String(nome ?? ""), String(motivo ?? ""), Number(em) || Date.now());
      if (!created) continue;
      logger.info("[acesso] " + id + " entrou na waitlist (nº " + row.number + ")");
      onJoin?.({ userId: id, name: row.name, number: row.number ?? 0, reason: row.reason });
    }
  }
}
