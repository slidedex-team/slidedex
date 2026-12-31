import type { Logger } from "../../core/logger.js";
import type { CampaignRow } from "../../db/schema.js";
import { inRegion, regionOf } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import type { RankingStats } from "../../db/repositories/TrainerRepository.js";
import type { AchievementStats, MissionKind } from "../missions/rules.js";
import type { PokemonType } from "../../domain/types.js";
import type { CampaignState, FieldAbilities } from "../campaign/state.js";
import type { Condition } from "../campaign/condition.js";
import { parseLook, parseRedLook } from "../look/catalog.js";

/** O que o site precisa para montar a viagem: golpes de campo e Repels da mochila, e se já há canal do jogo. */
export interface SiteTravel {
  abilities: FieldAbilities;
  repels: { item: string; label: string; count: number }[];
  /** O jogador já abriu o jogo num canal (os avisos da viagem vão para lá). */
  channel: boolean;
  /** Como está tudo (o .estado): Repel, veneno, HP da equipe, ovos, Safari Zone e Day-Care. Só o próprio jogador vê. */
  condition?: Condition;
  /** Os mapas fechados pela moderação para ele (no servidor da viagem): o caminho do site desvia deles como o do bot. */
  closed?: string[];
}

/**
 * A cena do mapa em que o jogador está (vale só até ele sair do mapa, como no jogo): quem o removeobject tirou e o
 * addobject pôs (a Arvorezinha cortada, a pedra quebrada), onde pessoas e pedras do Strength foram parar, os blocos
 * trocados por setmetatile (portas abertas) e os itens escondidos que o Itemfinder já mostrou.
 */
export type SiteScene = Pick<CampaignState["session"], "objects" | "hidden" | "shown" | "tiles" | "revealed" | "moves" | "facing" | "rematches">;

/** Os campos do save que o site recebe. */
export type SiteState = Pick<CampaignState, "map" | "player" | "flags" | "vars" | "objectPerm" | "visited" | "surfing" | "journey" | "options" | "look" | "edition" | "region" | "bike" | "bikeOff"> & {
  session?: SiteScene;
  /** Hoenn: a Berry e a fase de cada árvore (os minutos ficam no bot). */
  berryTrees?: Record<string, { berry: string; stage: number }>;
};

/** Só o que muda o mapa na cena (nada quando o mapa está como o jogo carrega). */
export function siteScene(session: CampaignState["session"] | undefined): SiteScene | undefined {
  if (!session) return undefined;
  const scene: SiteScene = { objects: session.objects ?? {}, hidden: session.hidden ?? [], shown: session.shown ?? [] };
  if (session.tiles && Object.keys(session.tiles).length) scene.tiles = session.tiles;
  if (session.revealed?.length) scene.revealed = session.revealed;
  if (session.moves?.length) scene.moves = session.moves;
  if (session.facing?.length) scene.facing = session.facing;
  if (session.rematches && Object.keys(session.rematches).length) scene.rematches = session.rematches;
  const empty = !Object.keys(scene.objects).length && !scene.hidden.length && !scene.shown.length && !scene.tiles && !scene.revealed && !scene.moves && !scene.rematches;
  return empty ? undefined : scene;
}

/**
 * O que o jogador está fazendo agora, para o balão em cima do boneco no mapa do site: em batalha (contra um selvagem,
 * um treinador ou outro jogador), numa troca, na loja, no PC, num minijogo ou lendo uma mensagem do jogo.
 */
export type SiteActivity = "selvagem" | "treinador" | "jogador" | "troca" | "loja" | "pc" | "minijogo" | "lendo";

export function siteActivity(state: CampaignState): SiteActivity | undefined {
  if (state.battle && !state.battleResult) return state.battle.kind === "wild" ? "selvagem" : "treinador";
  const pause = state.script?.pause;
  const link = state.link?.mode ?? (pause?.kind === "link" ? (pause.mode === "trade" ? "trade" : pause.format) : undefined);
  if (link) return link === "trade" ? "troca" : "jogador";
  if (pause?.kind === "mart") return "loja";
  if (pause?.kind === "pc") return "pc";
  if (pause?.kind === "minigame" || pause?.kind === "slots") return "minijogo";
  return state.script ? "lendo" : undefined;
}

