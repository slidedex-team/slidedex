/**
 * O visual da Leaf: a foto de frente (64×64, do cartão de treinador, render.ts) e o boneco do mapa (overworld.ts), com
 * as peças das folhas do dono (data/look) e as cores de cada parte. Só a jogadora tem visual por enquanto: o Red e as
 * costas na batalha ficam com o desenho do jogo.
 *
 * O visual guardado no save (state.look) é { v: 2, roupa, cabelo, chapeu, sapato, cores }, com os ids das listas
 * abaixo. O código curto (lookCode) é um caractere por escolha, na ordem das listas: vai na URL das imagens e no
 * "arquivo.png@código" que os renderizadores do bot pedem.
 */

export interface LookOption {
  id: string;
  nome: string;
}

/** Uma peça da folha e as cores com que ela foi desenhada (o padrão quando alguém escolhe a peça no site). */
export interface LookPiece extends LookOption {
  cores?: Partial<Record<ColorPart, string>>;
}

export interface LookColor extends LookOption {
  cor: number;
}

export const PIECE_PARTS = ["roupa", "cabelo", "chapeu", "sapato"] as const;
export type PiecePart = (typeof PIECE_PARTS)[number];

export const COLOR_PARTS = ["pele", "olhos", "cabelo", "camisa", "calca", "sapato"] as const;
export type ColorPart = (typeof COLOR_PARTS)[number];

/** As peças e as cores de um visual (o da Leaf e o do Red têm o mesmo formato, com listas diferentes). */
export interface DressLook {
  roupa: string;
  cabelo: string;
  chapeu: string;
  sapato: string;
  cores: Record<ColorPart, string>;
}

export interface LeafLook extends DressLook {
  v: 2;
  roupa: string;
  cabelo: string;
  chapeu: string;
  sapato: string;
  cores: Record<ColorPart, string>;
}

/** As peças na ordem das colunas da folha (a primeira coluna de cada linha, "og", é a Leaf do jogo, só referência). */
export const PIECES: Record<PiecePart, LookPiece[]> = {
  roupa: [
    { id: "nada", nome: "Nenhuma" },
    { id: "leaf", nome: "Leaf", cores: { camisa: "leaf", calca: "leaf" } },
    { id: "moca", nome: "Moça", cores: { camisa: "moca", calca: "moca" } },
    { id: "aventureiro", nome: "Aventureiro", cores: { camisa: "aventureiro", calca: "aventureiro" } },
    { id: "vestido", nome: "Vestido", cores: { camisa: "vestido" } },
    { id: "casual", nome: "Casual", cores: { camisa: "casual", calca: "casual" } },
    { id: "elegante", nome: "Elegante", cores: { camisa: "elegante", calca: "elegante" } },
    { id: "esportivo", nome: "Esportivo", cores: { camisa: "esportivo", calca: "esportivo" } },
    { id: "banho", nome: "Banho", cores: { camisa: "banho", calca: "banho" } },
    { id: "empregada", nome: "Empregada", cores: { camisa: "empregada", calca: "empregada" } },
    { id: "artista", nome: "Artista", cores: { camisa: "artista", calca: "artista" } },
    { id: "descolado", nome: "Descolado", cores: { camisa: "descolado", calca: "descolado" } },
    { id: "misty", nome: "Misty", cores: { camisa: "misty", calca: "misty" } },
    { id: "erika", nome: "Erika", cores: { camisa: "erika", calca: "erika" } },
    { id: "sabrina", nome: "Sabrina", cores: { camisa: "sabrina", calca: "sabrina" } },
    { id: "lorelei", nome: "Lorelei", cores: { camisa: "lorelei", calca: "lorelei" } },
    { id: "agatha", nome: "Agatha", cores: { camisa: "agatha" } },
  ],
  cabelo: [
    { id: "careca", nome: "Careca" },
    { id: "leaf", nome: "Leaf", cores: { cabelo: "leaf" } },
    { id: "moca", nome: "Moça", cores: { cabelo: "moca" } },
    { id: "aventureiro", nome: "Aventureiro", cores: { cabelo: "aventureiro" } },
    { id: "jovem", nome: "Jovem", cores: { cabelo: "jovem" } },
    { id: "descolado", nome: "Descolado", cores: { cabelo: "descolado" } },
    { id: "elegante", nome: "Elegante", cores: { cabelo: "elegante" } },
    { id: "curtinho", nome: "Curtinho", cores: { cabelo: "curtinho" } },
    { id: "psiquico", nome: "Psíquico", cores: { cabelo: "psiquico" } },
    { id: "artista", nome: "Artista", cores: { cabelo: "artista" } },
    { id: "misty", nome: "Misty", cores: { cabelo: "misty" } },
    { id: "erika", nome: "Erika", cores: { cabelo: "erika" } },
    { id: "sabrina", nome: "Sabrina", cores: { cabelo: "sabrina" } },
    { id: "lorelei", nome: "Lorelei", cores: { cabelo: "lorelei" } },
    { id: "agatha", nome: "Agatha", cores: { cabelo: "agatha" } },
  ],
  chapeu: [
    { id: "nada", nome: "Nenhum" },
    { id: "leaf", nome: "Leaf" },
    { id: "aventureiro", nome: "Aventureiro" },
    { id: "jovem", nome: "Jovem" },
    { id: "maniaco", nome: "Maníaco" },
    { id: "elegante", nome: "Elegante" },
    { id: "red", nome: "Red" },
  ],
  sapato: [
    { id: "descalco", nome: "Descalça" },
    { id: "leaf", nome: "Leaf", cores: { sapato: "leaf" } },
    { id: "tenis", nome: "Tênis", cores: { sapato: "leaf" } },
    { id: "sapato", nome: "Sapato", cores: { sapato: "preto" } },
  ],
};

