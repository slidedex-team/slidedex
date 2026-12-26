import { HOENN_BADGES } from "../domain/badges.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SiteFeedEvent, SiteSighting, SiteTournament } from "../modules/site/SiteSync.js";
import { leaderPath } from "../modules/activity/links.js";
import type { RegionId } from "../domain/games.js";
import type { Catalog } from "./catalog.js";
import { html, type Html } from "./html.js";
import { EVENT_INFO, EVENT_KINDS, type EventKind } from "../modules/events/rules.js";

/** Os acontecimentos guardados no "Acontecendo" (os mais novos). */
const KEEP = 80;

/** Um acontecimento guardado: o que o bot mandou, com um id para o navegador não repetir. */
export type FeedRecord = SiteFeedEvent & { id: string };

/** O filtro de cada tipo no "Acontecendo": Capturas, Insígnias, Batalhas (o resto só aparece em Tudo). */
export type FeedGroup = "captura" | "insignia" | "batalha" | "outro";

/** O acontecimento como o navegador recebe: o texto já pronto (com os nomes que quem vê pode ver) e a imagem. */
export interface FeedEntry {
  id: string;
  at: number;
  grupo: FeedGroup;
  /** HTML já escapado (nomes em links para o perfil, o principal em negrito). */
  texto: string;
  detalhe: string;
  imagem: { pokemon: string } | { insignia: number; regiao?: "hoenn" } | { icone: string };
  /** O começo de um evento ou de uma aparição: o site avisa na hora (aviso: o texto pronto) e o mapa marca o lugar. */
  evento?: { nome: string; emoji: string; fim: number; mapa?: string; aviso?: string };
  /** O aviso na hora que leva a uma página (o torneio: abriu, começou uma rodada, acabou). */
  alerta?: { aviso: string; link: string; botao: string };
}

const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const userId = (value: unknown) => (typeof value === "string" && /^\d{5,25}$/.test(value) ? value : undefined);
const dex = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 500 ? value : undefined);
const short = (value: unknown, max = 60) => (typeof value === "string" ? value.slice(0, max) : undefined);
const guildId = (value: unknown) => (typeof value === "string" && /^\d{5,25}$/.test(value) ? value : undefined);
const mapId = (value: unknown) => (typeof value === "string" && /^MAP_[A-Z0-9_]{1,60}$/.test(value) ? value : undefined);
const tileOf = (value: unknown) => {
  const { mapa, x, y } = (value ?? {}) as Record<string, unknown>;
  const tile = (at: unknown): at is number => typeof at === "number" && Number.isInteger(at) && at >= 0 && at < 1000;
  return mapId(mapa) && tile(x) && tile(y) ? { mapa: mapId(mapa)!, x, y } : undefined;
};
const SIGHTING_STATES = ["apareceu", "capturou", "derrotou", "foi-embora"] as const;

/** Só quem é do servidor da aparição ou do torneio vê o aviso dele; o resto do "Acontecendo" é de todo mundo. */
export function feedVisible(record: SiteFeedEvent, guilds: Set<string>): boolean {
  return (record.tipo !== "aparicao" && record.tipo !== "torneio") || guilds.has(record.guildId);
}

const TOURNAMENT_STATES = ["inscricoes", "andamento", "fim"] as const;
const HOW = ["batalha", "wo", "bye", "sorteio", "ninguem"];

