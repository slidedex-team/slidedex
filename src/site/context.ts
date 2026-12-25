import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { SiteResult } from "../modules/site/SiteRequests.js";
import { authConfig, memberGuilds, readSession, SESSION_COOKIE, type AuthConfig, type SiteUser } from "./auth.js";
import type { Access, AccessStore } from "./access.js";
import type { Catalog } from "./catalog.js";
import type { FeedStore } from "./feed.js";
import { createLimits, type Limits } from "./guard.js";
import type { SiteRequest } from "./http.js";
import { EventBus } from "./live.js";
import type { MapSet, MapView } from "./map.js";
import type { parseSaves, PlayerRecord, PlayerStore } from "./players.js";
import type { TravelRequests } from "./travel.js";
import type { RegionId } from "../domain/games.js";

export type SiteBus = EventBus<PlayerRecord, SiteResult & { at: number }>;

/** O que as rotas do site dividem: os dados do jogo, os mapas, os jogadores, o login e o barramento ao vivo. */
export interface SiteContext {
  catalog: Catalog;
  maps: MapSet;
  viewById: Map<string, MapView>;
  auth: AuthConfig | undefined;
  players: PlayerStore;
  requests: TravelRequests;
  feed: FeedStore;
  /** A lista do teste fechado; sem ela, o site abre para quem está no servidor. */
  list: AccessStore | undefined;
  bus: SiteBus;
  /** O ritmo de cada conta e de cada IP (guard.ts). */
  limits: Limits;
  /** Os servidores do Discord que dão acesso (DISCORD_GUILD_ID); vazio: os servidores em que o bot vê jogadores. */
  memberGuilds: string[];
  /** Guarda o que o bot mandou, cada save na região dele. */
  receive(records: PlayerRecord[]): number;
  /** Esquece quem não tem mais save (a lista que o bot manda ao ligar). */
  forget(saves: NonNullable<ReturnType<typeof parseSaves>>): number;
  /** A região do save em que a pessoa joga agora: o mapa dela no site. */
  regionOf(userId: string | undefined): RegionId;
  /** O pedido veio do bot (o token do envio do progresso). */
  fromBot(request: Pick<SiteRequest, "authorization">): boolean;
  user(request: Pick<SiteRequest, "cookies">): SiteUser | undefined;
  /**
   * Quem pode abrir o site: a sessão válida de quem entrou com o Discord e está num servidor permitido. Sem isso, o
   * motivo: "entrar" (sem sessão), "expirou" (sessão vencida, adulterada ou de antes da conferência dos servidores) ou
   * "servidor" (a conta não está em nenhum servidor do site). No teste fechado quem decide é a lista de ids, e não o
   * servidor: "lista" é a conta que entrou mas não está liberada (a waitlist ou o ban).
   */
  access(request: Pick<SiteRequest, "cookies">): { user: SiteUser } | { erro: "entrar" | "expirou" | "servidor" } | { erro: "lista"; user: SiteUser; acesso: Access };
  /** A conta pode usar o site agora (o ao vivo confere a cada mensagem: a sessão aberta de quem perdeu o acesso para). */
  admits(userId: string | undefined): boolean;
  /** Os servidores que dão acesso: DISCORD_GUILD_ID ou, sem ele, os servidores em que o bot vê jogadores (vazio: ainda não dá para saber). */
  allowedGuilds(): Set<string>;
  /** Uma chave de cada jogador para o navegador (o id do Discord não sai do site; muda quando o site reinicia). */
  publicId(userId: string): string;
  /** Os servidores de quem está vendo: os da sessão (conferidos no login) e os que o bot vê. */
  guildsOf(viewer: string | undefined): Set<string>;
  /** Quem está vendo pode ver o nome deste jogador (é ele mesmo ou divide algum servidor com ele). */
  shares(record: PlayerRecord, viewer: string | undefined, guilds: Set<string>): boolean;
  /**
   * De quem é o jogo que o mapa mostra: sem "de", o de quem está vendo; com "de" (o id público de outro jogador), o dele,
   * só se quem vê divide algum servidor com ele ("vendo pelo jogo dele"). null: não pode ou não existe.
   */
  subject(viewer: string, id: string | null | undefined): PlayerRecord | undefined | null;
}