/**
 * As cores de cada parte: a principal de cada peça da folha (para toda peça poder sair igual à folha, pixel por
 * pixel) e mais algumas. A principal é a cor mais usada da parte na peça; as outras cores da peça acompanham.
 */
export const COLORS: Record<ColorPart, LookColor[]> = {
  pele: [
    { id: "leaf", nome: "Clara", cor: 0xffe6b4 },
    { id: "rosada", nome: "Rosada", cor: 0xffdcc8 },
    { id: "bronzeada", nome: "Bronzeada", cor: 0xf0c090 },
    { id: "morena", nome: "Morena", cor: 0xd8a070 },
    { id: "parda", nome: "Parda", cor: 0xc08850 },
    { id: "marrom", nome: "Marrom", cor: 0xa06a40 },
    { id: "negra", nome: "Negra", cor: 0x7a4a2a },
    { id: "retinta", nome: "Retinta", cor: 0x5a3420 },
  ],
  olhos: [
    { id: "leaf", nome: "Azuis", cor: 0x528bb4 },
    { id: "castanhos", nome: "Castanhos", cor: 0x8b5a30 },
    { id: "verdes", nome: "Verdes", cor: 0x4a9a4a },
    { id: "cinza", nome: "Cinza", cor: 0x7a8090 },
    { id: "mel", nome: "Cor de mel", cor: 0xc08a30 },
    { id: "violeta", nome: "Violeta", cor: 0x8a5ac0 },
    { id: "vermelhos", nome: "Vermelhos", cor: 0xc04040 },
    { id: "pretos", nome: "Pretos", cor: 0x303038 },
  ],
  cabelo: [
    { id: "leaf", nome: "Castanho", cor: 0x7b5a52 },
    { id: "moca", nome: "Caramelo", cor: 0x986038 },
    { id: "aventureiro", nome: "Azul-escuro", cor: 0x283858 },
    { id: "jovem", nome: "Acobreado", cor: 0xc87040 },
    { id: "descolado", nome: "Ruivo-claro", cor: 0xf87058 },
    { id: "elegante", nome: "Dourado", cor: 0xc0b060 },
    { id: "curtinho", nome: "Loiro", cor: 0xf8e080 },
    { id: "psiquico", nome: "Ameixa", cor: 0x986090 },
    { id: "artista", nome: "Preto-azulado", cor: 0x303850 },
    { id: "misty", nome: "Pêssego", cor: 0xf8b870 },
    { id: "erika", nome: "Cinza-escuro", cor: 0x505050 },
    { id: "sabrina", nome: "Azul-acinzentado", cor: 0x506088 },
    { id: "lorelei", nome: "Vermelho", cor: 0xb02838 },
    { id: "agatha", nome: "Grisalho", cor: 0xe0e0b8 },
    { id: "preto", nome: "Preto", cor: 0x282830 },
    { id: "branco", nome: "Branco", cor: 0xf0f0f8 },
    { id: "rosa", nome: "Rosa", cor: 0xf080b0 },
    { id: "azul", nome: "Azul", cor: 0x4878d8 },
    { id: "verde", nome: "Verde", cor: 0x48a048 },
    { id: "lilas", nome: "Lilás", cor: 0xa070d0 },
  ],
  camisa: [
    { id: "leaf", nome: "Azul-celeste", cor: 0x7bbdde },
    { id: "moca", nome: "Gelo", cor: 0xa8b0c0 },
    { id: "aventureiro", nome: "Verde", cor: 0x68a040 },
    { id: "vestido", nome: "Azul", cor: 0x5888b8 },
    { id: "casual", nome: "Cinza-claro", cor: 0xb8c0d0 },
    { id: "elegante", nome: "Branco-azulado", cor: 0xd0d8f0 },
    { id: "esportivo", nome: "Laranja", cor: 0xe06800 },
    { id: "banho", nome: "Coral", cor: 0xd86870 },
    { id: "empregada", nome: "Verde-claro", cor: 0x78c868 },
    { id: "artista", nome: "Branco", cor: 0xd8e0e8 },
    { id: "descolado", nome: "Vermelho", cor: 0xc83850 },
    { id: "misty", nome: "Azul-anil", cor: 0x485098 },
    { id: "erika", nome: "Amarelo-limão", cor: 0xd8d870 },
    { id: "sabrina", nome: "Tijolo", cor: 0xc86860 },
    { id: "lorelei", nome: "Grafite", cor: 0x586070 },
    { id: "agatha", nome: "Vinho", cor: 0xa04858 },
    { id: "preto", nome: "Preto", cor: 0x303038 },
    { id: "amarelo", nome: "Amarelo", cor: 0xf0c840 },
    { id: "rosa", nome: "Rosa", cor: 0xf090c0 },
    { id: "roxo", nome: "Roxo", cor: 0x8058c0 },
    { id: "turquesa", nome: "Turquesa", cor: 0x38b8b0 },
    { id: "marrom", nome: "Marrom", cor: 0x905838 },
  ],
  calca: [
    { id: "leaf", nome: "Vermelho", cor: 0xff625a },
    { id: "moca", nome: "Azul-celeste", cor: 0x40a8d0 },
    { id: "aventureiro", nome: "Verde-claro", cor: 0x88c868 },
    { id: "casual", nome: "Jeans claro", cor: 0x88b0e0 },
    { id: "elegante", nome: "Lavanda", cor: 0x8080c0 },
    { id: "esportivo", nome: "Laranja", cor: 0xe06800 },
    { id: "banho", nome: "Coral", cor: 0xd86870 },
    { id: "empregada", nome: "Mostarda", cor: 0xb89038 },
    { id: "artista", nome: "Azul-marinho", cor: 0x303850 },
    { id: "descolado", nome: "Jeans escuro", cor: 0x486078 },
    { id: "misty", nome: "Azul-royal", cor: 0x6070f0 },
    { id: "erika", nome: "Telha", cor: 0xb05858 },
    { id: "sabrina", nome: "Azul-petróleo", cor: 0x506088 },
    { id: "lorelei", nome: "Lilás", cor: 0xc8a0f8 },
    { id: "preto", nome: "Preto", cor: 0x303038 },
    { id: "branco", nome: "Branco", cor: 0xf0f0f0 },
    { id: "verde", nome: "Verde", cor: 0x48a048 },
    { id: "rosa", nome: "Rosa", cor: 0xf080b0 },
    { id: "marrom", nome: "Marrom", cor: 0x805030 },
    { id: "amarelo", nome: "Amarelo", cor: 0xe8c040 },
  ],
  sapato: [
    { id: "leaf", nome: "Vermelho", cor: 0xc54141 },
    { id: "tenis", nome: "Branco", cor: 0xd5d5de },
    { id: "preto", nome: "Preto", cor: 0x383840 },
    { id: "azul", nome: "Azul", cor: 0x528bb4 },
    { id: "marrom", nome: "Marrom", cor: 0x805030 },
    { id: "rosa", nome: "Rosa", cor: 0xf080b0 },
    { id: "verde", nome: "Verde", cor: 0x48a048 },
    { id: "amarelo", nome: "Amarelo", cor: 0xe8c040 },
    { id: "roxo", nome: "Roxo", cor: 0x7050b0 },
  ],
};

