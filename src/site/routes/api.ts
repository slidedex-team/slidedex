import { editionOf, type EditionId } from "../../domain/games.js";
import { withEdition } from "../../modules/campaign/edition.js";
import { mapLabel } from "../../modules/campaign/world.js";
import { editionsView } from "../editions.js";
import { COLOR_LABELS, COLOR_PARTS, COLORS, DEFAULT_LOOK, DEFAULT_RED_LOOK, encodeLook, encodeRedLook, isLookCode, lookOf, PART_LABELS, PIECE_PARTS, PIECES, RED_COLORS, RED_PIECES, redLookOf, type LookColor, type LookPiece } from "../../modules/look/catalog.js";
import { avatarUrl } from "../auth.js";
import { itemDetail, moveDetail, pokemonDetail, pokemonSummary } from "../catalogData.js";
import type { SiteCommunity } from "../community.js";
import type { SiteContext } from "../context.js";
import type { SiteData } from "../data.js";
import { feedEntry, feedVisible, parseFeedEvents, parseSightings, parseTournaments, sightingView } from "../feed.js";
import { tournamentView } from "../tournament.js";
import { canEncounter, missionAreasOf, missionsView, regionPoints } from "../missions.js";
import { IMMUTABLE, json, PRIVATE, type Route, type SiteRequest } from "../http.js";
import { npcDetail } from "../npcData.js";
import { parsePlayers, parseSaves, visualOf, type PlayerRecord } from "../players.js";
import { createSearch } from "../search.js";
import { playerStatus, START_VERSION, stateVersion } from "../status.js";
import { travelInfo, type PcReply } from "../travel.js";
import type { SiteViews } from "../views.js";

/** A resposta de uma leitura da API: o código e o JSON (as páginas põem o mesmo JSON na casca). */
export interface ApiResult {
  status: number;
  body: unknown;
}

export interface SiteApi {
  route: Route;
  /** Uma leitura (GET) da API pelo endereço ("/api/pokemon/pikachu", "/api/ranking?aba=steps"). */
  read(url: string, request: SiteRequest): Promise<ApiResult | undefined>;
}

const ok = (body: unknown): ApiResult => ({ status: 200, body });
/** Quanto a leitura do PC espera a resposta do bot antes de devolver "carregando" (a página pergunta de novo). */
const PC_WAIT_MS = 8000;
const fail = (erro: string, status: number): ApiResult => ({ status, body: { erro } });

/**
 * A API do site: quem entrou, os jogadores no mapa, a viagem, o perfil, o ranking, os treinadores, a busca, o
 * "Acontecendo", a central de consulta (Pokédex, golpes, itens, NPCs) e o que o bot manda.
 */
