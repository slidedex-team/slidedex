import { startMap } from "./map/index.js";
import { startGuide } from "./pages/guia.js";
import { startHome } from "./pages/inicio.js";
import { startList } from "./pages/lista.js";
import { startLogin } from "./pages/entrar.js";
import { startPokedex } from "./pages/pokedex.js";
import { startProfile } from "./pages/perfil.js";
import { startRanking } from "./pages/ranking.js";
import { startCharacter } from "./pages/personagem.js";
import { startShell } from "./shell.js";

/** O script do site: o que toda página tem (cabeçalho, tema, ao vivo) e a tela de cada uma (data-page no body). */
const PAGES: Record<string, () => void> = {
  inicio: startHome,
  mapa: startMap,
  entrar: startLogin,
  perfil: startProfile,
  ranking: startRanking,
  pokedex: startPokedex,
  guia: startGuide,
  lista: startList,
  personagem: startCharacter,
};

startShell();
PAGES[document.body.dataset.page ?? ""]?.();
