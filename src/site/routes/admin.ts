import { mapLabel } from "../../modules/campaign/world.js";
import { parsePanel } from "../../modules/site/SiteRequests.js";
import type { SiteContext } from "../context.js";
import { json, type Reply, type Route, type SiteRequest } from "../http.js";
import { photoOf, type PlayerRecord, type PlayerStore } from "../players.js";
import { isOnline } from "../status.js";
import type { PageSpec } from "./pages.js";

const READS = new Set(["inicio", "uso", "jogador", "acesso", "avisos", "servidor", "eventos", "historico"]);
const SHOWN = 60;
const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** Quem joga, pelo save em que está agora: a busca do painel (o ID do Discord vai junto, que é por ele que o dono age). */
function findPlayers(kanto: PlayerStore, hoenn: PlayerStore, query: string, now = Date.now()) {
  const people = new Map<string, PlayerRecord>();
  for (const record of hoenn.all()) people.set(record.userId, record);
  for (const record of kanto.all()) if (record.active !== "hoenn" || !people.has(record.userId)) people.set(record.userId, record);
  const needle = fold(query);
  const found = [...people.values()].filter((record) => !needle || fold(record.name).includes(needle) || record.userId.startsWith(needle));
  found.sort((a, b) => Number(isOnline(b, now)) - Number(isOnline(a, now)) || b.updatedAt - a.updatedAt);
  return {
    total: found.length,
    jogadores: found.slice(0, SHOWN).map((record) => ({ id: record.userId, nome: record.name || "Sem nome", menina: record.female, foto: photoOf(record), online: isOnline(record, now), atualizado: record.updatedAt, lugar: mapLabel(record.state.map) })),
  };
}

/**
 * O painel dos donos do bot: a página /admin e o /api/adm. Para qualquer outra conta estes endereços não existem: a rota
 * devolve o mesmo 404 de um endereço errado. O bot confere de novo quem pediu antes de ler ou fazer qualquer coisa.
 */
export function adminRoutes(ctx: SiteContext, saves: { kanto: PlayerStore; hoenn: PlayerStore }, render: (request: SiteRequest, spec: PageSpec) => Promise<Reply>): Route {
  return async (request, parts) => {
    const [section, slug, extra] = parts;
    const page = section === "admin" && parts.length === 1;
    const api = section === "api" && slug === "adm" && parts.length <= 3;
    if (!page && !api) return undefined;
    const user = ctx.user(request);
    if (!user || !ctx.list?.owner(user.id)) return undefined;
    if (page) return request.method === "POST" ? undefined : render(request, { title: "Painel" });
    if (request.method === "POST") {
      const dados = extra ? undefined : parsePanel(request.body);
      if (!dados || typeof dados.fazer !== "string") return json({ erro: "Pedido inválido. Atualize a página." }, 400);
      const { ver: _ver, ...action } = dados;
      const reply = await ctx.requests.panel(user.id, action, request.signal);
      return json(reply, reply.erro ? 400 : 200);
    }
    if (extra === "jogadores") return json(findPlayers(saves.kanto, saves.hoenn, (request.search.get("q") ?? "").slice(0, 60)));
    if (!extra || !READS.has(extra)) return undefined;
    const id = request.search.get("id")?.slice(0, 25);
    const pagina = request.search.get("pagina")?.slice(0, 5);
    const dias = request.search.get("dias")?.slice(0, 3);
    const reply = await ctx.requests.panel(user.id, { ver: extra, ...(id ? { id } : {}), ...(pagina ? { pagina } : {}), ...(dias ? { dias } : {}) }, request.signal);
    return reply.erro ? json({ erro: reply.erro }, 503) : json(reply.adm ?? {});
  };
}
