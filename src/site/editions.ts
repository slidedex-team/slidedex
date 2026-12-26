import { EDITIONS, editionsOf, REGIONS } from "../domain/games.js";
import { editionFacts, type EditionMon } from "../modules/edition/facts.js";
import type { Catalog } from "./catalog.js";

/** A página Versões: o que muda em cada versão da região, do mesmo lugar de onde o menu do bot tira (modules/edition/facts.ts). */
export function editionsView(catalog: Catalog) {
  const { region } = catalog.world;
  const ref = (constant: string) => {
    const species = catalog.speciesConst(constant)!;
    return { slug: species.name, nome: species.displayName, numero: species.dex };
  };
  const mons = (list: EditionMon[]) => list.map((mon) => ({ ...ref(mon.species), lugares: mon.places, ...(mon.postGame ? { depois: true as const } : {}) })).sort((a, b) => a.numero - b.numero);
  return {
    regiao: REGIONS[region].label,
    versoes: editionsOf(region).map((id) => {
      const facts = editionFacts(id);
      return {
        id,
        nome: EDITIONS[id].label,
        so: mons(facts.only),
        faltam: mons(facts.missing),
        premios: facts.prizes.map((prize) => ({ ...ref(prize.species), fichas: prize.coins })),
        ...(facts.story ? { historia: { equipes: facts.story.teams, lendario: ref(facts.story.legend), vagam: facts.story.roamers.map(ref) } } : {}),
        trocas: facts.trades.map((trade) => ({ da: ref(trade.wanted), recebe: ref(trade.given), lugar: trade.place })),
      };
    }),
  };
}