/** Confere os torneios que chegaram do bot (a chave inteira de cada servidor). */
export function parseTournaments(body: unknown): SiteTournament[] {
  const list = (body as { torneios?: unknown })?.torneios;
  if (!Array.isArray(list)) throw new Error("Esperava { torneios: [...] }");
  const time = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
  return list.slice(0, 50).flatMap((entry): SiteTournament[] => {
    const e = entry as Record<string, unknown>;
    const guild = guildId(e.guildId);
    const id = short(e.id, 30);
    const status = TOURNAMENT_STATES.includes(e.status as (typeof TOURNAMENT_STATES)[number]) ? (e.status as SiteTournament["status"]) : undefined;
    const closesAt = time(e.closesAt);
    if (!guild || !id || !status || closesAt === undefined) return [];
    const players = (Array.isArray(e.players) ? e.players : []).map(userId).filter((value): value is string => Boolean(value)).slice(0, 64);
    const known = new Set(players);
    const member = (value: unknown) => (typeof value === "string" && known.has(value) ? value : undefined);
    const rounds = (Array.isArray(e.rounds) ? e.rounds : []).slice(0, 8).map((round) =>
      (Array.isArray(round) ? round : []).slice(0, 32).flatMap((match) => {
        const m = match as Record<string, unknown>;
        const a = member(m.a);
        if (!a) return [];
        const b = m.b === null ? null : member(m.b);
        if (b === undefined) return [];
        const winner = m.winner === null ? null : member(m.winner);
        const how = typeof m.how === "string" && HOW.includes(m.how) ? m.how : undefined;
        const ready = (Array.isArray(m.ready) ? m.ready : []).map(member).filter((value): value is string => Boolean(value));
        return [{ a, b, ...(winner !== undefined ? { winner } : {}), ...(how ? { how } : {}), ready }];
      }),
    );
    const names = (e.nomes ?? {}) as Record<string, unknown>;
    const nomes = Object.fromEntries(players.map((player) => [player, short(names[player], 40) ?? "Treinador"]));
    const champion = member(e.champion);
    const runnerUp = member(e.runnerUp);
    const deadline = time(e.deadline);
    const endedAt = time(e.endedAt);
    return [{ id, guildId: guild, servidor: short(e.servidor, 60) ?? "Servidor", status, closesAt, ...(deadline !== undefined ? { deadline } : {}), ...(endedAt !== undefined ? { endedAt } : {}), ...(e.cancelled ? { cancelled: true } : {}), ...(champion ? { champion } : {}), ...(runnerUp ? { runnerUp } : {}), players, rounds, nomes }];
  });
}

/** A aparição como o navegador recebe: com o nome e o slug da espécie (a imagem e o link da Pokédex), sem o ID do servidor. */
export function sightingView(catalog: Catalog, { hoenn, guildId: _guildId, ...sighting }: SiteSighting, region: RegionId = "kanto"): Omit<SiteSighting, "guildId" | "hoenn"> & { slug: string; nome: string } {
  const species = catalog.data.species(sighting.especie);
  return { ...sighting, ...(region === "hoenn" ? hoenn : {}), slug: species?.name ?? "", nome: species?.displayName ?? "#" + sighting.especie };
}

/** Confere a lista de aparições de agora que chegou do bot. */
export function parseSightings(body: unknown): SiteSighting[] {
  const list = (body as { aparicoes?: unknown })?.aparicoes;
  if (!Array.isArray(list)) throw new Error("Esperava { aparicoes: [...] }");
  return list.slice(0, 50).flatMap((entry): SiteSighting[] => {
    const e = entry as Record<string, unknown>;
    const guild = guildId(e.guildId);
    const especie = dex(e.especie);
    const mapa = mapId(e.mapa);
    const lugar = short(e.lugar);
    const id = short(e.id, 30);
    const fim = typeof e.fim === "number" && Number.isFinite(e.fim) ? e.fim : undefined;
    if (!guild || !especie || !mapa || !lugar || !id || !fim) return [];
    const twin = e.hoenn as { lugar?: unknown; mapa?: unknown } | undefined;
    const there = short(twin?.lugar), thereMap = mapId(twin?.mapa);
    return [{ id, guildId: guild, especie, nivel: Math.max(1, Math.min(100, Number(e.nivel) || 1)), ...(e.shiny ? { shiny: true } : {}), lugar, mapa, ...(there && thereMap ? { hoenn: { lugar: there, mapa: thereMap } } : {}), hp: Math.max(0, Math.min(100, Math.round(Number(e.hp) || 0))), fim, ...(e.batalhando ? { batalhando: true } : {}), ...(e.raid ? { raid: true, inicio: typeof e.inicio === "number" && Number.isFinite(e.inicio) ? e.inicio : 0, treinadores: Math.max(0, Math.min(99, Math.trunc(Number(e.treinadores) || 0))) } : {}) }];
  });
}

