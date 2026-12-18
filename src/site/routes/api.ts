import { mapLabel } from "../../modules/campaign/world.js";
import { COLOR_LABELS, COLOR_PARTS, COLORS, decodeLook, DEFAULT_LOOK, encodeLook, lookOf, PART_LABELS, PIECE_PARTS, PIECES } from "../../modules/look/catalog.js";
import { avatarUrl } from "../auth.js";
import type { SiteCommunity } from "../community.js";
import type { SiteContext } from "../context.js";
import { feedEntry, parseFeedEvents } from "../feed.js";
import { json, type Route } from "../http.js";
import { pokemonSummary } from "../pages.js";
import { parsePlayers, visualOf, type PlayerRecord } from "../players.js";
import { playerStatus } from "../status.js";
import { travelInfo } from "../travel.js";
import type { SiteViews } from "../views.js";

/** A API do site: quem entrou, os jogadores no mapa, a viagem, o perfil, o ranking, o "Acontecendo" e o que o bot manda. */
export function apiRoutes(ctx: SiteContext, views: SiteViews, community: SiteCommunity): Route {
  const { catalog, maps, players, requests, feed } = ctx;

  /**
   * As opções do visual da Leaf, na ordem do código curto (o navegador monta o código igual ao do servidor): as peças
   * (com as cores em que cada uma foi desenhada) e as cores de cada parte.
   */
  const lookOptions = {
    padrao: encodeLook(DEFAULT_LOOK),
    pecas: PIECE_PARTS.map((part) => ({ parte: part, nome: PART_LABELS[part], itens: PIECES[part].map((piece) => ({ id: piece.id, nome: piece.nome, ...(piece.cores ? { cores: piece.cores } : {}) })) })),
    cores: COLOR_PARTS.map((part) => ({ parte: part, nome: COLOR_LABELS[part], itens: COLORS[part].map((color) => ({ id: color.id, nome: color.nome, cor: "#" + color.cor.toString(16).padStart(6, "0") })) })),
  };
  const lookInfo = (record: PlayerRecord) => ({ logado: true, jogo: true, menina: record.female, visual: encodeLook(lookOf(record.state.look)), ...lookOptions, bot: requests.online() });
  /** Sem conta (ou sem jogo), a tela Personagem fica de provador: dá para montar o visual, só não dá para salvar. */
  const lookPreview = () => ({ menina: true, visual: lookOptions.padrao, ...lookOptions });

  /** O nome de quem quem está vendo pode ver (o link do perfil no "Acontecendo"). */
  const namesFor = (viewer: string | undefined) => {
    const mine = ctx.guildsOf(viewer);
    return (userId: string) => {
      const record = players.get(userId);
      return record?.name && ctx.shares(record, viewer, mine) ? record.name : undefined;
    };
  };

  return async (request, parts) => {
    const [section, slug, extra] = parts;
    const user = ctx.user(request);

    if (request.method === "POST") {
      if (request.pathname === "/api/eu/viagem") {
        const reply = views.travelRequest(user?.id, request.body);
        return json(reply.body, reply.status);
      }
      if (request.pathname === "/api/eu/visual") {
        if (!user) return json({ erro: "Entre com o Discord para mudar o visual." }, 401);
        const record = players.get(user.id);
        if (!record) return json({ erro: "Você ainda não começou o jogo no Discord." }, 404);
        if (!record.female) return json({ erro: "A personalização do Red chega depois. Por enquanto, só quem joga com a Leaf muda o visual." }, 403);
        const code = (request.body as { visual?: unknown } | undefined)?.visual;
        if (!decodeLook(code)) return json({ erro: "Visual inválido." }, 400);
        const added = requests.add(user.id, { acao: "visual", item: code });
        return "erro" in added ? json(added, 400) : json({ ok: true, pedido: added.pedido });
      }
      if (request.pathname === "/api/bot/resultados") {
        if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
        return json({ ok: true, recebidos: requests.answer(request.body) });
      }
      if (request.pathname === "/api/bot/eventos") {
        if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
        try {
          return json({ ok: true, recebidos: feed.add(parseFeedEvents(request.body)) });
        } catch (error) {
          return json({ erro: String((error as Error).message) }, 400);
        }
      }
      if (request.pathname !== "/api/sincronizar") return json({ erro: "não encontrado" }, 404);
      if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
      try {
        return json({ ok: true, recebidos: players.put(parsePlayers(request.body)) });
      } catch (error) {
        return json({ erro: String((error as Error).message) }, 400);
      }
    }

    if (section !== "api") return undefined;
    if (slug === "eu" && parts.length === 2) {
      if (!ctx.auth) return json({ configurado: false, logado: false });
      if (!user) return json({ configurado: true, logado: false });
      const record = players.get(user.id);
      return json({ configurado: true, logado: true, nome: user.name, avatar: avatarUrl(user), perfil: record?.name || null, jogo: record ? { lugar: mapLabel(record.state.map), atualizado: record.updatedAt, menina: record.female, ...(visualOf(record) ? { visual: visualOf(record) } : {}), ...playerStatus(catalog.world, record) } : null });
    }
    if (slug === "eu" && extra === "mapa" && parts.length === 3) {
      if (!user) return json({ logado: false }, 401);
      return json(views.personalMap(user, players.get(user.id)));
    }
    if (slug === "jogadores" && parts.length === 2) return json({ jogadores: views.playersFor(user?.id), agora: Date.now() });
    if (slug === "eu" && extra === "visual" && parts.length === 3) {
      if (!user) return json({ logado: false, ...lookPreview() });
      const record = players.get(user.id);
      if (!record) return json({ logado: true, jogo: false, ...lookPreview() });
      return json({ ...lookInfo(record), pedido: requests.pendingOf(user.id) ?? null, resultado: requests.resultOf(user.id) ?? null });
    }
    if (slug === "eu" && extra === "viagem" && parts.length === 3) {
      if (!user) return json({ logado: false }, 401);
      const record = players.get(user.id);
      if (!record) return json({ logado: true, jogo: false });
      const lugar = request.search.get("lugar") ?? undefined;
      const ponto = request.search.get("ponto")?.slice(0, 80) ?? undefined;
      const via = request.search.get("via");
      return json({ logado: true, jogo: true, ...travelInfo(catalog.world, maps, players, requests, record, { ...(lugar ? { lugar } : {}), ...(ponto ? { ponto } : {}), ...(via ? { via } : {}), leve: request.search.get("leve") === "1" }) });
    }
    if (slug === "bot" && extra === "pedidos" && parts.length === 3) {
      if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
      // long-poll: com ?espera=ms, a resposta sai assim que entra um pedido (o bot recebe o clique na hora)
      const wait = Math.min(30_000, Math.max(0, Number(request.search.get("espera")) || 0));
      return json({ pedidos: await requests.next(wait, request.signal) });
    }
    if (slug === "perfil" && extra && parts.length === 3) {
      if (!user) return json({ erro: "Entre com o Discord para ver os perfis." }, 401);
      const record = community.findByName(extra, user.id);
      return record ? json(community.profile(record, user.id)) : json({ erro: "Não achei ninguém com esse nome no servidor." }, 404);
    }
    if (slug === "ranking" && parts.length === 2) {
      if (!user) return json({ erro: "Entre com o Discord para ver o ranking." }, 401);
      return json(community.ranking(user.id, request.search.get("aba") ?? undefined));
    }
    if (slug === "acontecendo" && parts.length === 2) {
      const name = namesFor(user?.id);
      return json({ eventos: feed.all().slice(0, 40).map((record) => feedEntry(catalog, record, name)) });
    }
    if (slug === "pokedex" && parts.length === 2) return json(community.dexOwners());
    if (slug === "pokedex" && extra && parts.length === 3) {
      const species = catalog.speciesBySlug.get(extra);
      return species ? json(pokemonSummary(catalog, species)) : json({ erro: "não encontrado" }, 404);
    }
    return undefined;
  };
}
