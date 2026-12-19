import { useCallback } from "react";
import { setSearch, useLocation } from "../router.js";

/**
 * Os filtros de uma lista ficam no endereço (?q=…&tipo=…): dá para mandar o link já filtrado e o voltar do navegador
 * mantém o que estava escolhido. Trocar um filtro não cria entrada nova no histórico.
 */
export function useFilters<K extends string>(keys: readonly K[]): [Record<K, string>, (key: K, value: string) => void, () => void] {
  const { search } = useLocation();
  const values = Object.fromEntries(keys.map((key) => [key, search.get(key) ?? ""])) as Record<K, string>;
  const set = useCallback((key: K, value: string) => {
    const params = new URLSearchParams(location.search);
    if (value) params.set(key, value);
    else params.delete(key);
    setSearch(params);
  }, []);
  const clear = useCallback(() => {
    const params = new URLSearchParams(location.search);
    for (const key of keys) params.delete(key);
    setSearch(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [values, set, clear];
}
