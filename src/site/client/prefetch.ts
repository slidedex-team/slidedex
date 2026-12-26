import { boot, guest } from "./boot.js";
import { load } from "./hooks/useQuery.js";
import { MAP_URL, prepareMap } from "./map/arrival.js";
import { readsOf } from "./reads.js";

/** Parado em cima de um link por este tempo, a pessoa vai clicar. */
const HOVER_MS = 60;

/**
 * A tela já começa a carregar quando o dedo encosta no link (ou o mouse para em cima dele): no clique, os dados estão
 * chegando ou já chegaram, e ela abre pronta. Com a página parada, o navegador guarda também o arquivo do mapa.
 */
export function startPrefetch(): void {
  if (guest) return;
  let timer = 0;
  const prepare = (event: Event): string | null => {
    const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    return link && !link.target && link.origin === location.origin ? link.href : null;
  };
  const go = (href: string) => {
    if (new URL(href).pathname === "/mapa") prepareMap();
    else for (const url of readsOf(href)) void load(location.pathname === "/pokedex" ? url.replace("/api/pokemon/", "/api/pokedex/") : url);
  };
  document.addEventListener("pointerover", (event) => {
    clearTimeout(timer);
    if (event.pointerType !== "mouse") return;
    const href = prepare(event);
    if (href) timer = window.setTimeout(go, HOVER_MS, href);
  });
  document.addEventListener("pointerdown", (event) => {
    const href = prepare(event);
    if (href) go(href);
  });
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
  if (saving || !boot.config.mapa || location.pathname === "/mapa") return;
  window.addEventListener("load", () =>
    window.setTimeout(() => {
      const link = document.createElement("link");
      Object.assign(link, { rel: "prefetch", href: MAP_URL });
      document.head.append(link);
    }, 2500),
  );
}