export const PART_LABELS: Record<PiecePart, string> = { roupa: "Roupa", cabelo: "Cabelo", chapeu: "Chapéu", sapato: "Sapatos" };
export const COLOR_LABELS: Record<ColorPart, string> = { pele: "Pele", olhos: "Olhos", cabelo: "Cabelo", camisa: "Camisa", calca: "Calça", sapato: "Sapato" };

export const DEFAULT_LOOK: LeafLook = { v: 2, roupa: "leaf", cabelo: "leaf", chapeu: "leaf", sapato: "leaf", cores: { pele: "leaf", olhos: "leaf", cabelo: "leaf", camisa: "leaf", calca: "leaf", sapato: "leaf" } };

/** Veste a peça com as cores em que ela foi desenhada (o que o site faz ao escolher uma peça). */
export function withPiece(look: LeafLook, part: PiecePart, id: string): LeafLook {
  return { ...look, [part]: id, cores: { ...look.cores, ...pieceOf(part, id)?.cores } };
}

export const pieceOf = (part: PiecePart, id: string) => PIECES[part].find((piece) => piece.id === id);
export const colorOf = (part: ColorPart, id: string) => COLORS[part].find((color) => color.id === id);

/** Cores que mudaram de nome: o sapato "vermelho" virou o vermelho do sapato da Leaf (quando a cor passou a pintar o sapato e não a meia). */
const RENAMED: Partial<Record<ColorPart, Record<string, string>>> = { sapato: { vermelho: "leaf" } };

