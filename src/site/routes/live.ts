import type { SiteContext } from "../context.js";
import { feedEntry, feedVisible, sightingView, type FeedRecord } from "../feed.js";
import type { SiteSighting, SiteTournament } from "../../modules/site/SiteSync.js";
import { tournamentView } from "../tournament.js";
import { LiveServer, type ServerMessage } from "../live.js";
import { parseCookies } from "../auth.js";
import type { PlayerRecord, PlayerStore } from "../players.js";
import type { SiteViews } from "../views.js";
import type { SiteResult } from "../../modules/site/SiteRequests.js";

interface LiveWorld {
  views: SiteViews;
  place(label: string): string | undefined;
}

/**
 * O ao vivo: as fontes publicam no barramento (o envio do bot, as respostas aos pedidos e o "Acontecendo") e cada
 * navegador conectado recebe, na hora, o que mudou do jeito que ele pode ver (os nomes só de quem divide um servidor).
 */
export function createLive(ctx: SiteContext, worlds: { kanto: LiveWorld; hoenn(): LiveWorld | undefined; openHoenn(): Promise<LiveWorld>; hoennPlayers: PlayerStore }): LiveServer<PlayerRecord, SiteResult & { at: number }> {
  const { bus, players, requests, feed, catalog } = ctx;
  players.onChange = worlds.hoennPlayers.onChange = (records) => bus.publish({ type: "players", records });
  /** O mundo de quem está vendo (undefined: o de Hoenn, que ainda não abriu). */
  const worldOf = (userId: string | undefined) => (ctx.regionOf(userId) === "hoenn" ? worlds.hoenn() : worlds.kanto);
  requests.onResult = (result) => bus.publish({ type: "result", userId: result.userId, result });
  feed.onAdd = (records) => {
    for (const record of records) bus.publish({ type: "event", kind: "feed", data: record });
  };
  feed.onSightings = (list) => bus.publish({ type: "event", kind: "aparicoes", data: list });
  feed.onTournaments = (list) => bus.publish({ type: "event", kind: "torneios", data: list });
  const name = (viewer: string | undefined) => {
    const mine = ctx.guildsOf(viewer);
    return (userId: string) => {
      const record = players.get(userId);
      return record?.name && ctx.shares(record, viewer, mine) ? record.name : undefined;
    };
  };
  /** O que cada save vira para quem só assiste: as páginas que veem os mesmos nomes recebem a mesma mensagem, montada uma vez. */
  const watched = new WeakMap<object, Map<string, ServerMessage>>();
  return new LiveServer(bus, {
    user: (request) => ctx.user({ cookies: parseCookies(request.headers.cookie) })?.id,
    // o ao vivo é só de quem entrou e está no servidor, como o resto do site
    accept: (request) => "user" in ctx.access({ cookies: parseCookies(request.headers.cookie) }),
    busy: (userId) => ctx.limits.account.take(userId) > 0,
    hello: (userId) => {
      const greet = ({ views }: LiveWorld) => {
        const own = userId ? (ctx.regionOf(userId) === "hoenn" ? worlds.hoennPlayers : players).get(userId) : undefined;
        return { agora: Date.now(), jogadores: views.playersFor(userId), eu: own ? views.selfUpdate(own) : null };
      };
      const world = worldOf(userId);
      return world ? greet(world) : worlds.openHoenn().then(greet);
    },
    project(event, userId) {
      // perdeu o acesso com a página aberta: o ao vivo para de contar o jogo dos outros
      if (!ctx.admits(userId)) return [];
      // quem joga nas duas regiões: o navegador compara com a da página e abre a outra quando a pessoa troca de save
      const moved = event.type === "players" && userId && worlds.hoennPlayers.get(userId) && event.records.some((record) => record.userId === userId);
      const region = moved ? [{ type: "event" as const, kind: "regiao", data: ctx.regionOf(userId) }] : [];
      const world = worldOf(userId);
      if (!world) return region;
      const { views, place } = world;
      if (event.type === "result") return event.userId === userId ? [{ type: "result", resultado: event.result }] : [];
      if (event.type === "event" && event.kind === "feed") {
        const record = event.data as FeedRecord;
        return feedVisible(record, ctx.guildsOf(userId)) ? [{ type: "event", kind: "feed", data: feedEntry(catalog, record, name(userId), place) }] : [];
      }
      // as aparições de agora: só as dos servidores de quem está vendo
      if (event.type === "event" && event.kind === "aparicoes") {
        const guilds = ctx.guildsOf(userId);
        return [{ type: "event", kind: "aparicoes", data: (event.data as SiteSighting[]).filter((sighting) => guilds.has(sighting.guildId) && sighting.fim > Date.now()).map((sighting) => sightingView(catalog, sighting, ctx.regionOf(userId))) }];
      }
      // os torneios: só os dos servidores de quem está vendo
      if (event.type === "event" && event.kind === "torneios") {
        const guilds = ctx.guildsOf(userId);
        return [{ type: "event", kind: "torneios", data: (event.data as SiteTournament[]).filter((tournament) => guilds.has(tournament.guildId)).map((tournament) => tournamentView(players, tournament, ctx.publicId)) }];
      }
      if (event.type === "event") return !event.userId || event.userId === userId ? [{ type: "event", kind: event.kind, data: event.data }] : [];
      // cada um só recebe quem joga na região em que ele está
      const records = event.records.filter((record) => (record.region ?? "kanto") === ctx.regionOf(userId));
      const own = userId ? records.find((record) => record.userId === userId) : undefined;
      const mine = ctx.guildsOf(userId);
      const key = own ? "" : ctx.regionOf(userId) + records.map((record) => (ctx.shares(record, userId, mine) ? "1" : "0")).join("");
      let shared = watched.get(event);
      if (!shared) watched.set(event, (shared = new Map()));
      let message = key ? shared.get(key) : undefined;
      if (!message) {
        message = { type: "players", agora: Date.now(), jogadores: views.playersFor(userId, records) };
        if (key) shared.set(key, message);
      }
      return [...region, ...(message.type === "players" && message.jogadores.length ? [message] : []), ...(own ? [{ type: "self" as const, eu: views.selfUpdate(own) }] : [])];
    },
    async action(userId, action, body) {
      if (!ctx.admits(userId)) return { status: 403, body: { erro: "A sua conta não está liberada no SlideDex.", tela: "/waitlist" } };
      if (action !== "viagem") return { status: 400, body: { erro: "Ação desconhecida." } };
      if (ctx.limits.change.take(userId ?? "")) return { status: 429, body: { erro: "Calma! Espere um pouco para pedir de novo." } };
      return (worldOf(userId) ?? worlds.kanto).views.travelRequest(userId, body);
    },
  }, { ...(ctx.auth ? { siteUrl: ctx.auth.siteUrl } : {}) });
}
