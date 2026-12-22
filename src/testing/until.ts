import { setTimeout as sleep } from "node:timers/promises";

/**
 * Só para os testes: espera o efeito assíncrono acontecer (a condição ficar verdadeira) em vez de dormir um tempo fixo,
 * com prazo folgado para a máquina carregada. Não falha sozinha: quem confere é a asserção que vem depois.
 */
export async function until(condition: () => boolean | Promise<boolean>, timeoutMs = 20_000): Promise<void> {
  const limit = Date.now() + timeoutMs;
  while (!(await condition()) && Date.now() < limit) await sleep(5);
}