/** Um Pokémon da equipe como o perfil do site mostra (a espécie, o nível e o PS). */
export interface SiteMon {
  species: number;
  level: number;
  hp: number;
  maxHp: number;
  nickname?: string;
  /** A forma, quando a espécie tem mais de uma (a letra do Unown, a do Deoxys). */
  form?: string;
  shiny?: boolean;
  egg?: boolean;
}

/**
 * O perfil público e o ranking do site (o que o bot já tem no banco): os números do cartão de treinador, a equipe, as
 * conquistas, a Pokédex e os pontos da semana do chat em cada servidor.
 */
export interface SiteProfile {
  trainerId: number;
  startedAt: number;
  ranking: Omit<RankingStats, "userId" | "female" | "look" | "chatWeek" | "season">;
  /** A conquista escolhida como título no cartão. */
  title: string | null;
  achievements: string[];
  progress: AchievementStats;
  /** A semana do chat (AAAA-MM-DD da segunda) e os pontos em cada servidor nela. */
  chat: { week: string; points: Record<string, number>; streak: number };
  /** A temporada (AAAA-MM) e os pontos nela. */
  season: { key: string; points: number };
  team: SiteMon[];
  /** As espécies capturadas (a Pokédex). */
  caught: number[];
  /** A primeira entrada no Hall of Fame: quando e com quem. */
  champion?: { at: string; playMs?: number; species: number[] };
  /** As missões de agora (o dia e a semana de Brasília), com o progresso: o mapa do site marca onde dá para cumprir. */
  missions?: { day: string; week: string; list: SiteMission[] };
}

/** Uma missão do dia ou da semana como o site recebe. */
export interface SiteMission {
  id: string;
  periodo: "dia" | "semana";
  kind: MissionKind;
  target: number;
  progress: number;
  done: boolean;
  /** catch-type: o tipo; featured: a espécie. */
  type?: PokemonType;
  species?: number;
}

/** Um acontecimento que vai para o "Acontecendo" do site (o mesmo do canal de atividade, só os dados). */
export type SiteFeedEvent = { at: number } & (
  | { tipo: "captura" | "recebeu" | "ovo"; userId: string; especie: number; nivel: number; shiny?: boolean; lugar?: string; /** o bloco do mapa onde foi */ ponto?: { mapa: string; x: number; y: number } }
  | { tipo: "evolucao"; userId: string; de: number; para: number }
  | { tipo: "insignia"; userId: string; insignia: number; regiao?: "hoenn" }
  | { tipo: "campeao"; userId: string; vezes: number; especies: number[] }
  | { tipo: "troca"; a: { userId: string; especie: number }; b: { userId: string; especie: number } }
  | { tipo: "treinador"; userId: string; treinador: string }
  | { tipo: "batalha"; formato: string; vencedores: string[]; perdedores: string[]; empate: boolean }
  | { tipo: "conquista"; userId: string; titulo: string }
  /** um evento começou (Surto, Chuva de Brilho, EXP em Dobro): até quando, e no Surto a espécie e o lugar */
  | { tipo: "evento"; evento: "surto" | "brilho" | "experiencia"; fim: number; especie?: number; lugar?: string }
  /** o torneio do servidor: abriu as inscrições, começou uma rodada ou acabou (com o campeão); só quem é do servidor vê */
  | { tipo: "torneio"; guildId: string; estado: "inscricoes" | "rodada" | "fim"; rodada?: string; fim?: number; userId?: string }
  /** uma aparição do servidor: começou, ou acabou (quem capturou ou derrotou, ou foi embora); só quem é do servidor vê */
  | { tipo: "aparicao"; guildId: string; estado: "apareceu" | "capturou" | "derrotou" | "foi-embora"; especie: number; nivel: number; lugar: string; mapa: string; fim: number; userId?: string; shiny?: boolean; /** é uma raid (com o começo, se ainda não abriu) */ raid?: boolean; inicio?: number }
);

/** Uma aparição de agora, como o mapa do site mostra (o HP em porcentagem). */
export interface SiteSighting {
  id: string;
  guildId: string;
  especie: number;
  nivel: number;
  shiny?: boolean;
  lugar: string;
  mapa: string;
  /** onde quem joga em Hoenn encontra ele */
  hoenn?: { lugar: string; mapa: string };
  hp: number;
  fim: number;
  /** alguém está batalhando com ele agora */
  batalhando?: boolean;
  /** é o chefe da raid: quando ela abre e quantos treinadores estão na batalha */
  raid?: boolean;
  inicio?: number;
  treinadores?: number;
}

