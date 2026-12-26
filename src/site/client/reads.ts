/** O que cada tela lê ao abrir: o mesmo endereço que ela pede no useQuery. Na lista da Pokédex, o Pokémon abre na gaveta, que lê o resumo. */
const READS: [RegExp, (part: string, search: URLSearchParams) => string[]][] = [
  [/^\/$/, () => ["/api/inicio"]],
  [/^\/(pokedex|golpes|itens|npcs)$/, (part) => ["/api/" + part]],
  [/^\/pokedex\/([^/]+)$/, (part) => ["/api/pokemon/" + part]],
  [/^\/(golpes\/[^/]+|itens\/[^/]+|npcs\/[^/]+)$/, (part) => ["/api/" + part]],
  [/^\/perfil\/([^/]+)$/, (part) => ["/api/perfil/" + part, "/api/mapa/meta"]],
  [/^\/ranking$/, (_, search) => ["/api/ranking" + (search.get("aba") ? "?aba=" + encodeURIComponent(search.get("aba")!) : "")]],
  [/^\/jogadores$/, () => ["/api/treinadores"]],
  [/^\/torneio$/, () => ["/api/torneios"]],
  [/^\/versoes$/, () => ["/api/versoes"]],
  [/^\/personagem$/, () => ["/api/eu/visual"]],
];

export function readsOf(href: string): string[] {
  const url = new URL(href, "http://site");
  for (const [pattern, reads] of READS) {
    const found = pattern.exec(url.pathname);
    if (found) return reads(found[1] ?? "", url.searchParams);
  }
  return [];
}