/** Confere o que chegou do bot (só os tipos conhecidos, com os campos certos). */
export function parseFeedEvents(body: unknown): SiteFeedEvent[] {
  const list = (body as { eventos?: unknown })?.eventos;
  if (!Array.isArray(list)) throw new Error("Esperava { eventos: [...] }");
  return list.slice(0, 100).flatMap((entry): SiteFeedEvent[] => {
    const e = entry as Record<string, unknown>;
    const at = typeof e.at === "number" && Number.isFinite(e.at) ? e.at : Date.now();
    switch (e.tipo) {
      case "captura":
      case "recebeu":
      case "ovo": {
        const who = userId(e.userId);
        const especie = dex(e.especie);
        if (!who || !especie) return [];
        return [{ at, tipo: e.tipo, userId: who, especie, nivel: Math.max(1, Math.min(100, Number(e.nivel) || 1)), ...(e.shiny ? { shiny: true } : {}), ...(short(e.lugar) ? { lugar: short(e.lugar)! } : {}), ...(tileOf(e.ponto) ? { ponto: tileOf(e.ponto)! } : {}) }];
      }
      case "evolucao": {
        const who = userId(e.userId);
        const de = dex(e.de);
        const para = dex(e.para);
        return who && de && para ? [{ at, tipo: "evolucao", userId: who, de, para }] : [];
      }
      case "insignia": {
        const who = userId(e.userId);
        const insignia = Number(e.insignia);
        return who && insignia >= 1 && insignia <= 8 ? [{ at, tipo: "insignia", userId: who, insignia, ...(e.regiao === "hoenn" ? { regiao: "hoenn" as const } : {}) }] : [];
      }
      case "campeao": {
        const who = userId(e.userId);
        const especies = (Array.isArray(e.especies) ? e.especies : []).slice(0, 6).map(dex).filter((value): value is number => Boolean(value));
        return who ? [{ at, tipo: "campeao", userId: who, vezes: Math.max(1, Number(e.vezes) || 1), especies }] : [];
      }
      case "troca": {
        const side = (value: unknown) => {
          const s = value as Record<string, unknown> | undefined;
          const who = userId(s?.userId);
          const especie = dex(s?.especie);
          return who && especie ? { userId: who, especie } : undefined;
        };
        const a = side(e.a);
        const b = side(e.b);
        return a && b ? [{ at, tipo: "troca", a, b }] : [];
      }
      case "treinador": {
        const who = userId(e.userId);
        const treinador = short(e.treinador, 40);
        return who && treinador ? [{ at, tipo: "treinador", userId: who, treinador }] : [];
      }
      case "batalha": {
        const ids = (value: unknown) => (Array.isArray(value) ? value : []).slice(0, 4).map(userId).filter((value): value is string => Boolean(value));
        const vencedores = ids(e.vencedores);
        const perdedores = ids(e.perdedores);
        return vencedores.length && perdedores.length ? [{ at, tipo: "batalha", formato: short(e.formato, 40) ?? "batalha", vencedores, perdedores, empate: Boolean(e.empate) }] : [];
      }
      case "conquista": {
        const who = userId(e.userId);
        const titulo = short(e.titulo, 40);
        return who && titulo ? [{ at, tipo: "conquista", userId: who, titulo }] : [];
      }
      case "evento": {
        const evento = EVENT_KINDS.includes(e.evento as EventKind) ? (e.evento as EventKind) : undefined;
        const fim = typeof e.fim === "number" && Number.isFinite(e.fim) ? e.fim : undefined;
        const especie = dex(e.especie);
        const lugar = short(e.lugar);
        return evento && fim && fim > at ? [{ at, tipo: "evento", evento, fim, ...(especie ? { especie } : {}), ...(lugar ? { lugar } : {}) }] : [];
      }
      case "aparicao": {
        const guild = guildId(e.guildId);
        const estado = SIGHTING_STATES.includes(e.estado as (typeof SIGHTING_STATES)[number]) ? (e.estado as (typeof SIGHTING_STATES)[number]) : undefined;
        const especie = dex(e.especie);
        const lugar = short(e.lugar);
        const mapa = mapId(e.mapa);
        const fim = typeof e.fim === "number" && Number.isFinite(e.fim) ? e.fim : undefined;
        const who = userId(e.userId);
        if (!guild || !estado || !especie || !lugar || !mapa || !fim) return [];
        return [{ at, tipo: "aparicao", guildId: guild, estado, especie, nivel: Math.max(1, Math.min(100, Number(e.nivel) || 1)), lugar, mapa, fim, ...(who ? { userId: who } : {}), ...(e.shiny ? { shiny: true } : {}), ...(e.raid ? { raid: true } : {}), ...(e.raid && typeof e.inicio === "number" && Number.isFinite(e.inicio) ? { inicio: e.inicio } : {}) }];
      }
      case "torneio": {
        const guild = guildId(e.guildId);
        const estado = ["inscricoes", "rodada", "fim"].includes(e.estado as string) ? (e.estado as "inscricoes" | "rodada" | "fim") : undefined;
        const fim = typeof e.fim === "number" && Number.isFinite(e.fim) ? e.fim : undefined;
        const who = userId(e.userId);
        const rodada = short(e.rodada, 30);
        if (!guild || !estado) return [];
        return [{ at, tipo: "torneio", guildId: guild, estado, ...(rodada ? { rodada } : {}), ...(fim ? { fim } : {}), ...(who ? { userId: who } : {}) }];
      }
      default:
        return [];
    }
  });
}

