import { ICONS, type IconName } from "../icons.js";

/** O que o mapa imperativo (client/map) usa para montar os elementos; as telas em React não precisam disto. */

export type { IconName };

/** O elemento com esse id (a tela sempre tem; sem ele, é erro de quem montou a tela). */
export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error("#" + id + " não está na página");
  return node as T;
}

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

/** O ícone do Lucide como texto (para montar HTML). */
export const iconHtml = (name: IconName | string, className = "") => (className ? SVG.replace('class="i"', 'class="i ' + className + '"') : SVG) + ((ICONS as Record<string, string>)[name] ?? "") + "</svg>";

const template = document.createElement("template");
/** Cada ícone já lido uma vez: o mapa tem centenas de marcadores com os mesmos poucos desenhos. */
const icons = new Map<string, SVGElement>();
/** O ícone do Lucide como nó. */
export function icon(name: IconName | string, className = ""): SVGElement {
  const key = name + " " + className;
  let made = icons.get(key);
  if (!made) {
    template.innerHTML = iconHtml(name, className);
    icons.set(key, (made = template.content.firstElementChild as SVGElement));
  }
  return made.cloneNode(true) as SVGElement;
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

/** O que o navegador guarda (o tema escolhido); numa aba anônima sem armazenamento, só não lembra. */
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem("sd-" + key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null): void {
    try {
      if (value === null) localStorage.removeItem("sd-" + key);
      else localStorage.setItem("sd-" + key, value);
    } catch {
      /* sem armazenamento */
    }
  },
};

/** Tira os acentos e põe em minúsculas (as buscas acham "pokemon" em "Pokémon"). */
export const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** O celular (abaixo de 768 px): as abas embaixo e o painel do mapa vira gaveta. */
export const mobile = matchMedia("(max-width: 767px)");
