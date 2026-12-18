import { weekKey } from "../../modules/chat/rules.js";
import { wildPool } from "../../modules/chat/rules.js";
import { featuredSpecies } from "../../modules/missions/rules.js";
import type { StaticFiles } from "../bundle.js";
import type { SiteCommunity } from "../community.js";
import type { SiteContext } from "../context.js";
import { HTML_CACHE, htmlReply, IMMUTABLE, PRIVATE, redirect, textReply, type Reply, type Route } from "../http.js";
import { loadTrainerCatalog } from "../../domain/trainers/index.js";
import { npcPage, npcsPage } from "../npcPages.js";
import { buildNpcs, type Npc } from "../npcs.js";
import { characterPage, commandsPage, homePage, itemPage, itemsPage, mapPage, movePage, movesPage, notFoundPage, pokedexPage, pokemonPage, profilePage, rankingPage } from "../pages.js";

/** As páginas do site (as iguais para todo mundo ficam prontas na memória) e os arquivos de /static. */
export function pageRoutes(ctx: SiteContext, community: SiteCommunity, statics: StaticFiles): { route: Route; notFound: () => Reply } {
  const { catalog, maps, players } = ctx;
  const views = maps.views;
  const pages = new Map<string, Reply>();
  const cachedPage = (key: string, build: () => string): Reply => {
    let hit = pages.get(key);
    if (!hit) {
      hit = htmlReply(build());
      pages.set(key, hit);
    }
    return hit;
  };
  const notFound = () => ({ ...cachedPage("404", notFoundPage), status: 404 });
  /** O Pokémon da semana (o mesmo do bot: o mais comum dos selvagens do chat, sorteado pela semana). */
  let pool: ReturnType<typeof wildPool> | undefined;
  const featured = () => {
    pool ??= wildPool(Object.values(catalog.world.maps), (constant) => catalog.data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex);
    return pool.length ? catalog.data.species(featuredSpecies(weekKey(Date.now()), pool)) : undefined;
  };

  /** As pessoas do mapa (montadas uma vez, na primeira visita à página NPCs). */
  let npcs: Promise<{ list: Npc[]; bySlug: Map<string, Npc> }> | undefined;
  const npcIndex = () => {
    npcs ??= loadTrainerCatalog().then((trainers) => {
      const list = buildNpcs(catalog, maps, trainers);
      return { list, bySlug: new Map(list.filter((npc) => npc.slug).map((npc) => [npc.slug!, npc])) };
    });
    npcs.catch(() => (npcs = undefined));
    return npcs;
  };

  const route: Route = (request, parts) => {
    const [section, slug, extra] = parts;
    if (!section) return cachedPage("/" + weekKey(Date.now()), () => homePage(catalog, views, featured()));
    if (section === "static" && slug) {
      const name = extra ? slug + "/" + extra : slug;
      const file = parts.length <= 3 ? statics.get(name) : undefined;
      if (!file) return undefined;
      const versioned = request.search.get("v") === file.version;
      return { status: 200, type: file.type, body: file.body, ...(file.gzip ? { gzip: file.gzip } : {}), cache: versioned ? IMMUTABLE : HTML_CACHE };
    }
    if (parts.length === 1) {
      if (section === "pokedex") return cachedPage("/pokedex", () => pokedexPage(catalog));
      if (section === "golpes") return cachedPage("/golpes", () => movesPage(catalog));
      if (section === "itens") return cachedPage("/itens", () => itemsPage(catalog));
      if (section === "npcs") return npcIndex().then(({ list }) => cachedPage("/npcs", () => npcsPage(list)));
      if (section === "comandos") return cachedPage("/comandos", () => commandsPage());
      if (section === "mapa") return cachedPage("/mapa", () => mapPage(views));
      if (section === "personagem") return cachedPage("/personagem", () => characterPage());
      if (section === "saude") return textReply("ok", "text/plain; charset=utf-8", 200, "no-store");
      if (section === "ranking") {
        const user = ctx.user(request);
        return htmlReply(rankingPage(user ? { ranking: community.ranking(user.id, request.search.get("aba") ?? undefined) } : { erro: "Entre com o Discord para ver o ranking do servidor." }), 200, PRIVATE);
      }
      if (section === "perfil") {
        const user = ctx.user(request);
        const record = user ? players.get(user.id) : undefined;
        if (!user) return redirect("/entrar");
        if (record?.name) return redirect("/perfil/" + encodeURIComponent(record.name));
        return htmlReply(profilePage(views, user.name, { erro: "Você ainda não começou o jogo no Discord. Mande .cadastro num canal com o bot." }), 200, PRIVATE);
      }
    }
    if (parts.length === 2 && slug) {
      if (section === "perfil") {
        const user = ctx.user(request);
        if (!user) return htmlReply(profilePage(views, slug, { erro: "Entre com o Discord para ver os perfis de quem está no servidor." }), 401, PRIVATE);
        const record = community.findByName(slug, user.id);
        return record ? htmlReply(profilePage(views, record.name, { perfil: community.profile(record, user.id) }), 200, PRIVATE) : htmlReply(profilePage(views, slug, { erro: "Não achei ninguém com esse nome no servidor." }), 404, PRIVATE);
      }
      if (section === "pokedex") {
        const species = catalog.speciesBySlug.get(slug) ?? (/^\d+$/.test(slug) ? catalog.data.species(Number(slug)) : undefined);
        if (species) return cachedPage("/pokedex/" + species.name, () => pokemonPage(catalog, species));
      }
      if (section === "golpes") {
        const move = catalog.moveByName.get(slug);
        if (move) return cachedPage("/golpes/" + move.name, () => movePage(catalog, move));
      }
      if (section === "npcs") {
        return npcIndex().then(({ bySlug }) => {
          const npc = bySlug.get(slug);
          return npc ? cachedPage("/npcs/" + npc.slug, () => npcPage(npc)) : undefined;
        });
      }
      if (section === "itens") {
        const item = catalog.itemByName.get(slug);
        if (item) return cachedPage("/itens/" + item.name, () => itemPage(catalog, item));
      }
    }
    return undefined;
  };
  return { route, notFound };
}