/** Os acontecimentos mais novos (em memória e num arquivo, para sobreviver a um reinício do site). */
export class FeedStore {
  private list: FeedRecord[] = [];
  private timer: NodeJS.Timeout | undefined;
  /** Quem entrou agora (o site avisa na hora quem está com a página aberta). */
  onAdd: ((records: FeedRecord[]) => void) | undefined;
  /** As aparições de agora (a lista inteira que o bot mandou por último). */
  private sightingList: SiteSighting[] = [];
  onSightings: ((list: SiteSighting[]) => void) | undefined;
  /** Os torneios de agora de cada servidor (a lista inteira que o bot mandou por último). */
  private tournamentList: SiteTournament[] = [];
  onTournaments: ((list: SiteTournament[]) => void) | undefined;

  constructor(private readonly file: string | undefined) {
    if (!file) return;
    try {
      this.sightingList = parseSightings({ aparicoes: JSON.parse(readFileSync(this.sightingsFile()!, "utf8")) as unknown });
    } catch {
      // sem aparições guardadas
    }
    try {
      this.tournamentList = parseTournaments({ torneios: JSON.parse(readFileSync(file.replace(/(\.json)?$/, "-torneios.json"), "utf8")) as unknown });
    } catch {
      // sem torneios guardados
    }
    try {
      const saved = JSON.parse(readFileSync(file, "utf8")) as unknown;
      if (Array.isArray(saved)) this.list = parseFeedEvents({ eventos: saved }).map((event, index) => ({ ...event, id: String((saved[index] as { id?: unknown }).id ?? id()) }));
    } catch {
      // primeiro uso: ainda não tem arquivo
    }
  }

  /** Do mais novo para o mais velho. */
  all(): FeedRecord[] {
    return [...this.list].sort((a, b) => b.at - a.at);
  }

  /** As aparições que ainda não acabaram. */
  sightings(now = Date.now()): SiteSighting[] {
    return this.sightingList.filter((sighting) => sighting.fim > now);
  }

