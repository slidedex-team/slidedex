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
  const ways = (id: string) => Object.entries(telas[id]?.vai ?? {});
  const seen = new Set([from]);
  let edge: { id: string; first: string }[] = ways(from).map(([first, id]) => ({ id, first }));
  while (edge.length) {
    const next: typeof edge = [];
    for (const step of edge) {
      if (goals.has(step.id)) return step.first;
      if (seen.has(step.id)) continue;
      seen.add(step.id);
      for (const [, id] of ways(step.id)) next.push({ id, first: step.first });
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

/** O que a pessoa está digitando, conferido letra por letra com o comando que a aula pede. */
export interface Typed {
  /** de que letra em diante está errado (undefined: tudo certo até aqui) */
  wrongAt?: number;
  /** o comando está inteiro e certo */
  done: boolean;
  /** o que arrumar, em poucas palavras */
  hint?: string;
}

/** Confere o texto com o comando (ou um dos atalhos dele, que o bot também aceita). Maiúscula vale, como no bot. */
export function checkTyped(text: string, command: string, aliases: readonly string[] = []): Typed {
  const typed = text.toLowerCase().trimEnd();
  if (!typed) return { done: false };
  const names = [command, ...aliases.map((alias) => "." + alias)];
  if (names.includes(typed)) return { done: true };
  if (typed[0] !== ".") return { done: false, wrongAt: 0, hint: /^[/!]/.test(typed) ? "Aqui o comando começa com ponto: " + command : "Falta o ponto no começo: " + command };
  // o nome que mais bate com o começo do que foi digitado
  const matched = (name: string) => {
    let count = 0;
    while (count < typed.length && typed[count] === name[count]) count++;
    return count;
  };
  const best = Math.max(...names.map(matched));
  if (best === typed.length) return { done: false };
  const right = matched(command) === best ? command : names.find((name) => matched(name) === best)!;
  return { done: false, wrongAt: best, hint: best >= right.length ? "Sobrou letra: é só " + right : "Aqui é a letra " + right[best]!.toUpperCase() + ": " + right };
}

/**
 * De que tamanho a imagem da tela do bot cabe no espaço: cada pixel do jogo (a imagem vem em 3×) num número inteiro de
 * pixels da tela. Quando nem 2 cabem, meio pixel é melhor do que uma imagem pequena demais.
 */
export function shotScale(space: { w: number; h: number }, image: { w: number; h: number }, density: number): number {
  const fit = Math.min((space.w * 3) / image.w, (space.h * 3) / image.h) * density;
  const steps = fit < 2 ? Math.floor(fit * 2) / 2 : Math.floor(fit);
  return Math.max(1, Math.min(steps, 4 * density)) / density / 3;
}