/** O visual guardado, conferido: peça e cor precisam estar nas listas. Um visual velho (o código do Red) ou inválido não vale. */
export function parseLook(value: unknown): LeafLook | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const look = value as Partial<Record<keyof LeafLook, unknown>>;
  if (look.v !== 2) return undefined;
  const cores = look.cores as Partial<Record<ColorPart, unknown>> | undefined;
  if (!cores || typeof cores !== "object") return undefined;
  for (const part of PIECE_PARTS) if (typeof look[part] !== "string" || !pieceOf(part, look[part] as string)) return undefined;
  const color = (part: ColorPart) => (typeof cores[part] === "string" ? (RENAMED[part]?.[cores[part] as string] ?? (cores[part] as string)) : undefined);
  for (const part of COLOR_PARTS) if (!colorOf(part, color(part) ?? "")) return undefined;
  return {
    v: 2,
    roupa: look.roupa as string,
    cabelo: look.cabelo as string,
    chapeu: look.chapeu as string,
    sapato: look.sapato as string,
    cores: Object.fromEntries(COLOR_PARTS.map((part) => [part, color(part)!])) as Record<ColorPart, string>,
  };
}

/** O visual de quem joga: o guardado, ou o padrão (a Leaf do jogo). */
export const lookOf = (value: unknown): LeafLook => parseLook(value) ?? DEFAULT_LOOK;

const digit = (index: number) => index.toString(36);

/** O código curto do visual: 10 caracteres (as 4 peças e as 6 cores, a posição de cada uma na lista, em base 36). */
export function encodeLook(look: LeafLook): string {
  return PIECE_PARTS.map((part) => digit(PIECES[part].findIndex((piece) => piece.id === look[part]))).join("") + COLOR_PARTS.map((part) => digit(COLORS[part].findIndex((color) => color.id === look.cores[part]))).join("");
}

