import type { UsageRepository } from "../../db/repositories/UsageRepository.js";
import { dayKey } from "../chat/rules.js";

/** A chave de um comando de prefixo: "comando:jogar". */
export function commandKey(name: string): string {
  return "comando:" + name;
}

/**
 * A chave de um botão, menu ou janela: o prefixo do customId e a ação (o primeiro pedaço que é uma palavra, não o ID
 * de quem clicou nem um valor): "botao:jg.sight".
 */
export function componentKey(prefix: string, args: readonly string[]): string {
  const action = args.find((arg) => /^[a-z][a-z0-9-]{0,23}$/i.test(arg));
  return "botao:" + prefix + (action ? "." + action.toLowerCase() : "");
}

/** O nome que o .adm uso mostra (os conhecidos têm nome; o resto aparece como veio). */
const PREFIX_NAMES: Record<string, string> = {
  jg: "Jogo",
  dex: "Pokédex",
  ajd: "Ajuda",
  cmds: "Ajuda",
  admajuda: "Ajuda do .adm",
  mg: "Minijogo",
  troca: "Troca",
  mail: "Carta",
  held: "Item segurado",
  mgift: "Mystery Gift",
  uchat: "Union Room",
  tmap: "Mapa",
  evento: "Evento",
};
const ACTION_NAMES: Record<string, string> = {
  "jg.go": "menu Para onde ir",
  "jg.walk": "setas",
  "jg.grass": "Procurar no mato",
  "jg.field": "menu do jogo",
  "jg.sight": "Enfrentar aparição",
  "jg.raid": "Entrar na raid",
  "jg.raidxp": "Receber a EXP da raid",
  "jg.fight": "Batalhar",
  "jg.after": "Continuar depois da batalha",
};
const SITE_NAMES: Record<string, string> = {
  partir: "viajar",
  cancelar: "cancelar a viagem",
  continuar: "continuar a viagem",
  repel: "Repel na viagem",
  fila: "fila de destinos",
  limparfila: "limpar a fila",
  visual: "salvar o visual",
};

export function usageLabel(key: string, prefix: string): string {
  const [kind, rest = ""] = key.split(/:(.*)/s);
  if (kind === "comando") return "`" + prefix + rest + "`";
  if (kind === "site") return "Site: " + (SITE_NAMES[rest] ?? rest);
  if (kind === "chat") return "Mensagens no chat";
  const [group = "", action] = rest.split(".");
  const name = PREFIX_NAMES[group];
  if (!name) return "`" + rest + "`";
  return name + (action ? ": " + (ACTION_NAMES[rest] ?? action) : "");
}

/**
 * Conta o uso em memória e grava no banco de minuto em minuto (um clique não vira uma escrita no banco). Se a gravação
 * falha, as contagens voltam para a próxima.
 */
export class UsageTracker {
  private counts = new Map<string, number>();
  private users = new Set<string>();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(readonly repository: UsageRepository) {}

  record(key: string, userId?: string, now = Date.now()): void {
    const day = dayKey(now);
    const id = day + "|" + key;
    this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
    if (userId) this.users.add(day + "|" + userId);
  }

  start(ms = 60_000): void {
    this.timer ??= setInterval(() => void this.flush().catch(() => undefined), ms);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  async flush(): Promise<void> {
    const counts = this.counts;
    const users = this.users;
    if (!counts.size && !users.size) return;
    this.counts = new Map();
    this.users = new Set();
    const split = (id: string) => [id.slice(0, 10), id.slice(11)] as const;
    try {
      await this.repository.add(
        [...counts].map(([id, count]) => ({ day: split(id)[0], key: split(id)[1], count })),
        [...users].map((id) => ({ day: split(id)[0], userId: split(id)[1] })),
      );
    } catch (error) {
      for (const [id, count] of counts) this.counts.set(id, (this.counts.get(id) ?? 0) + count);
      for (const id of users) this.users.add(id);
      throw error;
    }
  }
}