export function createContext(options: { env: NodeJS.ProcessEnv; catalog: Catalog; maps: MapSet; players: PlayerStore; hoenn: PlayerStore; requests: TravelRequests; feed: FeedStore; list?: AccessStore | undefined }): SiteContext {
  const { env, players, hoenn, ...shared } = options;
  const auth = authConfig(env);
  const syncToken = env.SITE_SYNC_TOKEN;
  const salt = randomBytes(8);
  /** Os servidores conferidos no login de cada um (vêm do cookie a cada pedido; o WebSocket usa o último visto). */
  const sessionGuilds = new Map<string, string[]>();
  const ctx: SiteContext = {
    ...shared,
    players,
    list: options.list,
    viewById: new Map(options.maps.views.map((view) => [view.id, view])),
    auth,
    bus: new EventBus<PlayerRecord, SiteResult & { at: number }>(),
    limits: createLimits(),
    memberGuilds: memberGuilds(env),
    receive: (records) => players.put(records.filter((record) => !record.region)) + hoenn.put(records.filter((record) => record.region)),
    forget: (saves) => (saves.kanto.size ? players.keep(saves.kanto, saves.at) : 0) + hoenn.keep(saves.hoenn, saves.at),
    regionOf(userId) {
      const there = userId ? hoenn.get(userId) : undefined;
      return there && (players.get(userId!) ?? there).active === "hoenn" ? "hoenn" : "kanto";
    },
    fromBot(request) {
      const given = Buffer.from(request.authorization?.replace(/^Bearer /, "") ?? "");
      const expected = Buffer.from(syncToken ?? "");
      return Boolean(syncToken) && given.length === expected.length && timingSafeEqual(given, expected);
    },
    user(request) {
      const user = readSession(auth, request.cookies);
      if (user?.guilds) {
        sessionGuilds.delete(user.id);
        sessionGuilds.set(user.id, user.guilds);
        if (sessionGuilds.size > 5000) sessionGuilds.delete(sessionGuilds.keys().next().value!);
      }
      return user;
    },
    allowedGuilds() {
      return new Set(ctx.memberGuilds.length ? ctx.memberGuilds : players.all().flatMap((record) => record.guilds ?? []));
    },
    access(request) {
      const user = ctx.user(request);
      if (!user) return { erro: request.cookies[SESSION_COOKIE] ? "expirou" : "entrar" };
      if (ctx.list) {
        const acesso = ctx.list.of(user.id);
        if (acesso.situacao !== "liberado") return { erro: "lista", user, acesso };
        // com as portas abertas, quem não está na lista precisa estar num servidor do bot ou já ter um save
        if (!ctx.list.walkIn(user.id) || players.get(user.id) || hoenn.get(user.id)) return { user };
      }
      const allowed = ctx.allowedGuilds();
      if (!allowed.size) return { user };
      if (!user.guilds?.length) return { erro: "expirou" };
      return user.guilds.some((guild) => allowed.has(guild)) ? { user } : { erro: "servidor" };
    },
    admits: (userId) => !ctx.list || Boolean(userId && ctx.list.of(userId).situacao === "liberado"),
    publicId: (userId) => createHash("sha1").update(salt).update(userId).digest("hex").slice(0, 12),
    guildsOf(viewer) {
      return new Set(viewer ? [...(players.get(viewer)?.guilds ?? []), ...(sessionGuilds.get(viewer) ?? [])] : []);
    },
    shares(record, viewer, guilds) {
      return viewer === record.userId || (record.guilds ?? []).some((guild) => guilds.has(guild));
    },
    subject(viewer, id) {
      if (!id) return players.get(viewer);
      const record = players.all().find((entry) => ctx.publicId(entry.userId) === id);
      return record && ctx.shares(record, viewer, ctx.guildsOf(viewer)) ? record : null;
    },
  };
  return ctx;
}

/** O mesmo site com o mundo de outra região: o login, os pedidos e o ao vivo são os mesmos; o jogo, os mapas e os jogadores, os dela. */
export function inWorld(ctx: SiteContext, world: { catalog: Catalog; maps: MapSet; players: PlayerStore }): SiteContext {
  const { players } = world;
  return {
    ...ctx,
    ...world,
    viewById: new Map(world.maps.views.map((view) => [view.id, view])),
    subject(viewer, id) {
      if (!id) return players.get(viewer);
      const record = players.all().find((entry) => ctx.publicId(entry.userId) === id);
      return record && ctx.shares(record, viewer, ctx.guildsOf(viewer)) ? record : null;
    },
  };
}
