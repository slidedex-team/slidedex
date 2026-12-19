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

export interface LeafLook {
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
    { id: "elegante", nome: "Dourado", cor: 0x887838 },
    { id: "curtinho", nome: "Loiro", cor: 0xf8e080 },
    { id: "psiquico", nome: "Ameixa", cor: 0x683870 },
    { id: "artista", nome: "Preto-azulado", cor: 0x303850 },
    { id: "misty", nome: "Ruivo", cor: 0xc87050 },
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
    { id: "aventureiro", nome: "Cinza-azulado", cor: 0x707090 },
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

/** O código do visual de quem joga (o da Leaf com as peças e as cores, o do Red só com as cores), se não for o do jogo. */
export function lookCode(female: boolean, saved: unknown): string | undefined {
  if (!female) {
    const red = parseRedLook(saved);
    return red && !isDefaultRedLook(red) ? encodeRedLook(red) : undefined;
  }
  const look = parseLook(saved);
  return look && !isDefaultLook(look) ? encodeLook(look) : undefined;
}

/** "@código" para pedir a foto de frente ou o boneco do mapa com o visual ("leaf.png@código", "red.png@código"), ou "" no visual do jogo. */
export const lookSuffix = (female: boolean, saved: unknown) => {
  const code = lookCode(female, saved);
  return code ? "@" + code : "";
};

/**
 * O visual do Red: por enquanto só as cores (as peças novas dependem de desenho). Cada parte pinta os pixels dela na foto
 * de frente e no boneco do mapa do jogo (red.ts), mantendo a relação entre as cores da parte. Guardado no save como
 * { v: 3, cores }, e o código curto começa com "r" (o da Leaf tem 10 caracteres, só com as posições).
 */
export const RED_PARTS = ["pele", "olhos", "cabelo", "bone", "jaqueta", "calca", "sapato"] as const;
export type RedPart = (typeof RED_PARTS)[number];

export interface RedLook {
  v: 3;
  cores: Record<RedPart, string>;
}

const CLOTH: LookColor[] = [{ id: "red", nome: "Vermelho", cor: 0xc54141 }, ...COLORS.camisa.filter((color) => color.id !== "descolado")];

export const RED_COLORS: Record<RedPart, LookColor[]> = {
  pele: COLORS.pele,
  olhos: COLORS.olhos,
  cabelo: COLORS.cabelo,
  bone: CLOTH,
  jaqueta: CLOTH,
  calca: [{ id: "red", nome: "Jeans", cor: 0x528bb4 }, ...COLORS.calca.filter((color) => color.id !== "moca")],
  sapato: COLORS.sapato,
};

export const RED_LABELS: Record<RedPart, string> = { pele: "Pele", olhos: "Olhos", cabelo: "Cabelo", bone: "Boné", jaqueta: "Jaqueta", calca: "Calça", sapato: "Sapato" };

/** O Red do jogo: a primeira cor de cada lista é a dele. */
export const DEFAULT_RED_LOOK: RedLook = { v: 3, cores: Object.fromEntries(RED_PARTS.map((part) => [part, RED_COLORS[part][0]!.id])) as Record<RedPart, string> };

export const redColorOf = (part: RedPart, id: string) => RED_COLORS[part].find((color) => color.id === id);

export function parseRedLook(value: unknown): RedLook | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const look = value as { v?: unknown; cores?: Partial<Record<RedPart, unknown>> };
  if (look.v !== 3 || !look.cores || typeof look.cores !== "object") return undefined;
  const cores = {} as Record<RedPart, string>;
  for (const part of RED_PARTS) {
    const id = look.cores[part];
    if (typeof id !== "string" || !redColorOf(part, id)) return undefined;
    cores[part] = id;
  }
  return { v: 3, cores };
}

export const RED_CODE = /^r[0-9a-z]{7}$/;

export function encodeRedLook(look: RedLook): string {
  return "r" + RED_PARTS.map((part) => digit(RED_COLORS[part].findIndex((color) => color.id === look.cores[part]))).join("");
}

export function decodeRedLook(code: unknown): RedLook | undefined {
  if (typeof code !== "string" || !RED_CODE.test(code)) return undefined;
  const ids = RED_PARTS.map((part, index) => RED_COLORS[part][parseInt(code[index + 1]!, 36)]?.id);
  if (ids.some((id) => id === undefined)) return undefined;
  return { v: 3, cores: Object.fromEntries(RED_PARTS.map((part, index) => [part, ids[index]])) as Record<RedPart, string> };
}

export const isDefaultRedLook = (look: RedLook) => encodeRedLook(look) === encodeRedLook(DEFAULT_RED_LOOK);

/** O visual do Red de quem joga: o guardado, ou o do jogo. */
export const redLookOf = (value: unknown): RedLook => parseRedLook(value) ?? DEFAULT_RED_LOOK;

/** Um código de visual que vale (da Leaf ou do Red): o que o site manda para o bot guardar. */
export const isLookCode = (code: unknown, female: boolean) => Boolean(female ? decodeLook(code) : decodeRedLook(code));