export function decodeLook(code: unknown): LeafLook | undefined {
  if (typeof code !== "string" || code.length !== PIECE_PARTS.length + COLOR_PARTS.length || !/^[0-9a-z]+$/.test(code)) return undefined;
  const at = (index: number) => parseInt(code[index]!, 36);
  const pieces = PIECE_PARTS.map((part, index) => PIECES[part][at(index)]?.id);
  const colors = COLOR_PARTS.map((part, index) => COLORS[part][at(PIECE_PARTS.length + index)]?.id);
  if (pieces.some((id) => id === undefined) || colors.some((id) => id === undefined)) return undefined;
  return parseLook({ v: 2, roupa: pieces[0], cabelo: pieces[1], chapeu: pieces[2], sapato: pieces[3], cores: Object.fromEntries(COLOR_PARTS.map((part, index) => [part, colors[index]])) });
}

export const isDefaultLook = (look: LeafLook) => encodeLook(look) === encodeLook(DEFAULT_LOOK);

/** O código do visual de quem joga (o da Leaf ou o do Red, com as peças e as cores), se não for o do jogo. */
export function lookCode(female: boolean, saved: unknown): string | undefined {
  if (!female) {
    const red = parseRedLook(saved);
    return red && !isDefaultRedLook(red) ? encodeRedLook(red) : undefined;
  }
  const look = parseLook(saved);
  return look && !isDefaultLook(look) ? encodeLook(look) : undefined;
}

/** De quem é o personagem nas fotos e nas batalhas, nas duas regiões. */
export const heroOf = (female: boolean): "leaf" | "red" => (female ? "leaf" : "red");

/** O personagem de quem joga, para os desenhos do mapa. */
export function playerArt(host: { female: boolean; state: { look?: unknown } }): { female: boolean; look?: string } {
  const look = lookCode(host.female, host.state.look);
  return { female: host.female, ...(look ? { look } : {}) };
}

/** "@código" para pedir a foto de frente ou o boneco do mapa com o visual ("leaf.png@código", "red.png@código"), ou "" no visual do jogo. */
export const lookSuffix = (female: boolean, saved: unknown) => {
  const code = lookCode(female, saved);
  return code ? "@" + code : "";
};

/**
 * O visual do Red: as peças da folha do Red (data/look/red-folha.png: roupas e cabelos), os chapéus da Leaf, o sapato
 * do Red ou descalço, e as mesmas partes de cor da Leaf. Guardado no save como { v: 4, roupa, cabelo, chapeu, sapato,
 * cores }; o código curto é "r" e as posições, como o da Leaf (red.ts monta a foto e o boneco do mapa).
 *
 * As listas de cores são as da Leaf, com a cor do Red na frente (o padrão) e, no fim, a cor principal de cada peça do
 * Red, para toda peça poder sair igual à folha.
 */
export interface RedLook extends DressLook {
  v: 4;
}

export const RED_PIECES: Record<PiecePart, LookPiece[]> = {
  roupa: [
    { id: "nada", nome: "Nenhuma" },
    { id: "red", nome: "Red", cores: { camisa: "red", calca: "red" } },
    { id: "jovem", nome: "Jovem", cores: { camisa: "red-jovem", calca: "red-jovem" } },
    { id: "descolado", nome: "Descolado", cores: { camisa: "red-descolado", calca: "red-descolado" } },
    { id: "lutador", nome: "Lutador", cores: { camisa: "red-lutador", calca: "red-lutador" } },
    { id: "magico", nome: "Mágico", cores: { camisa: "red-magico", calca: "red-magico" } },
    { id: "cientista", nome: "Cientista", cores: { camisa: "red-cientista", calca: "red-cientista" } },
    { id: "casual", nome: "Casual", cores: { camisa: "red-cientista", calca: "red" } },
    { id: "rocket", nome: "Equipe Rocket", cores: { camisa: "red-rocket", calca: "red-rocket" } },
    { id: "banho", nome: "Banho", cores: { calca: "red-banho" } },
    { id: "brock", nome: "Brock", cores: { camisa: "red-brock", calca: "red-brock" } },
    { id: "giovanni", nome: "Giovanni", cores: { camisa: "red-giovanni", calca: "red-giovanni" } },
    { id: "rival", nome: "Rival", cores: { camisa: "red-rival", calca: "red-rival" } },
  ],
  cabelo: [
    { id: "careca", nome: "Careca" },
    { id: "red", nome: "Red", cores: { cabelo: "red" } },
    { id: "lutador", nome: "Lutador", cores: { cabelo: "red-lutador" } },
    { id: "descolado", nome: "Descolado", cores: { cabelo: "red-descolado" } },
    { id: "maluco", nome: "Maluco", cores: { cabelo: "red-maluco" } },
    { id: "raspado", nome: "Raspado", cores: { cabelo: "leaf" } },
    { id: "jacinto", nome: "Jacinto", cores: { cabelo: "red-jacinto" } },
  ],
  chapeu: PIECES.chapeu,
  sapato: [
    { id: "descalco", nome: "Descalço" },
    { id: "red", nome: "Red", cores: { sapato: "leaf" } },
  ],
};

