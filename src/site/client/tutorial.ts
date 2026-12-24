/** As aulas gravadas do bot (tools/site/tutorial.ts): as telas, para onde cada clique leva e o próximo passo de quem aprende. */
export type Control =
  | { t: "button"; id: string; label?: string; emoji?: string; style: number; off?: boolean; url?: string }
  | { t: "select"; id: string; hint: string; off?: boolean; options: { value: string; label: string; description?: string; emoji?: string; on?: boolean }[] };
export type Block = { t: "text"; text: string } | { t: "image"; file: string; alt: string; w?: number; h?: number } | { t: "line" } | { t: "row"; items: Control[] };
export interface Screen {
  blocos: Block[];
  cor?: number;
  /** o clique (o botão, ou o menu=opção) e a tela em que ele cai */
  vai: Record<string, string>;
}
export interface Recorded {
  inicio: string;
  telas: Record<string, Screen>;
  /** cada passo da aula: as telas em que ele está feito */
  metas: string[][];
}
export interface City {
  largura: number;
  altura: number;
  inicio: { x: number; y: number };
  chao: string;
  cima: string;
  boneco: string;
  /** de que bloco se chega em cada bloco, saindo do início (-1: não dá para chegar) */
  volta: number[];
  portas: { x: number; y: number; nome: string }[];
}
export type Gender = "male" | "female";
export interface Lessons {
  cadastro: Record<Gender, Recorded>;
  andar: Record<Gender, Recorded>;
  batalha: Record<Gender, Recorded>;
  curar: Record<Gender, Recorded>;
  viajar: Record<Gender, City>;
  comandos: Record<Gender, Record<string, Screen>>;
}

export const keyOf = (id: string, value?: string) => id + (value === undefined ? "" : "=" + value);

/** O clique que chega mais rápido a uma das telas do passo (o que fica piscando), de onde a pessoa estiver. */
export function nextClick(telas: Record<string, Screen>, from: string, goal: readonly string[]): string | undefined {
  const goals = new Set(goal);
  if (goals.has(from)) return undefined;
  const seen = new Set([from]);
  let edge: { id: string; first: string }[] = Object.entries(telas[from]?.vai ?? {}).map(([first, id]) => ({ id, first }));
  while (edge.length) {
    const next: typeof edge = [];
    for (const step of edge) {
      if (goals.has(step.id)) return step.first;
      if (seen.has(step.id)) continue;
      seen.add(step.id);
      for (const id of Object.values(telas[step.id]?.vai ?? {})) next.push({ id, first: step.first });
    }
    edge = next;
  }
  return undefined;
}

/** O caminho do início da cidade até o bloco (undefined: não dá para chegar andando). */
export function walkTo(city: Pick<City, "largura" | "volta" | "inicio">, x: number, y: number): { x: number; y: number }[] | undefined {
  const start = city.inicio.y * city.largura + city.inicio.x;
  const path: { x: number; y: number }[] = [];
  let at = y * city.largura + x;
  if (at !== start && (city.volta[at] ?? -1) < 0) return undefined;
  while (at !== start) {
    path.unshift({ x: at % city.largura, y: Math.floor(at / city.largura) });
    at = city.volta[at]!;
    if (at < 0 || path.length > city.volta.length) return undefined;
  }
  return path;
}
