import { Suspense, useLayoutEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { guest } from "./boot.js";
import { Footer, BottomTabs, Header } from "./components/Header.js";
import { SearchDialog } from "./components/Search.js";
import { Toasts } from "./components/Toasts.js";
import { useEventAlerts } from "./events.js";
import Admin from "./pages/Admin.js";
import Comandos from "./pages/Comandos.js";
import Entrar from "./pages/Entrar.js";
import Golpe from "./pages/Golpe.js";
import Golpes from "./pages/Golpes.js";
import Inicio from "./pages/Inicio.js";
import Item from "./pages/Item.js";
import Itens from "./pages/Itens.js";
import Jogadores from "./pages/Jogadores.js";
import Mapa from "./pages/Mapa.js";
import NaoEncontrado from "./pages/NaoEncontrado.js";
import Npc from "./pages/Npc.js";
import Npcs from "./pages/Npcs.js";
import Perfil, { MyProfile } from "./pages/Perfil.js";
import Personagem from "./pages/Personagem.js";
import Box from "./pages/Box.js";
import Pokedex from "./pages/Pokedex.js";
import Pokemon from "./pages/Pokemon.js";
import Ranking from "./pages/Ranking.js";
import Versoes from "./pages/Versoes.js";
import Waitlist from "./pages/Waitlist.js";
import Torneio from "./pages/Torneio.js";
import Tutorial from "./pages/Tutorial.js";
import { startPrefetch } from "./prefetch.js";
import { match, startRouter, useLocation } from "./router.js";
import { startTooltips } from "./tooltip.js";

/** O jeito de cada tela: normal (cabeçalho, rodapé e abas do celular), cheia (o mapa) ou solta (entrar, a waitlist e a de banido). */
type Layout = "page" | "full" | "bare";

const ROUTES: [string, (params: Record<string, string>) => ReactNode, Layout?][] = [
  ["/", () => <Inicio />],
  ["/mapa", () => <Mapa />, "full"],
  ["/ranking", () => <Ranking />],
  ["/jogadores", () => <Jogadores />],
  ["/torneio", () => <Torneio />],
  ["/pokedex", () => <Pokedex />],
  ["/pokedex/:slug", ({ slug }) => <Pokemon slug={slug!} />],
  ["/golpes", () => <Golpes />],
  ["/golpes/:slug", ({ slug }) => <Golpe slug={slug!} />],
  ["/itens", () => <Itens />],
  ["/itens/:slug", ({ slug }) => <Item slug={slug!} />],
  ["/npcs", () => <Npcs />],
  ["/npcs/:slug", ({ slug }) => <Npc slug={slug!} />],
  ["/tutorial", () => <Tutorial />, "full"],
  ["/comandos", () => <Comandos />],
  ["/perfil", () => <MyProfile />],
  ["/perfil/:nome", ({ nome }) => <Perfil name={nome!} />],
  ["/personagem", () => <Personagem />],
  ["/pokemon-box", () => <Box />],
  ["/versoes", () => <Versoes />],
  ["/admin", () => <Admin />],
  ["/entrar", () => <Entrar />, "bare"],
  ["/waitlist", () => <Waitlist />, "bare"],
  ["/banido", () => <Waitlist />, "bare"],
];

function resolve(pathname: string): { screen: ReactNode; layout: Layout; key: string } {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  for (const [pattern, render, layout = "page"] of ROUTES) {
    const params = match(pattern, path);
    if (params) return { screen: render(params), layout, key: pattern + ":" + Object.values(params).join("/") };
  }
  return { screen: <NaoEncontrado />, layout: "page", key: "404" };
}

function App() {
  const { pathname, nav } = useLocation();
  const { screen, layout, key } = resolve(pathname);
  // o mapa no celular ocupa a tela toda: sem a faixa de cima e sem as abas de baixo (o menu fica na barra do mapa)
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute("data-tela-cheia", layout === "full");
  }, [layout]);
  const body = (
    <Suspense fallback={null}>
      <div key={key + (pathname === "/mapa" ? ":" + nav : "")} className="contents">
        {screen}
      </div>
    </Suspense>
  );
  if (layout === "bare" || guest)
    return (
      <>
        <main id="conteudo" className={layout === "full" ? "h-dvh overflow-hidden" : undefined}>
          {body}
        </main>
        <Toasts />
      </>
    );
  return (
    <>
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-100 focus:rounded-md focus:bg-raised focus:px-4 focus:py-2 focus:font-bold">
        Pular para o conteúdo
      </a>
      <Header />
      {layout === "full" ? (
        <main id="conteudo" className="h-[calc(100dvh-var(--head)-var(--tab))] overflow-hidden">
          {body}
        </main>
      ) : (
        <>
          <main id="conteudo" className="min-h-[calc(100dvh-var(--head))]">
            {body}
          </main>
          <Footer />
        </>
      )}
      <BottomTabs />
      <SearchDialog />
      <Toasts />
      <EventAlerts />
    </>
  );
}

/** Os avisos de evento de qualquer tela (fora da tela de entrar, que não tem o ao vivo). */
function EventAlerts() {
  useEventAlerts();
  return null;
}

startRouter();
startPrefetch();
startTooltips();
createRoot(document.getElementById("app")!).render(<App />);
