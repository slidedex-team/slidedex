import assert from "node:assert/strict";
import { test } from "node:test";

/** O menu do site (src/site/client/components/Header.tsx), com o navegador de mentira. */
const matchMedia = () => ({ matches: false, addEventListener() {} });
Object.assign(globalThis, {
  matchMedia,
  window: { location: { pathname: "/", search: "", origin: "https://exemplo.test" }, addEventListener() {}, matchMedia },
  document: { getElementById: () => null, createElement: () => ({}), addEventListener() {}, documentElement: { dataset: {} }, body: { dataset: {} } },
  location: { pathname: "/", search: "" },
});
const { sectionOf } = await import("./client/components/" + "Header.js");

test("site: cada tela acende o item do menu em que ela fica", () => {
  const places: Record<string, string[]> = {
    inicio: ["/"],
    mapa: ["/mapa"],
    jogadores: ["/jogadores", "/ranking", "/torneio", "/perfil/Bia"],
    pokedex: ["/pokedex", "/pokedex/pikachu", "/golpes", "/golpes/surf", "/itens", "/itens/potion", "/npcs", "/npcs/brock", "/versoes"],
    ajuda: ["/tutorial", "/comandos"],
    voce: ["/perfil", "/perfil/Jos%C3%A9", "/personagem", "/pokemon-box"],
  };
  for (const [section, paths] of Object.entries(places)) for (const path of paths) assert.equal(sectionOf(path, "José"), section, path);
  assert.equal(sectionOf("/nao-existe", "José"), null);
});
