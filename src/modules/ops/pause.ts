import type { RoomRepository } from "../../db/repositories/RoomRepository.js";

/** O que dá para pausar com o .adm pausar: o nome no aviso, o verbo e o que para de verdade (a ajuda do dono). */
export const PAUSABLE = {
  tudo: { label: "O SlideDex", stopped: "está em manutenção", what: "comandos, botões, conversa, eventos e pedidos do site de todo mundo (menos do dono do bot)" },
  batalhas: { label: "As batalhas entre jogadores", stopped: "estão pausadas", what: "salas novas de batalha entre jogadores (as que já começaram terminam)" },
  trocas: { label: "As trocas", stopped: "estão pausadas", what: "trocas novas e as abertas, que só dá para cancelar" },
  minijogos: { label: "Os minijogos em grupo", stopped: "estão pausados", what: "salas novas de minijogo e de Concurso" },
  eventos: { label: "Os eventos", stopped: "estão pausados", what: "raids, aparições, torneio, Hora do Rush e avisos de evento (nada novo começa e ninguém novo entra)" },
  avisos: { label: "Os avisos nos canais", stopped: "estão pausados", what: "tudo o que o bot posta sozinho no Acontecendo e no Selvagens: capturas, insígnias, raids, aparições, eventos, Hora do Rush e pódios (raid e aparição novas nem começam)" },
  presentes: { label: "A retirada de presentes", stopped: "está pausada", what: "presentes do PC e Mystery Gift (nada se perde)" },
  cadastro: { label: "O cadastro de novos treinadores", stopped: "está pausado", what: "gente nova começando o jogo" },
  site: { label: "O que se faz pelo site", stopped: "está pausado", what: "viagem, Pokémon Box, visual e convites feitos no site (as páginas continuam abrindo)" },
} as const;

export type Pausable = keyof typeof PAUSABLE;

export interface Pause {
  by: string;
  at: number;
  until?: number;
  reason?: string;
}

const ID = "pausas";
const FOREVER = 100 * 365 * 86_400_000;

/**
 * As pausas de emergência do dono do bot (.adm pausar), sem desligar nada: guardadas no banco (continuam depois de um
 * reinício) e numa cópia em memória, porque todo comando e clique passa por aqui.
 */
export class Pauses {
  private readonly entries = new Map<Pausable, Pause>();
  private loading: Promise<void> | undefined;

  constructor(private readonly rooms?: RoomRepository) {}

  private load(): Promise<void> {
    this.loading ??= (async () => {
      const saved = (await this.rooms?.get<Partial<Record<Pausable, Pause>>>("config", ID)) ?? {};
      for (const [name, pause] of Object.entries(saved)) if (Object.hasOwn(PAUSABLE, name)) this.entries.set(name as Pausable, pause);
    })().catch((error: unknown) => {
      this.loading = undefined;
      throw error;
    });
    return this.loading;
  }

  private async persist(entries: Map<Pausable, Pause>): Promise<void> {
    await this.rooms?.save("config", ID, Object.fromEntries(entries), Date.now() + FOREVER);
    this.entries.clear();
    for (const [name, pause] of entries) this.entries.set(name, pause);
  }

  /** As pausas valendo agora. */
  async active(now = Date.now()): Promise<Map<Pausable, Pause>> {
    await this.load();
    return new Map([...this.entries].filter(([, pause]) => pause.until === undefined || pause.until > now));
  }

  async pause(name: Pausable, pause: Pause): Promise<void> {
    await this.persist((await this.active(pause.at)).set(name, pause));
  }

  /** Tira a pausa (tudo: todas). Devolve as que saíram. */
  async resume(name: Pausable, now = Date.now()): Promise<Pausable[]> {
    const entries = await this.active(now);
    const gone = name === "tudo" ? [...entries.keys()] : entries.has(name) ? [name] : [];
    for (const entry of gone) entries.delete(entry);
    if (gone.length) await this.persist(entries);
    return gone;
  }
}

/** O aviso para quem esbarra numa pausa. */
export function pauseText(name: Pausable, pause: Pause): string {
  const { label, stopped } = PAUSABLE[name];
  const back = pause.until ? " e " + (stopped.startsWith("estão") ? "voltam" : "volta") + " <t:" + Math.floor(pause.until / 1000) + ":R>" : " por enquanto";
  return "⏸️ " + label + " " + stopped + back + "." + (pause.reason ? " " + pause.reason : "") + " O seu progresso está guardado.";
}

type Pausing = { pauses?: Pauses; permissions?: { isOwner(userId: string): boolean } };

/**
 * O motivo para não começar isso agora (undefined: pode). Uma pausa de tudo vale para cada parte. O dono do bot passa,
 * para testar o conserto antes de voltar. Se o banco falhar, nada fica pausado.
 */
export async function pauseBlock(container: Pausing, name: Pausable, userId?: string, now = Date.now()): Promise<string | undefined> {
  const { pauses, permissions } = container;
  if (!pauses || (userId && permissions?.isOwner(userId))) return undefined;
  const active = await pauses.active(now).catch(() => undefined);
  for (const entry of ["tudo", name] as const) {
    const pause = active?.get(entry);
    if (pause) return pauseText(entry, pause);
  }
  return undefined;
}

/** Nenhuma raid, aparição, Hora do Rush ou aviso de evento começa: os eventos ou os avisos nos canais estão pausados. */
export const newsBlock = async (container: Pausing): Promise<string | undefined> => (await pauseBlock(container, "eventos")) ?? (await pauseBlock(container, "avisos"));