export const RED_COLORS: Record<ColorPart, LookColor[]> = {
  pele: COLORS.pele,
  olhos: COLORS.olhos,
  cabelo: [
    { id: "red", nome: "Castanho-escuro", cor: 0x6a4a4a },
    ...COLORS.cabelo,
    { id: "red-lutador", nome: "Grafite", cor: 0x525a73 },
    { id: "red-descolado", nome: "Lavanda", cor: 0x9c73cd },
    { id: "red-maluco", nome: "Verde-folha", cor: 0x7bb45a },
    { id: "red-jacinto", nome: "Azul-petróleo", cor: 0x316a8b },
  ],
  camisa: [
    { id: "red", nome: "Escarlate", cor: 0xc54141 },
    ...COLORS.camisa,
    { id: "red-jovem", nome: "Azul-piscina", cor: 0x317b9c },
    { id: "red-descolado", nome: "Carmim", cor: 0xcd3952 },
    { id: "red-lutador", nome: "Areia", cor: 0xcdbdbd },
    { id: "red-magico", nome: "Ardósia", cor: 0x4a4a62 },
    { id: "red-cientista", nome: "Branco puro", cor: 0xffffff },
    { id: "red-rocket", nome: "Chumbo", cor: 0x39394a },
    { id: "red-brock", nome: "Cinza-escuro", cor: 0x4a4a52 },
    { id: "red-giovanni", nome: "Cinza-esverdeado", cor: 0x4a5252 },
    { id: "red-rival", nome: "Azul-noite", cor: 0x314152 },
  ],
  calca: [
    { id: "red", nome: "Jeans", cor: 0x316a8b },
    ...COLORS.calca,
    { id: "red-jovem", nome: "Areia", cor: 0xf6cd7b },
    { id: "red-descolado", nome: "Carmim", cor: 0xcd3952 },
    { id: "red-lutador", nome: "Bege", cor: 0xcdbdbd },
    { id: "red-magico", nome: "Violeta", cor: 0x6a5aa4 },
    { id: "red-cientista", nome: "Azul-ardósia", cor: 0x5a628b },
    { id: "red-rocket", nome: "Chumbo", cor: 0x52526a },
    { id: "red-banho", nome: "Azul-mar", cor: 0x3173ac },
    { id: "red-brock", nome: "Verde-oliva", cor: 0x7b9c62 },
    { id: "red-giovanni", nome: "Cinza-esverdeado", cor: 0x4a5252 },
    { id: "red-rival", nome: "Roxo-claro", cor: 0x9c6aac },
  ],
  // o sapato do Red do jogo é azul-marinho com um detalhe vermelho; o vermelho de verdade vem no fim
  sapato: [{ id: "leaf", nome: "Azul-marinho", cor: 0x182952 }, ...COLORS.sapato.slice(1), { id: "vermelho", nome: "Vermelho", cor: 0xc54141 }],
};

/** O Red do jogo: a roupa, o cabelo, o boné e o sapato dele, com as cores do desenho. */
export const DEFAULT_RED_LOOK: RedLook = { v: 4, roupa: "red", cabelo: "red", chapeu: "red", sapato: "red", cores: { pele: "leaf", olhos: "leaf", cabelo: "red", camisa: "red", calca: "red", sapato: "leaf" } };

