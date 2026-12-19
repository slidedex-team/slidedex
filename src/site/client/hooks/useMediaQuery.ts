import { useSyncExternalStore } from "react";

/** Se a media query vale agora (e redesenha quando muda): useMediaQuery("(max-width: 767px)"). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (change) => {
      const list = matchMedia(query);
      list.addEventListener("change", change);
      return () => list.removeEventListener("change", change);
    },
    () => matchMedia(query).matches,
  );
}

/** O celular: abaixo de 768 px (as abas embaixo, a gaveta do mapa, as tabelas em cartões). */
export const useMobile = () => useMediaQuery("(max-width: 767px)");
