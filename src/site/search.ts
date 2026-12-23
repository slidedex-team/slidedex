import { IMAGE_VERSION } from "./catalogData.js";
import type { SiteCommunity } from "./community.js";
import type { SiteContext } from "./context.js";
import type { SiteData } from "./data.js";
import { REGIONS } from "../domain/games.js";
import { fold } from "./npcs.js";
import { LOOK_RENDER } from "./shell.js";

/** Um resultado da busca do cabeçalho: o que aparece na linha e para onde leva. */
export interface SearchHit {
  titulo: string;
  sub?: string;
  href: string;
  imagem?: string;
}

export interface SearchGroup {
  id: "jogadores" | "pokemon" | "golpes" | "itens" | "npcs" | "lugares";
  nome: string;
  itens: SearchHit[];
}

const LIMIT = 6;

/** Começa com o que foi digitado vem antes de só conter; o resto fica na ordem da lista. */
function pick<T>(list: T[], text: (entry: T) => string, needle: string, limit = LIMIT): T[] {
  const starts: T[] = [];
  const contains: T[] = [];
  for (const entry of list) {
    const value = fold(text(entry));
    if (value.startsWith(needle) || value.split(/[\s.-]+/).some((word) => word.startsWith(needle))) starts.push(entry);
    else if (value.includes(needle)) contains.push(entry);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

/**
 * A busca do cabeçalho: jogadores (só para quem entrou, e só quem ele pode ver, como no ranking), Pokémon, golpes,
 * itens, NPCs e lugares do mapa, em grupos.
 */
export function createSearch(ctx: SiteContext, data: SiteData, community: SiteCommunity) {
  const places = () => {
    const seen = new Set<string>();
    const list: { id: string; label: string; sub: string }[] = [];
    const region = ctx.maps.views.find((view) => view.id === ctx.maps.region);
    for (const area of region?.areas ?? []) {
      if (seen.has(area.label)) continue;
      seen.add(area.label);
      list.push({ id: area.map, label: area.label, sub: REGIONS[ctx.catalog.world.region].label });
    }
    for (const view of ctx.maps.views) {
      if (view.id === ctx.maps.region || seen.has(view.label)) continue;
      seen.add(view.label);
      list.push({ id: view.id, label: view.label, sub: "Lugar fechado" });
    }
    return list;
  };
  let placeList: ReturnType<typeof places> | undefined;
  const img = (path: string) => path + "?v=" + IMAGE_VERSION;

  return async function search(query: string, viewer: string | undefined): Promise<SearchGroup[]> {
    const needle = fold(query).replace(/^#0*/, "").trim().slice(0, 40);
    if (!needle) return [];
    const groups: SearchGroup[] = [];
    if (viewer) {
      const found = pick(community.trainers(viewer), (entry) => entry.nome, needle, 8);
      groups.push({
        id: "jogadores",
        nome: "Jogadores",
        itens: found.map((entry) => ({ titulo: entry.nome, sub: (entry.online ? "Jogando agora · " : "") + entry.lugar + " · " + entry.insignias + "/8 insígnias", href: "/perfil/" + encodeURIComponent(entry.nome), imagem: entry.foto + (LOOK_RENDER.version ? "?v=" + LOOK_RENDER.version : "") })),
      });
    }
    const number = /^\d+$/.test(needle) ? Number(needle) : 0;
    const dex = number ? data.pokedex().filter((entry) => String(entry.numero).startsWith(String(number))).slice(0, LIMIT) : pick(data.pokedex(), (entry) => entry.nome, needle);
    groups.push({ id: "pokemon", nome: "Pokémon", itens: dex.map((entry) => ({ titulo: entry.nome, sub: "#" + String(entry.numero).padStart(3, "0"), href: "/pokedex/" + entry.slug, imagem: img("/img/pokemon/" + entry.slug + "/icon.png") })) });
    if (!number) {
      const moves = pick(data.moves().golpes, (entry) => entry.nome, needle);
      groups.push({ id: "golpes", nome: "Golpes", itens: moves.map((entry) => ({ titulo: entry.nome, sub: entry.categoria + (entry.poder ? " · Poder " + entry.poder : ""), href: "/golpes/" + entry.slug })) });
      const items = pick(
        data.items().bolsos.flatMap((pocket) => pocket.itens.map((item) => ({ ...item, bolso: pocket.nome }))),
        (entry) => entry.nome + " " + (entry.golpe?.nome ?? ""),
        needle,
      );
      groups.push({ id: "itens", nome: "Itens", itens: items.map((entry) => ({ titulo: entry.nome, sub: entry.golpe ? entry.golpe.nome : entry.bolso, href: "/itens/" + entry.slug, imagem: img("/img/item/" + entry.slug + ".png") })) });
      const npcs = pick((await data.npcIndex()).json.npcs, (entry) => entry.nome + " " + entry.classe, needle);
      groups.push({ id: "npcs", nome: "NPCs", itens: npcs.map((entry) => ({ titulo: (entry.treinador ? entry.classe + " " : "") + entry.nome, sub: entry.mapa, href: entry.slug ? "/npcs/" + entry.slug : entry.link, ...(entry.boneco ? { imagem: "/img/npc/" + entry.boneco + ".png" } : {}) })) });
      placeList ??= places();
      groups.push({ id: "lugares", nome: "Lugares do mapa", itens: pick(placeList, (entry) => entry.label, needle).map((entry) => ({ titulo: entry.label, sub: entry.sub, href: "/mapa?local=" + encodeURIComponent(entry.id) })) });
    }
    return groups.filter((group) => group.itens.length);
  };
}