export function apiRoutes(ctx: SiteContext, views: SiteViews, community: SiteCommunity, data: SiteData): SiteApi {
  const { catalog, maps, players, requests, feed } = ctx;
  const find = createSearch(ctx, data, community);
  const pcBody = (reply: PcReply) => {
    if ("erro" in reply) return { jogo: true, erro: reply.erro, bot: requests.online() };
    const { at, ...pcs } = reply;
    return { jogo: true, ...pcs, atualizado: at };
  };

  const colorItems = (list: LookColor[]) => list.map((color) => ({ id: color.id, nome: color.nome, cor: "#" + color.cor.toString(16).padStart(6, "0") }));
  /**
   * As opções do visual da Leaf, na ordem do código curto (o navegador monta o código igual ao do servidor): as peças
   * (com as cores em que cada uma foi desenhada) e as cores de cada parte.
   */
  const pieceItems = (list: LookPiece[]) => list.map((piece) => ({ id: piece.id, nome: piece.nome, ...(piece.cores ? { cores: piece.cores } : {}) }));
  const lookOptions = {
    padrao: encodeLook(DEFAULT_LOOK),
    pecas: PIECE_PARTS.map((part) => ({ parte: part, nome: PART_LABELS[part], itens: pieceItems(PIECES[part]) })),
    cores: COLOR_PARTS.map((part) => ({ parte: part, nome: COLOR_LABELS[part], itens: colorItems(COLORS[part]) })),
  };
  /** As opções do Red: as mesmas partes, com as listas dele; o código começa com "r". */
  const redOptions = {
    padrao: encodeRedLook(DEFAULT_RED_LOOK),
    prefixo: "r",
    pecas: PIECE_PARTS.map((part) => ({ parte: part, nome: PART_LABELS[part], itens: pieceItems(RED_PIECES[part]) })),
    cores: COLOR_PARTS.map((part) => ({ parte: part, nome: COLOR_LABELS[part], itens: colorItems(RED_COLORS[part]) })),
  };
  const lookInfo = (record: PlayerRecord) =>
    record.female
      ? { logado: true, jogo: true, menina: true, visual: encodeLook(lookOf(record.state.look)), ...lookOptions, bot: requests.online() }
      : { logado: true, jogo: true, menina: false, visual: encodeRedLook(redLookOf(record.state.look)), ...redOptions, bot: requests.online() };
  /** Sem conta (ou sem jogo), a tela Personagem fica de provador: dá para montar o visual, só não dá para salvar. */
  const lookPreview = (red = false) => (red ? { menina: false, visual: redOptions.padrao, ...redOptions } : { menina: true, visual: lookOptions.padrao, ...lookOptions });
  /** O ?genero= da tela Personagem: "red" ou "leaf" troca o provador de gênero; só para ver (salvar só vale o do próprio gênero). */
  const genderOf = (search: URLSearchParams) => {
    const value = search.get("genero");
    return value === "red" || value === "leaf" ? value : undefined;
  };

  /** O nome de quem quem está vendo pode ver (o link do perfil no "Acontecendo"). */
  const namesFor = (viewer: string | undefined) => {
    const mine = ctx.guildsOf(viewer);
    return (userId: string) => {
      const record = players.get(userId);
      return record?.name && ctx.shares(record, viewer, mine) ? record.name : undefined;
    };
  };

  // os lugares com Pokémon selvagem (a região e os de dentro, um por mapa) e a espécie de cada número, para as missões no mapa
  const shown = new Set(maps.views.flatMap((view) => view.areas.filter((area) => !area.soon).map((area) => area.map)));
  const areasByEdition = new Map<EditionId, ReturnType<typeof missionAreasOf>>();
  const missionAreas = (edition: EditionId) => {
    let areas = areasByEdition.get(edition);
    if (!areas) {
      areas = missionAreasOf(
        Object.values(withEdition(catalog.world, edition).maps).filter((map) => shown.has(map.id)).map((map) => ({ id: map.id, label: mapLabel(map.id), encounters: map.encounters })),
        (constant) => catalog.data.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex,
      );
      areasByEdition.set(edition, areas);
    }
    return areas;
  };
  /** A versão de quem vê a agenda; quem ainda não joga vê o Surto com o Pokémon de todas. */
  const eventEdition = (record: PlayerRecord | undefined) => record && editionOf(record.state);
  const missionPoints = regionPoints(maps.views, maps.region);
  const missionSpecies = (dex: number) => {
    const entry = catalog.data.species(dex);
    return entry ? { slug: entry.name, nome: entry.displayName, types: entry.types } : undefined;
  };
  const speciesOf = (slug: string) => catalog.speciesBySlug.get(slug) ?? (/^\d+$/.test(slug) ? catalog.data.species(Number(slug)) : undefined);

  async function read(url: string, request: SiteRequest): Promise<ApiResult | undefined> {
    const parsed = new URL(url, "http://site");
    let parts: string[];
    try {
      parts = parsed.pathname.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
    } catch {
      return undefined;
    }
    const search = parsed.searchParams;
    const [section, slug, extra] = parts;
    if (section !== "api") return undefined;
    const user = ctx.user(request);
    const one = parts.length === 2;
    const two = parts.length === 3 && extra;

    if (slug === "eu" && one) {
      if (!ctx.auth) return ok({ configurado: false, logado: false });
      if (!user) return ok({ configurado: true, logado: false });
      const record = players.get(user.id);
      const convite = record ? undefined : ctx.list?.inviteFor(user.id);
      return ok({ configurado: true, logado: true, ...(convite ? { convite } : {}), ...(ctx.list?.owner(user.id) ? { dono: true } : {}), nome: user.name, avatar: avatarUrl(user), perfil: record?.name || null, mapa: await views.groundOf(record), versao: record ? stateVersion(record) : START_VERSION, jogo: record ? { lugar: mapLabel(record.state.map), atualizado: record.updatedAt, menina: record.female, ...(record.region ? { regiao: record.region } : {}), ...(visualOf(record) ? { visual: visualOf(record) } : {}), ...(record.state.edition ? { edicao: record.state.edition } : {}), ...playerStatus(catalog.world, record) } : null });
    }
    if (slug === "eu" && extra === "missoes" && two) {
      if (!user) return fail("Entre com o Discord.", 401);
      const record = players.get(user.id);
      if (!record) return ok({ jogo: false, missoes: [] });
      const missoes = missionsView(user.id, record.profile?.missions, { now: Date.now(), areas: missionAreas(editionOf(record.state)), visited: record.state.visited, can: canEncounter(record.travel?.abilities), points: missionPoints, here: record.state.map, species: missionSpecies });
      return ok({ jogo: true, missoes });
    }
    if (slug === "eu" && extra === "atores" && two) {
      if (!user) return fail("Entre com o Discord.", 401);
      const subject = ctx.subject(user.id, search.get("de"));
      if (subject === null) return fail("Você não divide um servidor com esse jogador.", 403);
      const reply = await views.viewActors(subject, search.get("vista") ?? "");
      return reply ? ok(reply) : fail("Lugar não encontrado.", 404);
    }
    if (slug === "eu" && extra === "mapa" && two) {
      if (!user) return fail("Entre com o Discord.", 401);
      const id = search.get("de");
      if (!id) return ok(await views.personalMap(user, players.get(user.id)));
      const subject = ctx.subject(user.id, id);
      if (!subject) return fail("Você não divide um servidor com esse jogador.", 403);
      const reply = await views.personalMap(user, subject);
      return ok({ ...reply, de: { id, nome: subject.name ?? "Jogador" } });
    }
    if (slug === "eu" && extra === "visual" && two) {
      const gender = genderOf(search);
      if (!user) return ok({ logado: false, ...lookPreview(gender === "red") });
      const record = players.get(user.id);
      if (!record) return ok({ logado: true, jogo: false, ...lookPreview(gender === "red") });
      const own = record.female ? "leaf" : "red";
      if (gender && gender !== own) return ok({ logado: true, jogo: true, teste: true, ...lookPreview(gender === "red"), bot: requests.online() });
      return ok({ ...lookInfo(record), pedido: requests.pendingOf(user.id) ?? null, resultado: requests.resultOf(user.id) ?? null });
    }
    if (slug === "eu" && extra === "viagem" && two) {
      if (!user) return { status: 401, body: { logado: false } };
      const record = players.get(user.id);
      if (!record) return ok({ logado: true, jogo: false });
      const lugar = search.get("lugar") ?? undefined;
      const ponto = search.get("ponto")?.slice(0, 80) ?? undefined;
      const via = search.get("via");
      return ok({ logado: true, jogo: true, ...travelInfo(catalog.world, maps, players, requests, record, { ...(lugar ? { lugar } : {}), ...(ponto ? { ponto } : {}), ...(via ? { via } : {}), leve: search.get("leve") === "1" }) });
    }
    // a Pokémon Box: o PC de quem entrou, e só o dele (não tem ?de=); o bot manda na hora e o site guarda por pouco tempo
    if (slug === "eu" && extra === "pc" && two) {
      if (!user) return fail("Entre com o Discord para ver o seu PC.", 401);
      if (!players.get(user.id)) return ok({ jogo: false });
      const reply = await requests.pcOf(user.id, { waitMs: PC_WAIT_MS, novo: search.get("novo") === "1", ...(request.signal ? { signal: request.signal } : {}) });
      if (!reply) return ok({ jogo: true, carregando: true });
      return ok(pcBody(reply));
    }
    if (slug === "jogadores" && one) return ok({ jogadores: views.playersFor(user?.id), agora: Date.now() });
    if (slug === "perfil" && two) {
      if (!user) return fail("Entre com o Discord para ver os perfis de quem está no servidor.", 401);
      const record = community.findByName(extra, user.id);
      return record ? ok(community.profile(record, user.id)) : fail("Não achei ninguém com esse nome no servidor.", 404);
    }
    if (slug === "ranking" && one) return user ? ok(community.ranking(user.id, search.get("aba") ?? undefined)) : fail("Entre com o Discord para ver o ranking do servidor.", 401);
    if (slug === "treinadores" && one) return user ? ok({ treinadores: community.trainers(user.id), agora: Date.now() }) : fail("Entre com o Discord para ver quem joga no servidor.", 401);
    if (slug === "busca" && one) return ok({ q: search.get("q") ?? "", grupos: await find(search.get("q") ?? "", user?.id), logado: Boolean(user) });
    if (slug === "acontecendo" && one) {
      const name = namesFor(user?.id);
      const guilds = ctx.guildsOf(user?.id);
      return ok({ eventos: feed.all().filter((record) => feedVisible(record, guilds)).slice(0, 40).map((record) => feedEntry(catalog, record, name, data.placeOf)) });
    }
    if (slug === "inicio" && one) return ok({ mapa: data.mapMeta(), semana: data.featured(), eventos: data.events(feed.all(), Date.now(), eventEdition(user && players.get(user.id))) });
    if (slug === "evento" && one) return ok(data.events(feed.all(), Date.now(), eventEdition(user && players.get(user.id))));
    if (slug === "versoes" && one) {
      const record = user && players.get(user.id);
      return ok({ ...editionsView(catalog), sua: record?.state.edition ?? null, jogo: Boolean(record), pedido: (user && requests.pendingOf(user.id)) ?? null, resultado: (user && requests.resultOf(user.id)) ?? null });
    }
    if (slug === "aparicoes" && one) {
      const guilds = ctx.guildsOf(user?.id);
      return ok({ aparicoes: feed.sightings().filter((sighting) => guilds.has(sighting.guildId)).map((sighting) => sightingView(catalog, sighting, catalog.world.region)), agora: Date.now() });
    }
    if (slug === "torneios" && one) {
      const guilds = ctx.guildsOf(user?.id);
      return ok({ torneios: feed.tournaments().filter((tournament) => guilds.has(tournament.guildId)).map((tournament) => tournamentView(ctx.players, tournament, ctx.publicId)), voce: user ? ctx.publicId(user.id) : null, agora: Date.now() });
    }
    if (slug === "mapa" && one) return ok(data.mapData());
    if (slug === "mapa" && extra === "meta" && two) return ok(data.mapMeta());
    if (slug === "pokedex" && one) return ok({ pokemon: data.pokedex(), ...community.dexOwners() });
    if (slug === "pokedex" && two) {
      const species = speciesOf(extra);
      return species ? ok(pokemonSummary(catalog, species, eventEdition(user && players.get(user.id)))) : fail("não encontrado", 404);
    }
    if (slug === "pokemon" && two) {
      const species = speciesOf(extra);
      return species ? ok(pokemonDetail(catalog, species)) : fail("não encontrado", 404);
    }
    if (slug === "golpes" && one) return ok(data.moves());
    if (slug === "golpes" && two) {
      const move = catalog.moveByName.get(extra);
      return move ? ok(moveDetail(catalog, move)) : fail("não encontrado", 404);
    }
    if (slug === "itens" && one) return ok(data.items());
    if (slug === "itens" && two) {
      const item = catalog.itemByName.get(extra);
      return item ? ok(itemDetail(catalog, item)) : fail("não encontrado", 404);
    }
    if (slug === "npcs" && one) return ok((await data.npcIndex()).json);
    if (slug === "npcs" && two) {
      const npc = (await data.npcIndex()).bySlug.get(extra);
      return npc ? ok(npcDetail(npc)) : fail("não encontrado", 404);
    }
    return undefined;
  }

  const route: Route = async (request, parts) => {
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
        const code = (request.body as { visual?: unknown } | undefined)?.visual;
        if (!isLookCode(code, record.female)) return json({ erro: "Visual inválido." }, 400);
        const added = requests.add(user.id, { acao: "visual", item: code });
        return "erro" in added ? json(added, 400) : json({ ok: true, pedido: added.pedido });
      }
      // a Pokémon Box: muda um Pokémon de lugar, no mesmo save ou entre os dois (o bot confere tudo e faz)
      if (request.pathname === "/api/eu/pc/mover") {
        if (!user) return json({ erro: "Entre com o Discord para mover um Pokémon." }, 401);
        const refused = requests.move(user.id, request.body);
        if (refused) return json(refused, 400);
        const reply = await requests.pcOf(user.id, { waitMs: PC_WAIT_MS, ...(request.signal ? { signal: request.signal } : {}) });
        return json(reply ? pcBody(reply) : { jogo: true, carregando: true });
      }
      if (request.pathname === "/api/bot/resultados") {
        if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
        return json({ ok: true, recebidos: requests.answer(request.body) });
      }
      if (request.pathname === "/api/bot/aparicoes") {
        if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
        try {
          return json({ ok: true, recebidos: feed.putSightings(parseSightings(request.body)) });
        } catch (error) {
          return json({ erro: String((error as Error).message) }, 400);
        }
      }
      if (request.pathname === "/api/bot/torneios") {
        if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
        try {
          return json({ ok: true, recebidos: feed.putTournaments(parseTournaments(request.body)) });
        } catch (error) {
          return json({ erro: String((error as Error).message) }, 400);
        }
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
        const recebidos = ctx.receive(parsePlayers(request.body));
        const saves = parseSaves(request.body);
        return json({ ok: true, recebidos, ...(saves ? { esquecidos: ctx.forget(saves) } : {}) });
      } catch (error) {
        return json({ erro: String((error as Error).message) }, 400);
      }
    }

    if (section !== "api") return undefined;
    if (slug === "bot" && extra === "pedidos" && parts.length === 3) {
      if (!ctx.fromBot(request)) return json({ erro: "sem permissão" }, 401);
      // long-poll: com ?espera=ms, a resposta sai assim que entra um pedido (o bot recebe o clique na hora)
      const wait = Math.min(30_000, Math.max(0, Number(request.search.get("espera")) || 0));
      return json({ pedidos: await requests.next(wait, request.signal, request.search.get("repetir") === "1") });
    }
    // o mapa inteiro (3,5 MB de texto) é igual para todo mundo: sai pronto e, com a versão no endereço, fica no navegador
    if (request.pathname === "/api/mapa") {
      const { reply, version } = data.mapFile();
      return { ...reply, cache: request.search.get("v") === version ? IMMUTABLE : PRIVATE };
    }
    const query = request.search.toString();
    const result = await read(request.pathname + (query ? "?" + query : ""), request);
    return result ? json(result.body, result.status) : undefined;
  };

  return { route, read };
}
