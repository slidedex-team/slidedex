import { ICONS, type IconName } from "../icons.js";

export type { IconName };

/** O elemento com esse id (a página sempre tem; sem ele, é erro de quem montou a página). */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error("#" + id + " não está na página");
  return node as T;
}

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector);
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];

type Child = Node | string | number | null | undefined | false | Child[];
type Attrs = Record<string, string | number | boolean | null | undefined | ((event: any) => void)>;

/** Monta um elemento: atributos (on* viram eventos; null/false/undefined ficam de fora) e filhos (texto ou nós). */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = String(value);
    else if (typeof value === "function") node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  append(node, children);
  return node;
}

function append(node: Node & ParentNode, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(node, child);
    else node.append(child instanceof Node ? child : String(child));
  }
}

const SVG = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

/** O ícone do Lucide como texto (para montar HTML) ou como nó. */
export const iconHtml = (name: IconName | string, className = "") => (className ? SVG.replace('class="i"', 'class="i ' + className + '"') : SVG) + ((ICONS as Record<string, string>)[name] ?? "") + "</svg>";

const template = document.createElement("template");
export function icon(name: IconName | string, className = ""): SVGElement {
  template.innerHTML = iconHtml(name, className);
  return template.content.firstElementChild as SVGElement;
}

/** HTML já escapado num nó (o texto do "Acontecendo" vem pronto e escapado do servidor). */
export function fromHtml(markup: string): DocumentFragment {
  const box = document.createElement("template");
  box.innerHTML = markup;
  return box.content;
}

export const esc = (value: unknown) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** Os dados que a página trouxe (#page-data). */
export function pageData<T>(): T | undefined {
  const node = document.getElementById("page-data");
  if (!node?.textContent) return undefined;
  try {
    return JSON.parse(node.textContent) as T;
  } catch {
    return undefined;
  }
}

/** GET de JSON da API (null se não deu). */
export async function getJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem("sd-" + key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem("sd-" + key, value);
    } catch {
      /* sem armazenamento (aba anônima): só não lembra */
    }
  },
};

/** Tira os acentos e põe em minúsculas (as buscas acham "pokemon" em "Pokémon"). */
export const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const mobile = matchMedia("(max-width: 760px)");
