import { weekKey } from "../../modules/chat/rules.js";
import type { StaticFiles } from "../bundle.js";
import type { SiteContext } from "../context.js";
import type { SiteData } from "../data.js";
import { HTML_CACHE, htmlReply, IMMUTABLE, PRIVATE, redirect, textReply, type Reply, type Route, type SiteRequest } from "../http.js";
import { mapFileUrl, shellPage } from "../shell.js";
import type { SiteViews } from "../views.js";
import type { SiteApi } from "./api.js";

/** Uma página: o título e a descrição (o Discord mostra ao colar o link) e as leituras da API que vão dentro da casca. */
export interface PageSpec {
  title: string;
  description?: string;
  /** os endereços da API que a tela lê ao abrir (a resposta vai junto, para a primeira pintura já ser a certa) */
  reads?: string[];
  /** leituras que mudam por pessoa, além de quem entrou e dos jogadores (que toda página leva) */
  personalReads?: string[];
  /** leva também o perfil de quem entrou (o início mostra o seu jogo do lado do mapa) */
  mine?: boolean;
  status?: number;
  /** Dados que podem ir até para quem ainda não entrou (a tela de entrar: se o login está configurado). */
  open?: Record<string, unknown>;
  /** Leituras grandes: baixam fora da casca, junto com o script (o mapa inteiro e o seu jogo nele). */
  preload?: string[];
  /** Imagens que a tela mostra primeiro. */
  images?: string[];
  /** Ocupa a tela toda no celular. */
  full?: "mapa" | "tutorial";
}

/** O que toda página leva: quem entrou (o cabeçalho e as saudações) e os jogadores (o "online" e o mapa pequeno). */
const ALWAYS = ["/api/eu", "/api/jogadores"];
export const DESCRIPTIONS = {
  pokedex: "Os 386 Pokémon da Gen 3 com atributos, evoluções, golpes e onde encontrar no SlideDex.",
  golpes: "Todos os golpes da Gen 3 com tipo, categoria, poder, precisão, PP e efeito em português.",
  itens: "Todos os itens da Gen 3 com descrição em português, preço e onde conseguir no SlideDex.",
  npcs: "Os treinadores, líderes de ginásio, a Elite dos Quatro, o rival, as lojas e as pessoas do mapa do SlideDex, com equipe, prêmio e onde estão.",
  mapa: "Mapa de Kanto e das Sevii Islands no SlideDex: quem está jogando agora, as pessoas, placas e lojas e os Pokémon de cada rota.",
  mapaHoenn: "Mapa de Hoenn no SlideDex: quem está jogando agora, as pessoas, placas e lojas e os Pokémon de cada rota.",
  tutorial: "Aprenda a jogar o SlideDex clicando e digitando, com as telas do bot.",
  comandos: "A lista de comandos do SlideDex e o que mais existe no jogo.",
  personagem: "Monte a foto de treinadora da sua Leaf no SlideDex: roupa, cabelo, chapéu, sapatos e cores.",
  versoes: "O que muda em cada versão no SlideDex: os Pokémon que só aparecem nela, onde ficam, os prêmios e as trocas.",
  box: "Arrume as caixas do SlideDex e leve qualquer Pokémon de um save para o outro.",
  entrar: "O SlideDex é o Pokémon FireRed e LeafGreen jogado no Discord e está em teste fechado: entre com o Discord para jogar ou pedir uma vaga na waitlist.",
  waitlist: "O SlideDex está em teste fechado. Entre na waitlist para tentar uma vaga no teste.",
  jogadores: "Os treinadores do servidor no SlideDex: insígnias, Pokédex e quem está jogando agora.",
  torneio: "O torneio do servidor no SlideDex: as inscrições, a chave de cada rodada ao vivo e o campeão.",
};

/**
 * As páginas do site: cada endereço devolve a casca (src/site/shell.ts) com o título, a descrição e os dados da tela; o
 * React desenha. As iguais para todo mundo ficam prontas na memória. Também serve os arquivos de /static.
 */