/** O torneio de um servidor como o site mostra: a chave, as partidas e os nomes de quem joga (o nome no servidor). */
export interface SiteTournament {
  id: string;
  guildId: string;
  servidor: string;
  status: "inscricoes" | "andamento" | "fim";
  closesAt: number;
  deadline?: number;
  endedAt?: number;
  cancelled?: boolean;
  champion?: string;
  runnerUp?: string;
  players: string[];
  rounds: { a: string; b: string | null; winner?: string | null; how?: string; ready: string[] }[][];
  nomes: Record<string, string>;
}

/** O que o site precisa de cada jogador para desenhar o mapa no ponto da história dele. */
export interface SitePlayer {
  userId: string;
  name: string;
  female: boolean;
  /** Servidores em que o bot vê o jogador (o site só mostra o nome para quem divide algum). */
  guilds: string[];
  updatedAt: number;
  state: SiteState;
  activity?: SiteActivity;
  travel?: SiteTravel;
  profile?: SiteProfile;
  /** A região em que a pessoa joga agora, quando não é Kanto: o mapa dela no site é o de lá. */
  active?: "hoenn";
}

export interface SiteSyncSource {
  campaign(userId: string): Promise<CampaignRow | undefined>;
  campaigns(): Promise<CampaignRow[]>;
  female(userId: string): Promise<boolean>;
  /** Nome no Discord e servidores em comum com o bot. */
  profile?(userId: string): Promise<{ name: string; guilds: string[] }>;
  /** Golpes de campo e Repels (a viagem pelo site). */
  travel?(row: CampaignRow): Promise<SiteTravel>;
  /** O perfil público e os números do ranking. */
  stats?(row: CampaignRow): Promise<SiteProfile>;
}

export function sitePlayer(row: CampaignRow, female: boolean, profile: { name: string; guilds: string[] } = { name: "", guilds: [] }, travel?: SiteTravel, stats?: SiteProfile): SitePlayer {
  const { map, player, flags, vars, objectPerm, visited, surfing, journey, options, edition, region, bike, bikeOff, berryTrees } = row.state;
  // o visual da Leaf ou o do Red (só as cores); o código de antes, de texto, não vale mais
  const look = female ? parseLook(row.state.look) : parseRedLook(row.state.look);
  const activity = siteActivity(row.state);
  const scene = siteScene(row.state.session);
  return {
    userId: row.userId,
    name: profile.name,
    female,
    guilds: profile.guilds,
    updatedAt: row.updatedAt.getTime(),
    state: { map, player, flags, vars, objectPerm, ...(visited ? { visited } : {}), ...(surfing ? { surfing } : {}), ...(journey ? { journey } : {}), ...(options?.dodgeTrainers ? { options: { dodgeTrainers: true } } : {}), ...(look ? { look } : {}), ...(edition ? { edition } : {}), ...(scene ? { session: scene } : {}), ...(region ? { region, ...(bike ? { bike } : {}), ...(bikeOff ? { bikeOff } : {}), ...(berryTrees ? { berryTrees: Object.fromEntries(Object.entries(berryTrees).map(([id, { berry, stage }]) => [id, { berry, stage }])) } : {}) } : {}) },
    ...(activity ? { activity } : {}),
    ...(travel ? { travel } : {}),
    ...(stats ? { profile: stats } : {}),
  };
}

/** Quanto vai em cada envio: longe do limite do site (BOT_BODY, em site/http.ts), mesmo com todo mundo no fim do jogo. */
const SEND_BYTES = 2_000_000;

/** Os jogadores em envios que cabem num pedido (um save grande demais vai sozinho). */
export function siteBatches(players: SitePlayer[], limit = SEND_BYTES): SitePlayer[][] {
  const batches: SitePlayer[][] = [];
  let size = Infinity;
  for (const player of players) {
    const bytes = Buffer.byteLength(JSON.stringify(player));
    if (size + bytes > limit || batches.at(-1)!.length >= 200) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)!.push(player);
    size += bytes;
  }
  return batches;
}

