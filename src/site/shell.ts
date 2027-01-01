import { createHash } from "node:crypto";
import { IMAGE_VERSION, typeTable } from "./catalogData.js";
import { esc } from "./html.js";

/**
 * A casca de cada página: o head (título, descrição e as tags de compartilhar, que o Discord lê), o CSS, as fontes e os
 * dados que a tela precisa para abrir sem piscar (JSON dentro da página). Quem desenha a página é o React
 * (src/site/client/app.tsx); o servidor só escolhe o título, a descrição e os dados.
 */

/** Versão de cada arquivo de /static (o servidor preenche ao iniciar) para o navegador não usar um script velho. */
export const STATIC_VERSIONS: Record<string, string> = {};

/** Versão da foto da Leaf com visual (a folha e o código que monta a foto): vai no ?v= das fotos para o cache não mostrar a foto velha. */
export const LOOK_RENDER = { version: "" };

/** A versão do /api/mapa (o servidor preenche ao iniciar): vai no endereço, e o navegador guarda o arquivo até ele mudar. */
export const MAP_FILE = { version: "" };
export const mapFileUrl = (version = MAP_FILE.version) => "/api/mapa" + (version ? "?v=" + version : "");

export const asset = (name: string) => "/static/" + name + (STATIC_VERSIONS[name] ? "?v=" + STATIC_VERSIONS[name] : "");

/** A fonte do jogo, com a versão dela: sem isso o navegador e a Cloudflare seguem com a fonte velha quando um sinal novo entra. */
export const GAME_FONT = "/fonte/frlg.ttf";
export const gameFontUrl = () => GAME_FONT + (STATIC_VERSIONS[GAME_FONT] ? "?v=" + STATIC_VERSIONS[GAME_FONT] : "");

export interface ShellOptions {
  title: string;
  description?: string;
  /** Os dados da tela para o primeiro desenho (os mesmos que a API dela devolve). */
  data?: unknown;
  /** Leituras que o navegador já começa a baixar junto com o script. */
  preload?: string[];
  /** Imagens que a tela mostra primeiro (os blocos do mapa onde você está). */
  images?: string[];
  /** A tela que ocupa tudo no celular (o mapa, as aulas): sem a faixa de cima desde a primeira pintura. */
  full?: "mapa" | "tutorial";
  /** A página de quem joga em Hoenn: o mapa de lá e a versão dele. */
  hoenn?: { mapa: string };
}

const DESCRIPTION = "SlideDex: Pokémon FireRed e LeafGreen jogado no Discord. O mapa ao vivo do servidor, a Pokédex, o ranking e como jogar.";

/** Antes de pintar: o tema escolhido (ou o do sistema), para a página não piscar clara no modo escuro. */
const THEME_BOOT = '(function(){try{var t=localStorage.getItem("sd-tema");if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}})()';
/** A impressão do script acima: o navegador só roda na página o que é dela (http.ts, pagePolicy). */
export const THEME_BOOT_HASH = "sha256-" + createHash("sha256").update(THEME_BOOT).digest("base64");

/** O JSON dentro da página (sem fechar o script por engano). */
const inline = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

/** A casca de quem já entrou (as telas com a faixa de cima); a de entrar e a waitlist são soltas. */
const signedIn = (data: unknown) => Boolean(data && typeof data === "object" && "/api/eu" in data);

export function shellPage(options: ShellOptions): string {
  const title = esc(options.title === "SlideDex" ? "SlideDex" : options.title + " · SlideDex");
  const description = esc(options.description ?? DESCRIPTION);
  const boot = { config: { look: LOOK_RENDER.version, img: IMAGE_VERSION, tipos: typeTable(), mapa: options.hoenn?.mapa ?? MAP_FILE.version, ...(options.hoenn ? { regiao: "hoenn" } : {}) }, ...(options.data === undefined ? {} : { dados: options.data }) };
  return [
    "<!doctype html>",
    '<html lang="pt-BR"' + (options.full ? ' data-tela-cheia data-tela="' + options.full + '"' : signedIn(options.data) ? ' data-tela="site"' : "") + ">",
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    "<title>" + title + "</title>",
    '<meta name="description" content="' + description + '">',
    // o site é só de quem joga no servidor: nada dele entra nos buscadores
    '<meta name="robots" content="noindex, nofollow">',
    '<meta property="og:title" content="' + title + '">',
    '<meta property="og:description" content="' + description + '">',
    '<meta property="og:site_name" content="SlideDex">',
    '<meta name="theme-color" content="#d83820">',
    '<link rel="icon" href="/img/item/poke-ball.png">',
    "<script>" + THEME_BOOT + "</script>",
    '<link rel="preload" href="' + gameFontUrl() + '" as="font" type="font/ttf" crossorigin>',
    ...(options.preload ?? []).map((url) => '<link rel="preload" href="' + esc(url) + '" as="fetch" crossorigin>'),
    '<link rel="stylesheet" href="' + asset("site.css") + '">',
    '<script src="' + asset("site.js") + '" defer></script>',
    // depois do script: num celular lento, quem desenha a página vem antes das imagens
    ...(options.images ?? []).map((url) => '<link rel="preload" href="' + esc(url) + '" as="image" fetchpriority="low">'),
    "</head>",
    '<body data-look="' + LOOK_RENDER.version + '">',
    '<div id="app"></div>',
    '<noscript><p class="noscript">O SlideDex precisa do JavaScript ligado para mostrar o mapa ao vivo, a Pokédex e o ranking.</p></noscript>',
    '<script type="application/json" id="boot">' + inline(boot) + "</script>",
    "</body>",
    "</html>",
  ].join("\n");
}