export function pageRoutes(ctx: SiteContext, data: SiteData, api: SiteApi, statics: StaticFiles, views: Pick<SiteViews, "groundOf">): { route: Route; notFound: (request: SiteRequest) => Promise<Reply>; render: (request: SiteRequest, spec: PageSpec) => Promise<Reply> } {
  const { catalog, players } = ctx;
  const hoenn = catalog.world.region === "hoenn" ? { mapa: data.mapFile().version } : undefined;
  const shared = new Map<string, Record<string, unknown>>();

  async function readAll(request: SiteRequest, urls: string[], into: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    for (const url of urls) {
      if (url in into) continue;
      const result = await api.read(url, request);
      if (result) into[url] = result;
    }
    return into;
  }

  /** A casca com os dados da tela (os mesmos para todo mundo, guardados quando a página é pública) e os de quem pediu. */
  async function render(request: SiteRequest, spec: PageSpec, sharedReads?: Record<string, unknown>): Promise<Reply> {
    // quem ainda não entrou (a tela de entrar, o 404 de um endereço aberto) não leva dado nenhum do jogo na casca
    if ("erro" in ctx.access(request)) return htmlReply(shellPage({ title: spec.title, ...(spec.description ? { description: spec.description } : {}), data: spec.open ?? {} }), spec.status ?? 200, PRIVATE);
    const reads = { ...(sharedReads ?? (await readAll(request, spec.reads ?? []))) };
    await readAll(request, [...ALWAYS, ...(spec.personalReads ?? [])], reads);
    if (spec.mine) {
      const me = (reads["/api/eu"] as { body?: { perfil?: string | null } } | undefined)?.body;
      if (me?.perfil) await readAll(request, ["/api/perfil/" + encodeURIComponent(me.perfil)], reads);
    }
    const body = shellPage({ title: spec.title, ...(spec.description ? { description: spec.description } : {}), data: reads, ...(spec.preload ? { preload: spec.preload } : {}), ...(spec.images ? { images: spec.images } : {}), ...(spec.full ? { full: spec.full } : {}), ...(hoenn ? { hoenn } : {}) });
    return htmlReply(body, spec.status ?? 200, PRIVATE);
  }

  /** As páginas iguais para todo mundo: as leituras da tela ficam prontas na memória (a chave muda quando o conteúdo muda). */
  const cached = async (key: string, request: SiteRequest, spec: PageSpec): Promise<Reply> => {
    let hit = shared.get(key);
    if (!hit) {
      hit = await readAll(anonymous, spec.reads ?? []);
      shared.set(key, hit);
    }
    return render(request, spec, hit);
  };
  /** As primeiras imagens do mapa de quem abre: a região inteira nos blocos pequenos, ou o prédio em que você está. */
  async function firstTiles(request: SiteRequest): Promise<string[]> {
    const user = ctx.user(request);
    const record = user ? players.get(user.id) : undefined;
    const asked = request.search.get("local");
    const map = asked && request.search.get("eu") !== "1" ? asked : record?.state.map;
    const id = (map && ctx.maps.place(map)?.view) || catalog.world.region;
    const view = data.mapMeta().views[id];
    if (!view) return [];
    const version = "?v=" + (await views.groundOf(record)) + "-" + (view.v ?? "");
    if (!view.tiles) return ["/img/mapa/" + id + ".png" + version];
    const level = view.tiles.levels.length - 1;
    const { w, h } = view.tiles.levels[level]!;
    const [columns, rows] = [Math.ceil(w / view.tiles.size), Math.ceil(h / view.tiles.size)];
    return Array.from({ length: columns * rows }, (_, index) => "/img/mapa/" + id + "/t/" + level + "/" + (index % columns) + "_" + Math.floor(index / columns) + ".png" + version);
  }
  const anonymous: SiteRequest = { method: "GET", pathname: "/", search: new URLSearchParams(), cookies: {} };
  const notFound = (request: SiteRequest) => render(request, { title: "Não encontrado", status: 404 });

  const route: Route = async (request, parts) => {
    const [section, slug, extra] = parts;
    if (!section) return cached("/" + weekKey(Date.now()), request, { title: "SlideDex", reads: ["/api/inicio"], personalReads: ["/api/acontecendo"], mine: true });
    if (section === "static" && slug) {
      const name = extra ? slug + "/" + extra : slug;
      const file = parts.length <= 3 ? statics.get(name) : undefined;
      if (!file) return undefined;
      const versioned = request.search.get("v") === file.version;
      return { status: 200, type: file.type, body: file.body, ...(file.gzip ? { gzip: file.gzip } : {}), cache: versioned ? IMMUTABLE : HTML_CACHE };
    }
    if (parts.length === 1) {
      if (section === "saude") return textReply("ok", "text/plain; charset=utf-8", 200, "no-store");
      if (section === "pokedex") return render(request, { title: "Pokédex", description: DESCRIPTIONS.pokedex, reads: ["/api/pokedex"] });
      if (section === "golpes") return cached("/golpes", request, { title: "Golpes", description: DESCRIPTIONS.golpes, reads: ["/api/golpes"] });
      if (section === "itens") return cached("/itens", request, { title: "Itens", description: DESCRIPTIONS.itens, reads: ["/api/itens"] });
      if (section === "npcs") return cached("/npcs", request, { title: "NPCs", description: DESCRIPTIONS.npcs, reads: ["/api/npcs"] });
      if (section === "tutorial") return cached("/tutorial", request, { title: "Como jogar", description: DESCRIPTIONS.tutorial, full: "tutorial" });
      if (section === "comandos") return cached("/comandos", request, { title: "Comandos", description: DESCRIPTIONS.comandos });
      if (section === "mapa") return cached("/mapa", request, { title: "Mapa", description: hoenn ? DESCRIPTIONS.mapaHoenn : DESCRIPTIONS.mapa, preload: [mapFileUrl(hoenn?.mapa), "/api/eu/mapa"], images: await firstTiles(request), full: "mapa" });
      if (section === "personagem") return render(request, { title: "Personagem", description: DESCRIPTIONS.personagem, reads: ["/api/eu/visual"] });
      if (section === "versoes") return render(request, { title: "Versões", description: DESCRIPTIONS.versoes, reads: ["/api/versoes"] });
      // o PC vem do bot na hora: a casca não espera por ele (a tela pede e mostra o carregando)
      if (section === "pokemon-box") return render(request, { title: "Pokémon Box", description: DESCRIPTIONS.box });
      if (section === "ranking") {
        const tab = request.search.get("aba");
        return render(request, { title: "Ranking", reads: ["/api/ranking" + (tab ? "?aba=" + encodeURIComponent(tab) : "")] });
      }
      if (section === "jogadores") return render(request, { title: "Jogadores", description: DESCRIPTIONS.jogadores, reads: ["/api/treinadores"] });
      if (section === "torneio") return render(request, { title: "Torneio", description: DESCRIPTIONS.torneio, reads: ["/api/torneios"] });
      if (section === "perfil") {
        const user = ctx.user(request);
        const record = user ? players.get(user.id) : undefined;
        if (!user) return redirect("/entrar");
        if (record?.name) return redirect("/perfil/" + encodeURIComponent(record.name));
        return render(request, { title: "Perfil" });
      }
    }
    if (parts.length === 2 && slug) {
      if (section === "perfil") {
        const url = "/api/perfil/" + encodeURIComponent(slug);
        const result = await api.read(url, request);
        const name = result?.status === 200 ? (result.body as { nome: string }).nome : "Perfil";
        return render(request, { title: name, reads: [url, "/api/mapa/meta"], status: result?.status ?? 404 });
      }
      if (section === "pokedex") {
        const species = catalog.speciesBySlug.get(slug) ?? (/^\d+$/.test(slug) ? catalog.data.species(Number(slug)) : undefined);
        if (species) {
          const genus = catalog.t.genus(species);
          return cached("/pokedex/" + slug, request, { title: species.displayName, description: species.displayName + " (" + genus + "): atributos, fraquezas, evoluções, golpes e onde encontrar.", reads: ["/api/pokemon/" + slug] });
        }
      }
      if (section === "golpes") {
        const move = catalog.moveByName.get(slug);
        if (move) return cached("/golpes/" + move.name, request, { title: move.displayName, description: move.displayName + ": " + (catalog.t.moveDescription(move) ?? "golpe da Gen 3"), reads: ["/api/golpes/" + move.name] });
      }
      if (section === "itens") {
        const item = catalog.itemByName.get(slug);
        if (item) {
          const move = catalog.machineMove.get(item.name);
          const moveName = move ? catalog.moveByName.get(move)?.displayName : undefined;
          return cached("/itens/" + item.name, request, { title: item.displayName + (moveName ? " (" + moveName + ")" : ""), description: item.displayName + ": " + (catalog.t.itemDescription(item) ?? "item da Gen 3"), reads: ["/api/itens/" + item.name] });
        }
      }
      if (section === "npcs") {
        const npc = (await data.npcIndex()).bySlug.get(slug);
        if (npc) return cached("/npcs/" + npc.slug, request, { title: npc.className + " " + npc.name, description: npc.className + " " + npc.name + " em " + npc.mapLabel + ": equipe, golpes e prêmio no SlideDex.", reads: ["/api/npcs/" + npc.slug] });
      }
    }
    return undefined;
  };
  return { route, notFound, render };
}

