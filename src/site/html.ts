import type { PokemonType } from "../domain/types.js";
import { TYPE_COLORS, TYPE_LABELS } from "../modules/presentation/labels.js";
import { iconSvg, type IconName } from "./icons.js";

/** Trecho de HTML já seguro (não é escapado de novo). */
export class Html {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

type Value = Html | string | number | null | undefined | false | Value[];

export function esc(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function render(value: Value): string {
  if (value === null || value === undefined || value === false) return "";
  if (Array.isArray(value)) return value.map(render).join("");
  if (value instanceof Html) return value.value;
  return esc(String(value));
}

export function html(strings: TemplateStringsArray, ...values: Value[]): Html {
  let out = strings[0]!;
  values.forEach((value, index) => {
    out += render(value) + strings[index + 1]!;
  });
  return new Html(out);
}

export const raw = (value: string) => new Html(value);

export const icon = (name: IconName, className = "") => new Html(iconSvg(name, className));

/** Valor que não existe (golpe sem poder, item sem preço). */
export const none = () => new Html('<span class="none" aria-label="nenhum">–</span>');

/** Título de seção com ícone. */
export const heading = (name: IconName, text: string, level: "h2" | "h3" = "h2") => html`<${raw(level)} class="hd">${icon(name)}<span>${text}</span></${raw(level)}>`;

/** Etiqueta do tipo; dentro de outro link (cartões) não pode ser link também. */
/** O emoji de cada tipo no Discord (o mesmo ícone do bot, 32×12 do jogo ×4); o catálogo preenche ao carregar. */
export const TYPE_ICONS: Partial<Record<PokemonType, string>> = {};

export function typeBadge(type: PokemonType, small = false, link = true): Html {
  const id = TYPE_ICONS[type];
  // o ícone do bot (FOGO, ÁGUA…) no lugar da etiqueta em CSS; sem o emoji, a etiqueta de antes
  if (id) {
    const [width, height] = small ? [48, 18] : [64, 24];
    const image = html`<img class="px" src="https://cdn.discordapp.com/emojis/${id}.png?size=128" alt="${TYPE_LABELS[type]}" title="${TYPE_LABELS[type]}" width="${width}" height="${height}" loading="lazy">`;
    const className = "type-icon" + (small ? " small" : "");
    return link ? html`<a class="${className}" href="/golpes?tipo=${type}">${image}</a>` : html`<span class="${className}">${image}</span>`;
  }
  const color = "#" + TYPE_COLORS[type].toString(16).padStart(6, "0");
  const className = "type" + (small ? " small" : "");
  return link ? html`<a class="${className}" style="--c:${color}" href="/golpes?tipo=${type}">${TYPE_LABELS[type]}</a>` : html`<span class="${className}" style="--c:${color}">${TYPE_LABELS[type]}</span>`;
}

export const number = (value: number) => value.toLocaleString("pt-BR");
export const dexNo = (dex: number) => "#" + String(dex).padStart(3, "0");

/** Versão de cada arquivo de /static (o servidor preenche ao iniciar) para o navegador não usar um script velho. */
export const STATIC_VERSIONS: Record<string, string> = {};

/** Versão do desenho do personagem (as máscaras e o código que veste o boneco): vai no ?v= das imagens do personagem para o cache não mostrar o desenho velho. */
export const LOOK_RENDER = { version: "" };

export const asset = (name: string) => "/static/" + name + (STATIC_VERSIONS[name] ? "?v=" + STATIC_VERSIONS[name] : "");

/** As telas do menu (a aba ativa no cabeçalho e na barra de baixo do celular). */
export type Section = "inicio" | "mapa" | "ranking" | "pokedex" | "guia" | "voce";

export interface PageOptions {
  title: string;
  description?: string;
  active?: Section;
  body: Html;
  /** A tela para o script do navegador (data-page no body). */
  page?: string;
  /** Dados da página para o script (vão num JSON dentro dela). */
  data?: unknown;
  /** Sem cabeçalho, rodapé e abas (a tela de entrar). */
  bare?: boolean;
  /** O mapa em tela cheia: sem rodapé. */
  full?: boolean;
}

const NAV: [Section, string, string][] = [
  ["inicio", "/", "Início"],
  ["mapa", "/mapa", "Mapa"],
  ["ranking", "/ranking", "Ranking"],
  ["pokedex", "/pokedex", "Pokédex"],
  ["guia", "/comandos", "Como jogar"],
];

const TABS: [Section, string, string, IconName][] = [
  ["inicio", "/", "Início", "house"],
  ["mapa", "/mapa", "Mapa", "map"],
  ["ranking", "/ranking", "Ranking", "trophy"],
  ["pokedex", "/pokedex", "Pokédex", "book-open"],
  ["voce", "/perfil", "Você", "user-round"],
];

/** Antes de pintar: o tema escolhido (ou o do sistema), para a página não piscar clara no modo escuro. */
const THEME_BOOT = '(function(){try{var t=localStorage.getItem("sd-tema");if(t!=="dark"&&t!=="light")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t}catch(e){}})()';

const current = (active: Section | undefined, section: Section) => (active === section ? raw(' aria-current="page"') : "");

export function page(options: PageOptions): string {
  const title = options.title === "SlideDex" ? "SlideDex" : options.title + " · SlideDex";
  const data = options.data === undefined ? "" : html`<script type="application/json" id="page-data">${raw(JSON.stringify(options.data).replace(/</g, "\\u003c"))}</script>`;
  const header = html`<header class="top" id="top"><div class="top-in">
<a class="mark" href="/" aria-label="SlideDex, início">Slide<span>Dex</span></a>
<nav class="nav" aria-label="Principal">${NAV.map(([section, href, label]) => html`<a href="${href}"${current(options.active, section)}>${label}</a>`)}</nav>
<div class="top-end">
<a class="live" href="/mapa" id="online" title="Quem está jogando agora" hidden><span class="pulse"></span><span id="online-n">0</span> online</a>
<button type="button" class="icon-btn theme" id="theme" aria-label="Alternar modo escuro">${icon("moon", "moon")}${icon("sun", "sun")}</button>
<div class="me" id="me"><a class="btn btn-ink btn-s" href="/entrar">Entrar</a></div>
</div></div></header>`;
  const tabs = html`<nav class="tabs-m" aria-label="Principal">${TABS.map(([section, href, label, name]) => html`<a href="${href}"${current(options.active, section)}>${icon(name)}<span>${label}</span></a>`)}</nav>`;
  const footer = html`<footer class="foot"><div class="wrap"><span>SlideDex é um bot de Discord feito por fãs. Pokémon e os nomes relacionados são marcas da Nintendo, Game Freak e Creatures. Gráficos e dados dos projetos pokefirered e pokeemerald.</span><span class="foot-links"><a href="/golpes">Golpes</a><a href="/itens">Itens</a></span></div></footer>`;
  return "<!doctype html>" + html`<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${options.description ?? "SlideDex: Pokémon FireRed jogado no Discord. O mapa ao vivo do servidor, a Pokédex, o ranking e como jogar."}">
<meta property="og:title" content="${title}">
<meta property="og:site_name" content="SlideDex">
<meta name="theme-color" content="#ffffff">
<link rel="icon" href="/img/item/poke-ball.png">
<script>${raw(THEME_BOOT)}</script>
<link rel="preload" href="${asset("fonts/rounded-800.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${asset("fonts/inter.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset("site.css")}">
</head>
<body data-page="${options.page ?? ""}" data-look="${LOOK_RENDER.version}" class="${options.full ? "is-map" : options.bare ? "is-bare" : ""}">
${options.bare ? "" : header}
<main id="main">${options.body}</main>
${options.bare || options.full ? "" : footer}
${options.bare ? "" : tabs}
<div class="toasts" id="toasts" role="status" aria-live="polite"></div>
${data}
<script src="${asset("site.js")}" defer></script>
</body>
</html>`.value;
}