export const redPieceOf = (part: PiecePart, id: string) => RED_PIECES[part].find((piece) => piece.id === id);
export const redColorOf = (part: ColorPart, id: string) => RED_COLORS[part].find((color) => color.id === id);

/** Veste a peça do Red com as cores em que ela foi desenhada. */
export function withRedPiece(look: RedLook, part: PiecePart, id: string): RedLook {
  return { ...look, [part]: id, cores: { ...look.cores, ...redPieceOf(part, id)?.cores } };
}

/**
 * O visual do Red guardado, conferido. O formato de antes (v: 3, só as cores, de 19/12/2026) vira o Red do jogo com
 * aquelas cores: a jaqueta vira a camisa e o boné fica o do jogo.
 */
export function parseRedLook(value: unknown): RedLook | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const look = value as Partial<Record<keyof RedLook | "jaqueta", unknown>> & { cores?: Record<string, unknown> };
  if (look.v === 3 && look.cores && typeof look.cores === "object") {
    const old = look.cores;
    const cores = { ...DEFAULT_RED_LOOK.cores } as Record<ColorPart, string>;
    const keep = (part: ColorPart, id: unknown) => {
      if (typeof id === "string" && redColorOf(part, id)) cores[part] = id;
    };
    keep("pele", old.pele);
    keep("olhos", old.olhos);
    if (old.cabelo !== "leaf") keep("cabelo", old.cabelo);
    keep("camisa", old.jaqueta);
    keep("calca", old.calca);
    keep("sapato", old.sapato);
    return { ...DEFAULT_RED_LOOK, cores };
  }
  if (look.v !== 4 || !look.cores || typeof look.cores !== "object") return undefined;
  for (const part of PIECE_PARTS) if (typeof look[part] !== "string" || !redPieceOf(part, look[part] as string)) return undefined;
  for (const part of COLOR_PARTS) if (typeof look.cores[part] !== "string" || !redColorOf(part, look.cores[part] as string)) return undefined;
  return {
    v: 4,
    roupa: look.roupa as string,
    cabelo: look.cabelo as string,
    chapeu: look.chapeu as string,
    sapato: look.sapato as string,
    cores: Object.fromEntries(COLOR_PARTS.map((part) => [part, look.cores![part] as string])) as Record<ColorPart, string>,
  };
}

/** O código do Red: "r", as 4 peças e as 6 cores (a posição de cada uma nas listas do Red, em base 36). */
export const RED_CODE = /^r[0-9a-z]{10}$/;

export function encodeRedLook(look: RedLook): string {
  return "r" + PIECE_PARTS.map((part) => digit(RED_PIECES[part].findIndex((piece) => piece.id === look[part]))).join("") + COLOR_PARTS.map((part) => digit(RED_COLORS[part].findIndex((color) => color.id === look.cores[part]))).join("");
}

export function decodeRedLook(code: unknown): RedLook | undefined {
  if (typeof code !== "string" || !RED_CODE.test(code)) return undefined;
  const at = (index: number) => parseInt(code[index + 1]!, 36);
  const pieces = PIECE_PARTS.map((part, index) => RED_PIECES[part][at(index)]?.id);
  const colors = COLOR_PARTS.map((part, index) => RED_COLORS[part][at(PIECE_PARTS.length + index)]?.id);
  if (pieces.some((id) => id === undefined) || colors.some((id) => id === undefined)) return undefined;
  return { v: 4, roupa: pieces[0]!, cabelo: pieces[1]!, chapeu: pieces[2]!, sapato: pieces[3]!, cores: Object.fromEntries(COLOR_PARTS.map((part, index) => [part, colors[index]!])) as Record<ColorPart, string> };
}

export const isDefaultRedLook = (look: RedLook) => encodeRedLook(look) === encodeRedLook(DEFAULT_RED_LOOK);

/** O visual do Red de quem joga: o guardado, ou o do jogo. */
export const redLookOf = (value: unknown): RedLook => parseRedLook(value) ?? DEFAULT_RED_LOOK;

/** Um código de visual que vale (da Leaf ou do Red): o que o site manda para o bot guardar. */
export const isLookCode = (code: unknown, female: boolean) => Boolean(female ? decodeLook(code) : decodeRedLook(code));
