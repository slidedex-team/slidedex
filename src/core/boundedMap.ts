/**
 * Guarda no Map como o mais recente e tira os mais antigos além do limite: os Maps de memória por jogador, batalha ou
 * servidor não crescem para sempre com o bot ligado por semanas.
 */
export function remember<K, V>(map: Map<K, V>, key: K, value: V, max: number): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(map.keys().next().value as K);
}
