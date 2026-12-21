/**
 * A grafia única dos nomes nas falas traduzidas e nos textos do bot e do site (GLOSSARY.md): lugares e nomes próprios em
 * inglês (Route N, Safari Zone, Day-Care), termos em português (Elite dos Quatro, Hall da Fama, Centro Pokémon).
 */

/** As grafias erradas de cada nome e a certa (GLOSSARY.md: lugares e nomes próprios em inglês, termos em português). */
export const NAMES: Array<{ wrong: RegExp; right: string; skip?: string[] }> = [
  { wrong: /Elite Four|Elite dos 4|Elite 4/, right: "Elite dos Quatro" },
  { wrong: /Pokémon League|Liga Pokemon\b/, right: "Liga Pokémon" },
  { wrong: /Hall of Fame|Salão da Fama/i, right: "Hall da Fama" },
  { wrong: /Trainer Card|Cartão do Treinador|\bcart(?:ão|ões) de [tT]reinador|\bCart(?:ão|ões) de treinador/, right: "Cartão de Treinador" },
  { wrong: /\bRota (Marítima )?\d/, right: "Route N / Sea Route N" },
  { wrong: /Team Rocket|Time Rocket|Gangue Rocket/, right: "Equipe Rocket" },
  { wrong: /Professor Oak|Prof Oak\b|Professor Carvalho/, right: "Prof. Oak" },
  { wrong: /Pokémon Center\b|Centro Pokemon\b/, right: "Centro Pokémon" },
  { wrong: /Pokébola|Poké Bola|Pokéball/, right: "Poké Ball" },
  { wrong: /Zona Saf[aá]ri/, right: "Safari Zone" },
  { wrong: /\bDay Care\b|\bDaycare\b/, right: "Day-Care" },
  { wrong: /Dicas para Treinadores/, right: "Dicas de Treinador" },
  // a tela do Fame Checker traduz os rótulos das fontes ("Museu de Pewter · Revista Pokémon")
  { wrong: /Revista Pokémon(?! Fan)/, right: "Pokémon Journal", skip: ["fame-checker.json"] },
  { wrong: /Pokémon Journal(?:\\[pnl]|\s)+(?:Especial|Matéria especial):/, right: "Pokémon Journal: Reportagem especial" },
  { wrong: /Treinadores vencedores/, right: "Treinadores vitoriosos" },
  { wrong: /Futuro Campeão/, right: "Futuro campeão" },
];

export function wrongNames(file: string, pt: string): string[] {
  return NAMES.filter((name) => !name.skip?.includes(file) && name.wrong.test(pt)).map((name) => name.right);
}
