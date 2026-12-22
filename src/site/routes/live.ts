import type { SiteContext } from "../context.js";
import { feedEntry, feedVisible, sightingView, type FeedRecord } from "../feed.js";
import type { SiteSighting, SiteTournament } from "../../modules/site/SiteSync.js";
import { tournamentView } from "../tournament.js";
import { LiveServer } from "../live.js";
import { parseCookies } from "../auth.js";
import type { PlayerRecord } from "../players.js";
import type { SiteViews } from "../views.js";
import type { SiteResult } from "../../modules/site/SiteRequests.js";

/**
 * O ao vivo: as fontes publicam no barramento (o envio do bot, as respostas aos pedidos e o "Acontecendo") e cada
 * navegador conectado recebe, na hora, o que mudou do jeito que ele pode ver (os nomes só de quem divide um servidor).
 */
export function createLive(ctx: SiteContext, views: SiteViews, place: (label: string) => string | undefined = () => undefined): LiveServer<PlayerRecord, SiteResult & { at: number }> {
  const { bus, players, requests, feed, catalog } = ctx;
  players.onChange = (records) => bus.publish({ type: "players", records });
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
  return new LiveServer(bus, {
    user: (request) => ctx.user({ cookies: parseCookies(request.headers.cookie) })?.id,
    // o ao vivo é só de quem entrou e está no servidor, como o resto do site
    accept: (request) => "user" in ctx.access({ cookies: parseCookies(request.headers.cookie) }),
    hello: (userId) => {
      const own = userId ? players.get(userId) : undefined;
      return { agora: Date.now(), jogadores: views.playersFor(userId), eu: own ? views.selfUpdate(own) : null };
    },
    project(event, userId) {
      // perdeu o acesso com a página aberta: o ao vivo para de contar o jogo dos outros
      if (!ctx.admits(userId)) return [];
      if (event.type === "result") return event.userId === userId ? [{ type: "result", resultado: event.result }] : [];
      if (event.type === "event" && event.kind === "feed") {
        const record = event.data as FeedRecord;
        return feedVisible(record, ctx.guildsOf(userId)) ? [{ type: "event", kind: "feed", data: feedEntry(catalog, record, name(userId), place) }] : [];
      }
      // as aparições de agora: só as dos servidores de quem está vendo
      if (event.type === "event" && event.kind === "aparicoes") {
        const guilds = ctx.guildsOf(userId);
        return [{ type: "event", kind: "aparicoes", data: (event.data as SiteSighting[]).filter((sighting) => guilds.has(sighting.guildId) && sighting.fim > Date.now()).map((sighting) => sightingView(catalog, sighting)) }];
      }
      // os torneios: só os dos servidores de quem está vendo
      if (event.type === "event" && event.kind === "torneios") {
        const guilds = ctx.guildsOf(userId);
        return [{ type: "event", kind: "torneios", data: (event.data as SiteTournament[]).filter((tournament) => guilds.has(tournament.guildId)).map((tournament) => tournamentView(players, tournament)) }];
      }
      if (event.type === "event") return !event.userId || event.userId === userId ? [{ type: "event", kind: event.kind, data: event.data }] : [];
      const jogadores = views.playersFor(userId, event.records);
      const own = userId ? event.records.find((record) => record.userId === userId) : undefined;
      return [...(jogadores.length ? [{ type: "players" as const, agora: Date.now(), jogadores }] : []), ...(own ? [{ type: "self" as const, eu: views.selfUpdate(own) }] : [])];
    },
    action: async (userId, action, body) => (!ctx.admits(userId) ? { status: 403, body: { erro: "A sua conta não está liberada no SlideDex.", tela: "/waitlist" } } : action === "viagem" ? views.travelRequest(userId, body) : { status: 400, body: { erro: "Ação desconhecida." } }),
  });
}
