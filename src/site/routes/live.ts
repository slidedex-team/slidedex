import type { SiteContext } from "../context.js";
import { feedEntry, type FeedRecord } from "../feed.js";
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
      if (event.type === "result") return event.userId === userId ? [{ type: "result", resultado: event.result }] : [];
      if (event.type === "event" && event.kind === "feed") return [{ type: "event", kind: "feed", data: feedEntry(catalog, event.data as FeedRecord, name(userId), place) }];
      if (event.type === "event") return !event.userId || event.userId === userId ? [{ type: "event", kind: event.kind, data: event.data }] : [];
      const jogadores = views.playersFor(userId, event.records);
      const own = userId ? event.records.find((record) => record.userId === userId) : undefined;
      return [...(jogadores.length ? [{ type: "players" as const, agora: Date.now(), jogadores }] : []), ...(own ? [{ type: "self" as const, eu: views.selfUpdate(own) }] : [])];
    },
    action: async (userId, action, body) => (action === "viagem" ? views.travelRequest(userId, body) : { status: 400, body: { erro: "Ação desconhecida." } }),
  });
}