/** Manda o progresso da campanha para o site (protegido por um token que só o bot e o site conhecem). */
export class SiteSync {
  private readonly pending = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  /** Um envio de cada vez, na ordem dos salvamentos. */
  private chain: Promise<void> = Promise.resolve();
  /** Espera até a próxima tentativa (dobra a cada falha seguida; o site fora do ar não leva a um envio por save). */
  private retryMs = 0;
  /** Os acontecimentos que ainda vão para o "Acontecendo" do site (os mais novos, se o site ficar fora do ar). */
  private events: SiteFeedEvent[] = [];
  private eventTimer: NodeJS.Timeout | undefined;
  /** As aparições de agora que ainda vão para o site (só a lista mais nova importa). */
  private sightingList: SiteSighting[] | undefined;
  private sightingTimer: NodeJS.Timeout | undefined;
  /** Os torneios de agora (a lista inteira; só a mais nova importa). */
  private tournamentList: SiteTournament[] | undefined;
  private tournamentTimer: NodeJS.Timeout | undefined;

  constructor(
    private readonly options: { url: string; token: string; source: SiteSyncSource; logger: Logger; delayMs?: number; retryMs?: number; fetch?: typeof fetch },
  ) {}

  /**
   * Chamado a cada vez que a campanha é salva: manda logo (o site mostra na hora), juntando os salvamentos que chegam
   * juntos (uma ação do jogo salva mais de uma vez) num envio só.
   */
  notify(userId: string): void {
    this.pending.add(userId);
    this.schedule(this.options.delayMs ?? 150);
  }