  putSightings(list: SiteSighting[]): number {
    this.sightingList = list;
    const file = this.sightingsFile();
    if (file) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(list));
    }
    this.onSightings?.(list);
    return list.length;
  }

  tournaments(): SiteTournament[] {
    return this.tournamentList;
  }

  putTournaments(list: SiteTournament[]): number {
    this.tournamentList = list;
    if (this.file) {
      const file = this.file.replace(/(\.json)?$/, "-torneios.json");
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(list));
    }
    this.onTournaments?.(list);
    return list.length;
  }

  private sightingsFile(): string | undefined {
    return this.file?.replace(/(\.json)?$/, "-aparicoes.json");
  }

  add(events: SiteFeedEvent[]): number {
    const added = events.map((event) => ({ ...event, id: id() }));
    if (!added.length) return 0;
    this.list = [...this.list, ...added].sort((a, b) => a.at - b.at).slice(-KEEP);
    this.persist();
    this.onAdd?.(added);
    return added.length;
  }

  private persist(): void {
    if (!this.file || this.timer) return;
    const file = this.file;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(this.list));
    }, 2000);
    this.timer.unref();
  }
}

const BADGES = [
  ["Boulder Badge", "Brock"],
  ["Cascade Badge", "Misty"],
  ["Thunder Badge", "Lt. Surge"],
  ["Rainbow Badge", "Erika"],
  ["Soul Badge", "Koga"],
  ["Marsh Badge", "Sabrina"],
  ["Volcano Badge", "Blaine"],
  ["Earth Badge", "Giovanni"],
] as const;

export const BADGE_NAMES = BADGES.map(([badge, leader]) => ({ badge, leader }));

/**
 * O texto de cada acontecimento para quem está vendo: o nome aparece (com o link do perfil) só para quem divide um
 * servidor com a pessoa; para os outros, "um treinador".
 */
