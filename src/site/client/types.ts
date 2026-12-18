/** O que o servidor manda para o navegador (src/site/views.ts, community.ts e feed.ts). */

export type Facing = "down" | "up" | "left" | "right";
export type Form = "bike" | "surf";

export interface TrailPoint {
  v: string;
  x: number;
  y: number;
  /** ms desde a saída */
  t: number;
  /** a forma do boneco a partir daqui: b de Bicycle, s surfando */
  a?: string;
  /** passos até aqui (o navegador conta) */
  s?: number;
}

/** Um jogador no mapa: todo mundo vê onde ele está; o nome e o cartão só quem divide um servidor com ele. */
export interface Player {
  id: string;
  view: string;
  x: number;
  y: number;
  lado: Facing;
  menina: boolean;
  forma?: Form;
  estado?: string;
  balao?: string;
  lugar: string;
  online: boolean;
  atualizado: number;
  viagem?: { destino: string; saida: number; ate?: number; chegada?: number; caminho: TrailPoint[] };
  voce?: true;
  nome?: string;
  cartao?: { insignias: number; titulo?: string; equipe: string[] };
  /** A foto de frente (a do cartão de treinador), com o visual da Leaf escolhido no site. */
  foto?: string;
  /** O código do visual da Leaf (o boneco do mapa com ele); sem ele, o boneco do jogo. */
  visual?: string;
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
  viagem: string | null;
}

/** GET /api/eu */
export interface Me {
  configurado: boolean;
  logado: boolean;
  nome?: string;
  avatar?: string;
  perfil?: string | null;
  jogo?: { lugar: string; atualizado: number; menina: boolean; visual?: string; forma?: Form; estado?: string; balao?: string } | null;
}

export interface FeedEntry {
  id: string;
  at: number;
  grupo: "captura" | "insignia" | "batalha" | "outro";
  texto: string;
  detalhe: string;
  imagem: { pokemon: string } | { insignia: number } | { icone: string };
}

/** As vistas do mapa que as páginas pequenas (início, perfil, entrar) usam para desenhar os blocos. */
export interface MapMeta {
  region: string;
  /** o meio de Pallet Town (quando não há ninguém para mostrar) */
  inicio: { x: number; y: number };
  views: Record<string, { w: number; h: number; v: string; tiles?: { size: number; levels: { w: number; h: number }[] } }>;
}
