import type { EditionId } from "../../domain/games.js";
import type { AnimMeta } from "./map/actors.js";
/** O que o servidor manda para o navegador (src/site/views.ts, community.ts e feed.ts). */

export type Facing = "down" | "up" | "left" | "right";
export type Form = "bike" | "surf" | "acro" | "dive";

export interface TrailPoint {
  v: string;
  x: number;
  y: number;
  /** ms desde a saída */
  t: number;
  /** a forma do boneco a partir daqui: b de Bicycle, a de Acro Bike, s surfando */
  a?: string;
  /** passos até aqui (o navegador conta) */
  s?: number;
  /** depois de um trecho escondido (caverna escura): não liga ao ponto anterior */
  g?: 1;
  /** no alto (uma ponte, o platô da Safari Zone): os telhados e copas não cobrem o boneco */
  e?: 1;
  /** o que cobre os pés ali: /img/mapa/pes/<m>.png */
  m?: string;
}

/** O pedaço de cima de um mapa (telhados, copas) e onde ele fica na vista: cobre quem passa atrás. */
export interface Roof {
  v: string;
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}

/** Um jogador no mapa: todo mundo vê onde ele está; o nome e o cartão só quem divide um servidor com ele. */
export interface Player {
  id: string;
  view: string;
  x: number;
  y: number;
  /** O caminho de verdade desde o lugar de antes (os cantos, bloco a bloco), para o boneco não atravessar parede. */
  passos?: { x: number; y: number; e?: 1; m?: string }[];
  lado: Facing;
  menina: boolean;
  forma?: Form;
  estado?: string;
  balao?: string;
  lugar: string;
  online: boolean;
  atualizado: number;
  viagem?: { destino: string; saida: number; ate?: number; chegada?: number; caminho: TrailPoint[]; lag?: { ms: number; at: number } };
  voce?: true;
  nome?: string;
  cartao?: { insignias: number; titulo?: string; equipe: string[] };
  /** A foto de frente (a do cartão de treinador), com o visual escolhido no site (a Leaf vestida, o Red com as cores). */
  foto?: string;
  /** O código do visual da Leaf ou das cores do Red (o boneco do mapa com ele); sem ele, o boneco do jogo. */
  visual?: string;
  /** Joga em Hoenn: o boneco é o Brendan ou a May. */
  regiao?: "hoenn";
  /** O que cobre o boneco onde ele está (ou no caminho da viagem); alto: em cima de uma ponte, nada cobre. */
  tetos?: Roof[];
  alto?: true;
  /** O que cobre os pés dele onde está (o mato): /img/mapa/pes/<mato>.png. */
  mato?: string;
  /** Numa caverna escura: o círculo aceso em volta dele (a imagem e o canto dela na vista); fora dele, a caverna é preta. */
  luz?: { src: string; x: number; y: number; raio: number };
}

/** O seu jogo como o ao vivo manda a cada passo. */
export interface SelfUpdate {
  versao: string;
  atualizado: number;
  lugar: string;
  mapa: string;
  menina: boolean;
  visual?: string;
  voce: { view: string; x: number; y: number } | null;
  forma?: Form;
  estado?: string;
  balao?: string;
  /** No mapa em que está, a caverna escura sem Flash: o raio do círculo aceso (pixels) e até quantos blocos dá para ver. */
  escuro: { raio: number; alcance: number } | null;
  viagem: string | null;
}

/** GET /api/eu */
export interface Me {
  configurado: boolean;
  logado: boolean;
  nome?: string;
  avatar?: string;
  perfil?: string | null;
  /** Um dono do bot: o menu mostra o painel. */
  dono?: true;
  /** O convite do servidor do Discord, só para quem foi liberado e ainda não joga. */
  convite?: string;
  /** A versão das imagens do seu mapa (o do seu jogo): só muda quando o desenho muda. */
  mapa?: string;
  /** A versão da sua história (as pessoas, as situações): muda mais que as imagens. */
  versao?: string;
  jogo?: { lugar: string; atualizado: number; menina: boolean; visual?: string; regiao?: "hoenn"; /** a versão escolhida (sem ela, ainda não escolheu) */ edicao?: EditionId; forma?: Form; estado?: string; balao?: string } | null;
}

export interface FeedEntry {
  id: string;
  at: number;
  grupo: "captura" | "insignia" | "batalha" | "outro";
  texto: string;
  detalhe: string;
  imagem: { pokemon: string } | { insignia: number; regiao?: "hoenn" } | { icone: string };
  evento?: { nome: string; emoji: string; fim: number; mapa?: string; aviso?: string };
  /** O aviso na hora que leva a uma página (o torneio). */
  alerta?: { aviso: string; link: string; botao: string };
}

/** As vistas do mapa que as páginas pequenas (início, perfil, entrar) usam para desenhar os blocos. */
export interface MapMeta {
  region: string;
  /** o meio de Pallet Town (quando não há ninguém para mostrar) */
  inicio: { x: number; y: number };
  views: Record<string, { w: number; h: number; v: string; tiles?: { size: number; levels: { w: number; h: number }[] }; escura?: true; anim?: number }>;
  /** A versão do mapa de quem ainda não tem jogo (o começo do jogo). */
  versao: string;
  /** Os blocos animados do jogo (a imagem com os quadros e o tempo de cada animação). */
  animacao?: AnimMeta | null;
}

/** O id do tipo ("fire", "water"…); o nome e a cor vêm na casca (boot.config.tipos). */
export type TypeId = string;

/** Uma linha de golpe (tabelas da Pokédex e da lista de golpes). */
export interface MoveRow {
  slug: string;
  nome: string;
  tipo: TypeId | null;
  categoria: string;
  poder: number | null;
  precisao: number | null;
  pp: number | null;
}

/** Onde conseguir um Pokémon ou item. */
export interface SourceEntry {
  lugar: string;
  mapa: string;
  como: string;
  icone: string;
  /** só dá para pegar no pós-game */
  depois?: true;
}

export interface Ref {
  slug: string;
  nome: string;
  numero: number;
}