  private schedule(ms: number): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, ms);
    this.timer.unref?.();
  }

  /** Manda agora o que está na fila (depois do envio que já está indo, se houver). */
  flush(): Promise<void> {
    this.chain = this.chain.then(() => this.sendPending());
    return this.chain;
  }

  private async sendPending(): Promise<void> {
    const ids = [...this.pending];
    this.pending.clear();
    if (!ids.length) return;
    try {
      for (const batch of siteBatches(await this.saves(ids))) await this.send(batch);
      if (this.retryMs) this.options.logger.info("O site voltou: progresso enviado de novo.");
      this.retryMs = 0;
    } catch (error) {
      // o site reiniciando (503) ou fora do ar: tenta de novo sozinho, com o estado mais novo, e avisa uma vez só
      for (const id of ids) this.pending.add(id);
      if (!this.retryMs) this.options.logger.warn("Não consegui mandar o progresso para o site (tento de novo sozinho)", error);
      this.retryMs = Math.min(30_000, this.retryMs ? this.retryMs * 2 : (this.options.retryMs ?? 1000));
      this.schedule(this.retryMs);
    }
  }

  /** O mapa do trajeto que falta (desenhado pelo site), mandando antes o progresso desse jogador se ele estava na fila. */
  async routeImage(userId: string): Promise<Buffer | undefined> {
    try {
      if (this.pending.has(userId)) await this.flush();
      const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/img/viagem/" + userId + ".png", {
        headers: { authorization: "Bearer " + this.options.token },
        signal: AbortSignal.timeout(15_000),
      });
      return response.ok ? Buffer.from(await response.arrayBuffer()) : undefined;
    } catch (error) {
      this.options.logger.warn("Não consegui buscar o mapa da viagem no site", error);
      return undefined;
    }
  }

  /** Ao ligar o bot: manda todo mundo (o site pode ter reiniciado sem os dados). empty: a lista vale mesmo sem ninguém (os jogos foram zerados). */
  async pushAll(empty = false): Promise<number> {
    const { source } = this.options;
    const at = Date.now();
    const kanto = await this.players(await inRegion("kanto", () => source.campaigns()), "kanto");
    const hoenn = await this.players((await inRegion("hoenn", () => source.campaigns())).filter((row) => regionOf(row.userId) === "hoenn"), "hoenn");
    const players = [...kanto, ...hoenn];
    for (const batch of siteBatches(players)) await this.send(batch);
    // a lista de quem tem save em cada região: o site esquece os que foram apagados (ele guarda o último que recebeu)
    if (players.length || empty) await this.send([], { at, kanto: kanto.map((player) => player.userId), hoenn: hoenn.map((player) => player.userId) });
    return players.length;
  }

  /** Os saves de uma região: tudo o que a fonte lê (mochila, equipe, Pokédex) é o daquele save. */
  private players(rows: CampaignRow[], region: RegionId): Promise<SitePlayer[]> {
    const { source } = this.options;
    return Promise.all(
      rows.map(async (row) => {
        const active = regionOf(row.userId);
        const player = await inRegion(region, async () =>
          sitePlayer(row, await source.female(row.userId), await source.profile?.(row.userId).catch(() => undefined), await source.travel?.(row).catch(() => undefined), await source.stats?.(row).catch(() => undefined)),
        );
        return { ...player, ...(active === "hoenn" ? { active } : {}) };
      }),
    );
  }

  /** O save de Kanto de cada um e, de quem joga em Hoenn agora, o de Hoenn também. */
  private async saves(ids: string[]): Promise<SitePlayer[]> {
    const { source } = this.options;
    const lists = await Promise.all(
      (["kanto", "hoenn"] as const).map(async (region) => {
        const wanted = region === "kanto" ? ids : ids.filter((id) => regionOf(id) === region);
        const rows = await Promise.all(wanted.map((id) => inRegion(region, () => source.campaign(id))));
        return this.players(rows.filter((row): row is CampaignRow => Boolean(row)), region);
      }),
    );
    return lists.flat();
  }

  /** Um acontecimento para o "Acontecendo" do site: vai junto com os que chegarem logo depois, num envio só. */
  event(event: SiteFeedEvent): void {
    this.events.push(event);
    if (this.events.length > 100) this.events.splice(0, this.events.length - 100);
    this.scheduleEvents(this.options.delayMs ?? 300);
  }

  /** As aparições de agora (a lista inteira): vai logo, e a mais nova substitui a que ainda não foi. */
  sightings(list: SiteSighting[]): void {
    this.sightingList = list;
    this.scheduleSightings(this.options.delayMs ?? 300);
  }

  /** Os torneios de agora (a lista inteira): vai logo, e a mais nova substitui a que ainda não foi. */
  tournaments(list: SiteTournament[]): void {
    this.tournamentList = list;
    this.scheduleTournaments(this.options.delayMs ?? 300);
  }

  private scheduleTournaments(ms: number): void {
    if (this.tournamentTimer) return;
    this.tournamentTimer = setTimeout(() => {
      this.tournamentTimer = undefined;
      void this.sendTournaments();
    }, ms);
    this.tournamentTimer.unref?.();
  }

  async sendTournaments(): Promise<void> {
    const list = this.tournamentList;
    if (!list) return;
    this.tournamentList = undefined;
    try {
      const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/api/bot/torneios", {
        method: "POST",
        headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" },
        body: JSON.stringify({ torneios: list }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("O site respondeu " + response.status);
    } catch {
      this.tournamentList ??= list;
      this.scheduleTournaments(Math.max(this.options.retryMs ?? 1000, 5000));
    }
  }

  private scheduleSightings(ms: number): void {
    if (this.sightingTimer) return;
    this.sightingTimer = setTimeout(() => {
      this.sightingTimer = undefined;
      void this.sendSightings();
    }, ms);
    this.sightingTimer.unref?.();
  }

  async sendSightings(): Promise<void> {
    const list = this.sightingList;
    if (!list) return;
    this.sightingList = undefined;
    try {
      const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/api/bot/aparicoes", {
        method: "POST",
        headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" },
        body: JSON.stringify({ aparicoes: list }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("O site respondeu " + response.status);
    } catch {
      this.sightingList ??= list;
      this.scheduleSightings(Math.max(this.options.retryMs ?? 1000, 5000));
    }
  }

  private scheduleEvents(ms: number): void {
    if (this.eventTimer) return;
    this.eventTimer = setTimeout(() => {
      this.eventTimer = undefined;
      void this.sendEvents();
    }, ms);
    this.eventTimer.unref?.();
  }

  /** Manda os acontecimentos guardados; com o site fora do ar, tenta de novo em alguns segundos. */
  async sendEvents(): Promise<void> {
    const batch = this.events;
    if (!batch.length) return;
    this.events = [];
    try {
      const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/api/bot/eventos", {
        method: "POST",
        headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" },
        body: JSON.stringify({ eventos: batch }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("O site respondeu " + response.status);
    } catch {
      this.events = [...batch, ...this.events].slice(-100);
      this.scheduleEvents(Math.max(this.options.retryMs ?? 1000, 5000));
    }
  }

  private async send(players: SitePlayer[], saves?: { at: number } & Record<RegionId, string[]>): Promise<void> {
    if (!players.length && !saves) return;
    const response = await (this.options.fetch ?? fetch)(this.options.url.replace(/\/$/, "") + "/api/sincronizar", {
      method: "POST",
      headers: { authorization: "Bearer " + this.options.token, "content-type": "application/json" },
      body: JSON.stringify({ players, ...(saves ? { saves } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("O site respondeu " + response.status);
  }
}
