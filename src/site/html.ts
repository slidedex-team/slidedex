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

export interface PageOptions {
  title: string;
  description?: string;
  active?: string;
  body: Html;
  scripts?: string[];
  wide?: boolean;
}

const NAV: [string, string, IconName][] = [
  ["/mapa", "Mapa", "map"],
  ["/pokedex", "Pokédex", "book-open"],
  ["/golpes", "Golpes", "swords"],
  ["/itens", "Itens", "backpack"],
  ["/comandos", "Como jogar", "gamepad-2"],
];

export function page(options: PageOptions): string {
  const title = options.title === "SlideDex" ? "SlideDex" : options.title + " · SlideDex";
  return "<!doctype html>" + html`<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${options.description ?? "SlideDex: o bot de Pokémon (Gen 3) para Discord. Mapa, Pokédex, golpes e itens em português."}">
<meta property="og:title" content="${title}">
<meta property="og:site_name" content="SlideDex">
<meta name="theme-color" content="#d4402f">
<link rel="icon" href="/img/item/poke-ball.png">
<link rel="stylesheet" href="${asset("site.css")}">
</head>
<body data-look="${LOOK_RENDER.version}">
<header class="top">
  <div class="top-in">
    <a class="brand" href="/"><span class="ball" aria-hidden="true"></span>SlideDex</a>
    <nav>${NAV.map(([href, label, name]) => html`<a href="${href}"${options.active === href ? raw(' aria-current="page"') : ""}>${icon(name)}<span>${label}</span></a>`)}</nav>
    <div class="me" id="me"><a class="login" href="/entrar">${icon("log-in")}<span>Entrar</span></a></div>
  </div>
</header>
<main class="${options.wide ? "wide" : ""}">${options.body}</main>
<footer class="foot">
  <p>SlideDex é um bot de Discord feito por fãs. Pokémon e todos os nomes relacionados são marcas da Nintendo, Game Freak e Creatures. Gráficos e dados vêm dos projetos pokefirered e pokeemerald.</p>
</footer>
${["me.js", ...(options.scripts ?? [])].map((name) => html`<script src="${asset(name)}" defer></script>`)}
</body>
</html>`.value;
}