export function feedEntry(catalog: Catalog, record: FeedRecord, name: (userId: string) => string | undefined, place: (label: string) => string | undefined = () => undefined): FeedEntry {
  const who = (userId: string, start = false): Html => {
    const known = name(userId);
    return known ? html`<a class="who" href="/perfil/${encodeURIComponent(known)}">${known}</a>` : html`${start ? "Um treinador" : "um treinador"}`;
  };
  const mon = (species: number) => catalog.data.species(species);
  const monName = (species: number) => mon(species)?.displayName ?? "#" + species;
  const slug = (species: number) => mon(species)?.name ?? "";
  /** O Pokémon leva à página dele na Pokédex; o principal vai em negrito. */
  const monLink = (species: number, bold = true): Html => {
    const name = bold ? html`<b>${monName(species)}</b>` : html`${monName(species)}`;
    return slug(species) ? html`<a class="mon" href="/pokedex/${slug(species)}">${name}</a>` : name;
  };
  /** O lugar leva ao mapa naquele ponto (quando o nome é de um lugar do mapa). */
  const placeLink = (label: string, tile?: { mapa: string; x: number; y: number }): Html => {
    const map = tile?.mapa ?? place(label);
    return map ? html`<a class="place" href="/mapa?local=${encodeURIComponent(map)}${tile ? "&x=" + tile.x + "&y=" + tile.y : ""}">${label}</a>` : html`${label}`;
  };
  const base = { id: record.id, at: record.at };
  switch (record.tipo) {
    case "captura":
    case "recebeu":
    case "ovo": {
      const verb = record.tipo === "captura" ? "capturou" : record.tipo === "recebeu" ? "recebeu" : "chocou um Ovo e nasceu";
      const article = record.tipo === "ovo" ? "" : " um";
      const where = record.tipo !== "ovo" && record.lugar ? html` em ${placeLink(record.lugar, record.ponto)}` : "";
      return { ...base, grupo: "captura", texto: html`${who(record.userId, true)} ${verb}${article} ${monLink(record.especie)}${where}`.value, detalhe: "Nv. " + record.nivel + (record.shiny ? " · shiny" : ""), imagem: { pokemon: slug(record.especie) } };
    }
    case "evolucao":
      return { ...base, grupo: "captura", texto: html`O ${monLink(record.de, false)} de ${who(record.userId)} evoluiu para ${monLink(record.para)}`.value, detalhe: "Evolução", imagem: { pokemon: slug(record.para) } };
    case "insignia": {
      const badge = (record.regiao ? HOENN_BADGES : BADGES)[record.insignia - 1] ?? ["insígnia " + record.insignia, "o líder"];
      const page = record.regiao ? undefined : leaderPath(record.insignia);
      const leader = page ? html`<a class="who" href="${page}">${badge[1]}</a>` : html`${badge[1]}`;
      return { ...base, grupo: "insignia", texto: html`${who(record.userId, true)} venceu ${leader} e ganhou a <b>${badge[0]}</b>`.value, detalhe: record.insignia + "ª insígnia", imagem: { insignia: record.insignia, ...(record.regiao ? { regiao: record.regiao } : {}) } };
    }
    case "campeao":
      return { ...base, grupo: "insignia", texto: html`${who(record.userId, true)} entrou no <b>Hall da Fama</b>`.value, detalhe: record.vezes > 1 ? "Pela " + record.vezes + "ª vez" : "Liga Pokémon vencida", imagem: { icone: "crown" } };
    case "troca":
      return { ...base, grupo: "outro", texto: html`${who(record.a.userId, true)} e ${who(record.b.userId)} trocaram ${monLink(record.a.especie)} por ${monLink(record.b.especie)}`.value, detalhe: "Troca", imagem: { icone: "repeat" } };
    case "treinador":
      return { ...base, grupo: "batalha", texto: html`${who(record.userId, true)} venceu <b>${record.treinador}</b>`.value, detalhe: "Batalha contra treinador", imagem: { icone: "swords" } };
    case "batalha": {
      const list = (ids: string[], first: boolean) => ids.map((entry, index) => html`${index ? " e " : ""}${who(entry, first && index === 0)}`);
      const verb = record.empate ? "empataram com" : record.vencedores.length > 1 ? "venceram" : "venceu";
      return { ...base, grupo: "batalha", texto: html`${list(record.vencedores, true)} ${verb} ${list(record.perdedores, false)}`.value, detalhe: record.formato, imagem: { icone: "swords" } };
    }
    case "conquista":
      return { ...base, grupo: "outro", texto: html`${who(record.userId, true)} desbloqueou a conquista <b>${record.titulo}</b>`.value, detalhe: "Conquista", imagem: { icone: "star" } };
    case "evento": {
      const info = EVENT_INFO[record.evento];
      const until = new Date(record.fim).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      const what = record.evento === "surto" && record.especie ? html` de ${monLink(record.especie)}${record.lugar ? html` em ${placeLink(record.lugar)}` : ""}` : "";
      const nome = info.name + (record.evento === "surto" && record.especie ? " de " + monName(record.especie) + (record.lugar ? " em " + record.lugar : "") : "");
      const mapa = record.evento === "surto" && record.lugar ? place(record.lugar) : undefined;
      return {
        ...base,
        grupo: "outro",
        texto: html`Começou o evento <b>${info.name}</b>${what}`.value,
        detalhe: "Evento até " + until,
        imagem: record.evento === "surto" && record.especie ? { pokemon: slug(record.especie) } : { icone: "sparkles" },
        evento: { nome, emoji: info.emoji, fim: record.fim, ...(mapa ? { mapa } : {}) },
      };
    }
    case "aparicao": {
      const until = new Date(record.fim).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      const label = (record.shiny ? "✨ " : "") + monName(record.especie);
      const imagem = { pokemon: slug(record.especie) };
      const marca = { nome: label + " Nv. " + record.nivel + " em " + record.lugar, emoji: record.raid ? "🔥" : "🌟", fim: record.fim, mapa: record.mapa };
      if (record.raid) {
        const opens = record.inicio ? new Date(record.inicio).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : undefined;
        if (record.estado === "apareceu")
          return {
            ...base,
            grupo: "batalha",
            texto: html`Uma raid de ${monLink(record.especie)} Nv. ${record.nivel} ${opens ? "começa às " + opens : "começou"} em ${placeLink(record.lugar)}`.value,
            detalhe: "Raid até " + until,
            imagem,
            evento: { ...marca, nome: "Raid de " + marca.nome, aviso: "🔥 Raid de " + label + " Nv. " + record.nivel + " em " + record.lugar + (opens ? ", às " + opens : "") + "! Vá até lá no jogo para entrar." },
          };
        if (record.estado === "foi-embora") return { ...base, grupo: "outro", texto: html`O ${monLink(record.especie)} da raid foi embora de ${placeLink(record.lugar)}`.value, detalhe: "Raid", imagem };
        return {
          ...base,
          grupo: "batalha",
          texto: html`${record.userId ? who(record.userId, true) : html`Um treinador`} deu o último golpe no ${monLink(record.especie)} da raid em ${placeLink(record.lugar)}`.value,
          detalhe: "Raid",
          imagem,
          evento: { nome: marca.nome, emoji: marca.emoji, fim: record.fim, aviso: "🎉 O " + label + " da raid foi derrotado!" },
        };
      }
      if (record.estado === "apareceu")
        return {
          ...base,
          grupo: "outro",
          texto: html`Um ${record.shiny ? "✨ " : ""}${monLink(record.especie)} Nv. ${record.nivel} apareceu em ${placeLink(record.lugar)} para o servidor`.value,
          detalhe: "Aparição até " + until,
          imagem,
          evento: { ...marca, aviso: "🌟 Um " + label + " Nv. " + record.nivel + " apareceu em " + record.lugar + "! Vá até lá no jogo para enfrentar." },
        };
      if (record.estado === "foi-embora") return { ...base, grupo: "outro", texto: html`O ${monLink(record.especie)} da aparição foi embora de ${placeLink(record.lugar)}`.value, detalhe: "Aparição", imagem };
      const verb = record.estado === "capturou" ? "capturou" : "derrotou";
      const winner = record.userId ? name(record.userId) : undefined;
      return {
        ...base,
        grupo: record.estado === "capturou" ? "captura" : "batalha",
        texto: html`${record.userId ? who(record.userId, true) : html`Um treinador`} ${verb} o ${monLink(record.especie)} da aparição em ${placeLink(record.lugar)}`.value,
        detalhe: "Aparição",
        imagem,
        evento: { nome: marca.nome, emoji: marca.emoji, fim: record.fim, aviso: (record.estado === "capturou" ? "🎉 " : "⚔️ ") + (winner ?? "Um treinador") + " " + verb + " o " + label + " da aparição!" },
      };
    }
    case "torneio": {
      const at = (time: number) => new Date(time).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      const imagem = { icone: "trophy" };
      if (record.estado === "inscricoes")
        return {
          ...base,
          grupo: "outro",
          texto: html`As inscrições do <b>torneio</b> do servidor abriram`.value,
          detalhe: record.fim ? "Torneio · começa às " + at(record.fim) : "Torneio",
          imagem,
          alerta: { aviso: "🏆 As inscrições do torneio abriram! Entre com .torneio entrar" + (record.fim ? " até " + at(record.fim) : "") + ".", link: "/torneio", botao: "Ver o torneio" },
        };
      if (record.estado === "rodada")
        return {
          ...base,
          grupo: "batalha",
          texto: html`Começou a <b>${record.rodada ?? "rodada"}</b> do torneio do servidor`.value,
          detalhe: "Torneio",
          imagem,
          alerta: { aviso: "🏆 Começou a " + (record.rodada ?? "rodada") + " do torneio! Veja a sua partida na chave.", link: "/torneio", botao: "Ver a chave" },
        };
      const champion = record.userId ? name(record.userId) : undefined;
      return {
        ...base,
        grupo: "batalha",
        texto: record.userId ? html`${who(record.userId, true)} é o campeão do <b>torneio</b> do servidor!`.value : html`O <b>torneio</b> do servidor acabou sem campeão`.value,
        detalhe: "Torneio",
        imagem,
        alerta: { aviso: record.userId ? "🏆 " + (champion ?? "Um treinador") + " é o campeão do torneio!" : "🏆 O torneio acabou sem campeão.", link: "/torneio", botao: "Ver a chave" },
      };
    }
  }
}
