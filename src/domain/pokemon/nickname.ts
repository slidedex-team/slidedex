/**
 * O teclado de nomes do jogo (naming_screen.c): letras (com os acentos das versões européias), números, espaço e a
 * pontuação . , ! ? - / ' " … ♂ ♀. Fica de fora o que o Discord lê como formatação (* _ ` ~ | # > [ ] e outros),
 * que estragava as falas da batalha.
 */
const ALLOWED = /[^\p{L}\p{N} .,!?\-/'"‘’“”…♂♀]/gu;

/** O máximo do jogo (POKEMON_NAME_LENGTH). */
export const NICKNAME_LENGTH = 10;

/** O apelido só com o que o teclado do jogo tem (vazio se não sobrar nada). */
export function cleanNickname(name: string, length = NICKNAME_LENGTH): string {
  return name.replace(ALLOWED, "").replace(/\s+/g, " ").trim().slice(0, length).trim();
}
